import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as BotService from "../../../bots/BotService.ts";
import { readCaller } from "../../threadAccess.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { BotRuntime, BotToolkit } from "./tools.ts";
const failure = (error: unknown) =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message: BotService.toBotError(error).message,
  });
const runtime = Effect.gen(function* () {
  const service = yield* BotRuntime;
  if (!service || !(yield* service.enabled.pipe(Effect.mapError(failure))))
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "Bots are unavailable in this environment.",
    });
  return service;
});
const ownedCaller = Effect.gen(function* () {
  const { caller, limits } = yield* readCaller();
  if (!caller || limits.interactionMode === "plan")
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "Use an operating thread to change bot work.",
    });
  return { service: yield* runtime, caller, limits };
});
export const layer = McpToolAccess.toLayer(BotToolkit, {
  t3_bot_search_memory: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      if (!caller) return yield* failure(null);
      return yield* (yield* runtime).searchMemory(caller.id, input).pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_read_memory: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      if (!caller)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Read bot memory from its home chat or work item.",
        });
      return yield* (yield* runtime).workspace
        .readTopic(caller.id, input)
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_list: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller(),
        service = yield* runtime;
      const home = caller
        ? yield* service.homeOwner(caller.id).pipe(Effect.mapError(failure))
        : null;
      if (caller && !home && input.projectId && input.projectId !== caller.projectId)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Choose the calling thread's project.",
        });
      return yield* service
        .directory(
          caller && !home ? { ...input, projectId: caller.projectId } : input,
          home ?? undefined,
        )
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_app_tools: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      if (!caller) return yield* failure(null);
      const list = yield* (yield* runtime).apps.tools(caller.id).pipe(Effect.mapError(failure));
      return list.filter((app) => !input.appId || input.appId === app.appId);
    }),
  ),
  t3_bot_app_call: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller } = yield* ownedCaller;
      return yield* service.apps.call(caller.id, input).pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_app_status: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      if (!caller) return yield* failure(null);
      return yield* (yield* runtime).apps
        .status(caller.id, input.id)
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_handoff: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller, limits } = yield* ownedCaller;
      return yield* service
        .handoff({ ...input, sourceThreadId: caller.id }, limits.runtimeMode)
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_handoff_status: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      if (!caller) return yield* failure(null);
      const service = yield* runtime;
      if (input.itemId) {
        const item = yield* service
          .sourceDetail(caller.id, input.itemId)
          .pipe(Effect.mapError(failure));
        return { items: [{ ...item, preview: item.result.slice(0, 12288) }], total: 1 };
      }
      return yield* service.source(caller.id).pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_submit: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const { service, caller, limits } = yield* ownedCaller;
      const owner = yield* service.turnOwner(caller.id).pipe(Effect.mapError(failure));
      if (owner)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Use t3_bot_handoff to transfer work to another bot.",
        });
      return yield* service
        .submit(
          { ...input, sourceThreadId: caller.id },
          { external: false, ceiling: limits.runtimeMode },
        )
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_report: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller } = yield* ownedCaller;
      return yield* service.report(caller.id, input).pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_edit_memory: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller } = yield* ownedCaller;
      return yield* service.editMemory(caller.id, input).pipe(Effect.mapError(failure));
    }),
  ),
  t3_bot_suggest_memory: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller } = yield* ownedCaller;
      return yield* service.suggestMemory(caller.id, input).pipe(Effect.mapError(failure));
    }),
  ),
});

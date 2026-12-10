import { openClawAllows, OrchestratorMcpFailure } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import * as OpenClaw from "../../../bots/openclaw/service.ts";
import { assertFullAccess, assertLiveCaller, readCaller, type Caller } from "../../threadAccess.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import {
  BotToolkit,
  CollaborationRuntime,
  CollaborationPeerRuntime,
  OpenClawRuntime,
  type ProjectOpenClaw,
} from "./tools.ts";
import { toCollaborationError } from "../../../bots/collaboration/store.ts";
export const requireOpenClawProjectThread = Effect.fn("BotToolkit.requireOpenClawProjectThread")(
  function* (context: Pick<Caller, "caller" | "scope" | "limits">) {
    const { caller, scope } = context;
    if (
      !caller ||
      caller.deletedAt !== null ||
      caller.id !== scope.thread?.threadId ||
      scope.client !== undefined ||
      caller.linkOrigin !== undefined ||
      (scope.runtimeModeCeiling !== undefined && scope.runtimeModeCeiling !== "full-access")
    )
      return yield* new OrchestratorMcpFailure({
        code: "capability_denied",
        message: "OpenClaw project work requires a local full-access project thread.",
      });
    yield* assertLiveCaller(context);
    yield* assertFullAccess(context, "OpenClaw project work requires full-access/default mode.");
    return caller;
  },
);
const openClawCaller = Effect.fn("BotToolkit.openClawCaller")(function* () {
  const caller = yield* requireOpenClawProjectThread(yield* readCaller());
  const service = yield* OpenClawRuntime;
  if (!service)
    return yield* new OrchestratorMcpFailure({
      code: "orchestration_error",
      message: "OpenClaw is unavailable in this environment.",
    });
  return { caller, service };
});
const openClawFailure = (error: unknown) => {
  const cause = OpenClaw.toError(error);
  return new OrchestratorMcpFailure({
    code: cause.reason === "forbidden" ? "capability_denied" : "invalid_request",
    message: cause.message,
  });
};
const assistants = Effect.fn("BotToolkit.openClawAssistants")(function* (service: ProjectOpenClaw) {
  const directory = yield* Stream.runHead(service.directory()).pipe(
    Effect.mapError(openClawFailure),
  );
  if (Option.isNone(directory) || directory.value.state !== "ready" || !directory.value.bindingId)
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "Connect OpenClaw in Bots before assigning project work.",
    });
  if (!openClawAllows(directory.value.scopes, "chat"))
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "This Gateway connection cannot assign work.",
    });
  return { bindingId: directory.value.bindingId, agents: directory.value.agents };
});

export const layer = McpToolAccess.toLayer(BotToolkit, {
  bottega_collaboration_peer_roster: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.client?.linked !== true)
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Only authorized linked environments can read this roster.",
        });
      const service = yield* CollaborationPeerRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const directory = yield* Stream.runHead(service.directory()).pipe(
        Effect.mapError(openClawFailure),
      );
      if (
        Option.isNone(directory) ||
        directory.value.state !== "ready" ||
        !directory.value.bindingId
      ) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "The linked OpenClaw Gateway is unavailable.",
        });
      }
      const query = input.query?.toLowerCase();
      const features = yield* service.collaborationStatus().pipe(Effect.mapError(openClawFailure));
      return {
        uploads: "uploads" in features && features.uploads === true,
        stop: "stop" in features && features.stop === true,
        bindingId: directory.value.bindingId,
        agents: directory.value.agents
          .filter(
            (agent) =>
              !query ||
              agent.id.toLowerCase().includes(query) ||
              agent.name.toLowerCase().includes(query),
          )
          .map(({ id, name }) => ({ id, name })),
      };
    }),
  ),
  bottega_collaboration_peer_discuss: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.client?.linked !== true)
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: "Only authorized linked environments can deliver discussion messages.",
          });
        const service = yield* CollaborationPeerRuntime;
        if (!service)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Collaboration is unavailable.",
          });
        return yield* service
          .discuss(input.bindingId, input.discussion, scope.client.sessionId)
          .pipe(Effect.mapError(openClawFailure));
      }),
    { linkedCallers: "allowed" },
  ),
  bottega_collaboration_peer_stop: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.client?.linked !== true || scope.client.access === "read-only")
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: "Only the authorized discussion sender can stop its delivery.",
          });
        const service = yield* CollaborationPeerRuntime;
        if (!service)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Collaboration is unavailable.",
          });
        return yield* service
          .stopDiscussion(input.bindingId, input.target, scope.client.sessionId)
          .pipe(Effect.mapError(openClawFailure));
      }),
    { linkedCallers: "allowed" },
  ),
  bottega_collaboration_peer_progress: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.client?.linked !== true || scope.client.access === "read-only")
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Only the authorized discussion sender can read its progress.",
        });
      const service = yield* CollaborationPeerRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const progress = yield* service
        .discussionProgress(input.bindingId, input.target, scope.client.sessionId)
        .pipe(Effect.mapError(openClawFailure));
      return { progress };
    }),
  ),
  bottega_collaboration_read: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const context = yield* readCaller();
      if (
        !context.caller ||
        context.scope.client ||
        context.caller.id !== context.scope.thread?.threadId
      ) {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Use this tool inside the attached T3 Worker.",
        });
      }
      const service = yield* CollaborationRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const chat = yield* service.readForWorker(context.caller.id, input.limit).pipe(
        Effect.mapError(
          (error) =>
            new OrchestratorMcpFailure({
              code: "invalid_request",
              message: toCollaborationError(error).message,
            }),
        ),
      );
      return { chat };
    }),
  ),
  bottega_collaboration_post: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const context = yield* readCaller();
      if (
        !context.caller ||
        context.scope.client ||
        context.caller.id !== context.scope.thread?.threadId ||
        context.limits.interactionMode === "plan"
      ) {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Use this tool inside the attached operating T3 Worker.",
        });
      }
      yield* assertLiveCaller(context);
      const service = yield* CollaborationRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      return yield* service.postFromWorker(context.caller.id, input).pipe(
        Effect.mapError(
          (error) =>
            new OrchestratorMcpFailure({
              code: "invalid_request",
              message: toCollaborationError(error).message,
            }),
        ),
      );
    }),
  ),
  bottega_openclaw_assistants: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { service } = yield* openClawCaller();
      const directory = yield* assistants(service);
      const query = input.query?.trim().toLowerCase();
      const agents = query
        ? directory.agents.filter(
            (agent) =>
              agent.name.toLowerCase().includes(query) || agent.id.toLowerCase().includes(query),
          )
        : directory.agents;
      return { bindingId: directory.bindingId, agents: agents.slice(0, 50) };
    }),
  ),
  bottega_openclaw_assign: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { service } = yield* openClawCaller();
      const directory = yield* assistants(service);
      if (
        directory.bindingId !== input.bindingId ||
        !directory.agents.some((agent) => agent.id === input.agentId)
      )
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message:
            "The selected OpenClaw assistant or Gateway changed. List the connected assistants again.",
        });
      const { caller } = yield* openClawCaller();
      const receipt = yield* service
        .assign(
          {
            ...input,
            bindingId: directory.bindingId,
            sourceThreadId: caller.id,
            projectId: caller.projectId,
          },
          "mcp",
        )
        .pipe(Effect.mapError(openClawFailure));
      return { runId: receipt.runId };
    }),
  ),
  bottega_openclaw_results: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller } = yield* openClawCaller();
      const source = yield* Stream.runHead(service.source({ threadId: caller.id })).pipe(
        Effect.mapError(openClawFailure),
      );
      if (Option.isNone(source)) return { items: [] };
      return {
        items: source.value.items
          .filter((item) => !input.id || item.id === input.id)
          .slice(0, 20)
          .map(({ id, agentId, title, status, preview, runId }) => ({
            id,
            agentId,
            title,
            status,
            preview: preview.slice(0, input.id ? 4000 : 600),
            runId,
          })),
      };
    }),
  ),
  bottega_openclaw_sessions: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, service } = yield* openClawCaller();
      return yield* service
        .visibleSessions({
          sourceThreadId: caller.id,
          ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
        })
        .pipe(Effect.mapError(openClawFailure));
    }),
  ),
  bottega_openclaw_notify: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, service } = yield* openClawCaller();
      if (!input.agentId && !input.sessionKey) {
        const origin = yield* service.getThreadOrigin(caller.id);
        if (!origin)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message:
              "This thread has no originating OpenClaw session recorded. Call bottega_openclaw_assistants or bottega_openclaw_sessions and pass agentId (and optionally sessionKey).",
          });
      }
      return yield* service
        .notifySession({
          sourceThreadId: caller.id,
          message: input.message,
          status: input.status,
          ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
          ...(input.sessionKey !== undefined ? { sessionKey: input.sessionKey } : {}),
          ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
        })
        .pipe(Effect.mapError(openClawFailure));
    }),
  ),
});

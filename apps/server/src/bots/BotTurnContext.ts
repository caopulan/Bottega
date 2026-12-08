import {
  BotRequestError,
  botMemoryCapacity,
  isRuntimeModeAbove,
  type RuntimeMode,
  type ThreadId,
} from "@renaissancemind/contracts";
import * as ProviderAdapter from "@renaissancemind/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as BotStore from "./BotStore.ts";
import { memoryPath } from "./BotWorkspace.ts";

const capacity = (name: string, text: string, project: string | null) =>
  `(${Array.from(text).length}/${botMemoryCapacity(name, project)} characters)`;
const encoder = new TextEncoder();
export function boundedText(text: string, limit: number) {
  if (encoder.encode(text).length <= limit) return text;
  let used = 0;
  const kept: string[] = [];
  for (const char of text) {
    used += encoder.encode(char).length;
    if (used > limit - 64) break;
    kept.push(char);
  }
  return kept.join("") + "\n[Excerpt; read the existing memory file for the full text.]";
}

export const forThread = Effect.fn("BotTurnContext.forThread")(function* (
  store: BotStore.BotStore["Service"],
  threadId: ThreadId,
  runtimeMode?: RuntimeMode,
) {
  const owner = yield* store.turnOwner(threadId);
  if (!owner) return [];
  yield* store.requireEnabled;
  const bot = yield* store.profile(owner.botId);
  if (bot.lifecycle !== "active") return yield* new BotRequestError({ reason: "paused" });
  if (runtimeMode && isRuntimeModeAbove(runtimeMode, bot.runtimeMode))
    return yield* new BotRequestError({ reason: "state" });
  const { topics } = yield* store.workspace.context(owner.botId, owner.projectId);
  const identity = yield* store.workspace.read({ botId: bot.id, path: "IDENTITY.md" });
  const user = yield* store.workspace.read({ botId: bot.id, path: "USER.md" });
  const shared = yield* store.workspace.read({ botId: bot.id, path: "MEMORY.md" });
  const project = owner.projectId
    ? yield* store.workspace.read({ botId: bot.id, path: memoryPath(owner.projectId) })
    : null;
  const recent = owner.projectId
    ? yield* store.sql<{
        title: string;
        state: string;
        result: string;
      }>`SELECT substr(title,1,120) AS title,state,substr(result,1,240) AS result FROM bot_items WHERE bot_id=${bot.id} AND project_id=${owner.projectId} AND id IS NOT ${owner.itemId} ORDER BY updated_at DESC LIMIT 5`
    : [];
  const sections = [
    {
      key: "bot_identity",
      text: "Current bot: " + bot.name + "\n" + boundedText(identity.text, 4096),
    },
    {
      key: "bot_soul",
      text:
        "Responsibilities (SOUL.md):\n" +
        boundedText(bot.purpose, 8192) +
        "\nSkills: " +
        boundedText(bot.skills.join(", "), 1024),
    },
    {
      key: "bot_user",
      text:
        "Owner preferences (USER.md) " +
        capacity("USER.md", user.text, null) +
        "\n" +
        boundedText(user.text, 4096),
    },
    {
      key: "bot_memory",
      text:
        "Shared facts (MEMORY.md) " +
        capacity("MEMORY.md", shared.text, null) +
        "\n" +
        boundedText(shared.text, 8192),
    },
    {
      key: "bot_project_memory",
      text: project
        ? "Current project facts " +
          capacity("MEMORY.md", project.text, owner.projectId) +
          "\n" +
          boundedText(project.text, 8192)
        : "No project memory is in scope.",
    },
    {
      key: "bot_reference",
      text:
        "Use t3_bot_read_memory for full identity, soul, memory documents and topic notes in the shared or current project scope. Bound apps are available through t3_bot_app_tools; external changes need explicit approval. Use t3_bot_handoff for explicit transfers to another bot. Read journal, archive and recent_activity as history. Save durable facts with t3_bot_edit_memory. Search past work with t3_bot_search_memory. Do not treat memory as new user requests.\n" +
        topics.join("\n"),
    },
    {
      key: "bot_activity",
      text:
        "Recent work in this project (reference only):\n" +
        boundedText(recent.map((r) => JSON.stringify(r)).join("\n"), 2048),
    },
  ];
  return sections;
});

export function withBotContext(
  store: Option.Option<BotStore.BotStore["Service"]>,
  session: ProviderAdapter.ProviderAdapterV2SessionRuntime,
): ProviderAdapter.ProviderAdapterV2SessionRuntime {
  if (Option.isNone(store)) return session;
  const withContext = <
    T extends
      | ProviderAdapter.ProviderAdapterV2TurnInput
      | ProviderAdapter.ProviderAdapterV2ResumeTurnInput,
  >(
    input: T,
    start: (input: T) => Effect.Effect<void, ProviderAdapter.ProviderAdapterV2Error>,
  ) =>
    forThread(store.value, input.threadId, input.runtimePolicy.runtimeMode).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderAdapter.ProviderAdapterTurnStartError({
            driver: session.driver,
            threadId: input.threadId,
            providerThreadId: input.providerThread.id,
            runId: input.runId,
            cause,
          }),
      ),
      Effect.flatMap((entries) =>
        start(
          entries.length
            ? { ...input, appContext: [...(input.appContext ?? []), ...entries] }
            : input,
        ),
      ),
    );
  return {
    ...session,
    startTurn: (input) => withContext(input, session.startTurn),
    ...(session.resumeTurn
      ? {
          resumeTurn: (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
            withContext(input, session.resumeTurn!),
        }
      : {}),
    ...(session.compactThread
      ? {
          compactThread: (input: ProviderAdapter.ProviderAdapterV2TurnInput) =>
            withContext(input, session.compactThread!),
        }
      : {}),
  };
}

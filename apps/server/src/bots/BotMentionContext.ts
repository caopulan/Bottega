import type { ComposerContextRecord, ProjectId, ThreadId } from "@renaissancemind/contracts";
import {
  collectComposerContextReferences,
  toKindScopedComposerContextId,
} from "@renaissancemind/shared/composerContextReferences";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
const decodeProjectIds = Schema.decodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
import type * as BotStore from "./BotStore.ts";

export const resolveRecords = Effect.fn("BotMentionContext.resolveRecords")(function* (
  store: Option.Option<BotStore.BotStore["Service"]>,
  threadId: ThreadId,
  projectId: ProjectId,
  text: string,
  records: ReadonlyArray<ComposerContextRecord>,
) {
  const refs = collectComposerContextReferences(text)
    .filter((ref) => ref.kind === "bot" && !ref.image)
    .slice(0, 8);
  if (Option.isNone(store) || !refs.length || !(yield* store.value.enabled)) return records;
  const service = store.value;
  const home = yield* service.homeOwner(threadId);
  const projectIds = home ? (yield* service.profile(home)).projectIds : [projectId];
  const candidates = yield* service.sql<{
    id: string;
    name: string;
    purpose: string;
    project_ids: string;
  }>`SELECT id,name,substr(purpose,1,300) AS purpose,project_ids FROM bots WHERE lifecycle='active'`;
  const resolved: ComposerContextRecord[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (seen.has(ref.contextId)) continue;
    seen.add(ref.contextId);
    const bot = candidates.find(
      (candidate) =>
        toKindScopedComposerContextId("bot", candidate.id) === ref.contextId &&
        projectIds.some((id) => decodeProjectIds(candidate.project_ids).includes(id)),
    );
    if (bot)
      resolved.push({
        version: 1,
        kind: "bot",
        contextId: ref.contextId,
        label: bot.name,
        payload: {
          botId: bot.id,
          name: bot.name,
          role: bot.purpose,
          note: "This is a reference to a bot. It has not received a task. Only explicitly requested work should be assigned; use t3_bot_handoff from a bot thread.",
        },
      });
  }
  return [...records.filter((record) => record.kind !== "bot"), ...resolved];
});

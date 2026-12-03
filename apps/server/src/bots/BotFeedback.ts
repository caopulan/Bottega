import {
  BotRequestError,
  type BotReportInput,
  type BotSuggestMemoryInput,
  type BotEditMemoryInput,
  type BotDecideMemory,
  type BotDocRef,
  ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { digest } from "./botWorkspaceDisk.ts";
import { appendLines, memoryEntries, isHistoryFile } from "./botMemoryDocuments.ts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Store from "./BotStore.ts";

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const refused = () => new BotRequestError({ reason: "state" });
const conflict = () => new BotRequestError({ reason: "conflict" });

export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore;
  const sql = store.sql;
  const currentWork = Effect.fn("BotFeedback.currentWork")(function* (threadId: ThreadId) {
    const [work] = yield* sql<{
      itemId: string;
      botId: string;
      projectId: ProjectId;
    }>`SELECT i.id AS itemId,i.bot_id AS botId,i.project_id AS projectId FROM bot_items i JOIN bot_attempts a ON a.thread_id=i.current_thread JOIN bots b ON b.id=i.bot_id
    WHERE i.current_thread=${threadId} AND a.phase IN ('running','launching') AND i.state NOT IN ('done','cancelled') AND b.lifecycle='active'`;
    if (!work) return yield* refused();
    return work;
  });
  const report = Effect.fn("BotFeedback.report")(function* (
    threadId: ThreadId,
    input: typeof BotReportInput.Type,
  ) {
    yield* store.requireEnabled;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const [previous] = yield* sql<{
          state: string;
          summary: string;
          reason: string;
        }>`SELECT state,summary,reason FROM bot_work_reports WHERE thread_id=${threadId} AND request_id=${input.requestId}`;
        if (previous) {
          if (
            previous.state !== input.state ||
            previous.summary !== input.summary ||
            previous.reason !== input.reason
          )
            return yield* conflict();
          return;
        }
        yield* currentWork(threadId);
        if (input.state !== "ready" && !input.reason.trim()) return yield* refused();
        yield* sql`INSERT INTO bot_work_reports(thread_id,request_id,state,summary,reason,created_at) VALUES(${threadId},${input.requestId},${input.state},${input.summary},${input.reason},${yield* now})`;
      }),
    );
  });
  const writer = Effect.fn("BotFeedback.writer")(function* (threadId: ThreadId) {
    yield* store.requireEnabled;
    const [home] = yield* sql<{
      botId: string;
    }>`SELECT id AS botId FROM bots WHERE home_thread_id=${threadId} AND lifecycle='active'`;
    return home ? { botId: home.botId, projectId: null } : yield* currentWork(threadId);
  });
  const suggestMemory = Effect.fn("BotFeedback.suggestMemory")(function* (
    threadId: ThreadId,
    input: typeof BotSuggestMemoryInput.Type,
  ) {
    yield* store.requireEnabled;
    const [old] = yield* sql<{
      id: string;
      body: string;
    }>`SELECT id,body FROM bot_memory_proposals WHERE thread_id=${threadId} AND request_id=${input.requestId} AND decision IS NOT NULL`;
    if (old) {
      if (old.body !== input.text) return yield* conflict();
      return old.id;
    }
    const ref = yield* writer(threadId);
    const key = digest(threadId + "\0" + input.requestId);
    yield* store.workspace.mutate(
      ref,
      threadId,
      [{ document: "MEMORY.md", update: () => Effect.succeed(input.text) }],
      { key, requestId: input.requestId, fingerprint: input.text },
    );
    yield* store.changed;
    return key;
  });
  const editMemory = Effect.fn("BotFeedback.editMemory")(function* (
    threadId: ThreadId,
    input: typeof BotEditMemoryInput.Type,
  ) {
    const ref = yield* writer(threadId);
    const document =
      input.document === "user"
        ? "USER.md"
        : input.document === "memory"
          ? "MEMORY.md"
          : "memory/" + (input.topic ?? "");
    if (isHistoryFile(document) || (input.document === "user" && ref.projectId))
      return yield* refused();
    const result = yield* store.workspace.mutate(ref, threadId, [
      {
        document,
        update: Effect.fn("BotMemory.update")(function* (current) {
          const rows = memoryEntries(current.text);
          if (input.operation === "add" || input.operation === "patch") {
            if (!input.text || /[\n\r]/.test(input.text)) return yield* refused();
            if (input.operation === "add")
              return rows.some((row) => row.text === input.text)
                ? current.text
                : appendLines(current.text, [input.text]);
          }
          const index = rows.findIndex((row) => row.id === input.entryId);
          if (index < 0) return yield* conflict();
          const lines = rows.map((r) => r.text);
          lines.splice(index, 1, ...(input.operation === "patch" ? [input.text!] : []));
          return lines.join("\n");
        }),
      },
    ]);
    yield* store.changed;
    return result.revision;
  });
  const importSuggestions = Effect.fn("BotFeedback.importSuggestions")(function* () {
    const old = yield* sql<{
      id: string;
      bot_id: string;
      scope: string;
      thread_id: string;
      request_id: string;
      body: string;
    }>`
      SELECT p.id,p.bot_id,p.scope,p.thread_id,p.request_id,p.body FROM bot_memory_proposals p JOIN bots b ON b.id=p.bot_id
      WHERE p.decision IS NULL AND (p.scope='' OR EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=p.scope)) ORDER BY p.created_at,p.id`;
    for (const row of old) {
      const ref = { botId: row.bot_id, projectId: row.scope ? ProjectId.make(row.scope) : null };
      yield* store.workspace.mutate(
        ref,
        row.thread_id,
        [{ document: "MEMORY.md", update: () => Effect.succeed(row.body) }],
        { key: row.id, requestId: row.request_id, fingerprint: row.body },
      );
    }
  });
  const proposals = Effect.fn("BotFeedback.proposals")(function* (ref: BotDocRef) {
    const bot = yield* store.profile(ref.botId);
    if (ref.projectId && !bot.projectIds.includes(ref.projectId))
      return yield* new BotRequestError({ reason: "project" });
    return { proposals: [] };
  });
  const decide = Effect.fn("BotFeedback.decide")(function* (input: typeof BotDecideMemory.Type) {
    const [receipt] = yield* sql<{
      decision: string | null;
    }>`SELECT decision FROM bot_memory_proposals WHERE id=${input.proposalId}
      AND bot_id=${input.botId} AND scope=${input.projectId ?? ""}`;
    if (!receipt || receipt.decision !== input.decision) return yield* conflict();
    return yield* proposals(input);
  });
  return { report, suggestMemory, editMemory, proposals, decide, importSuggestions };
});

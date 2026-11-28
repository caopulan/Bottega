import {
  BotRequestError,
  type BotReportInput,
  type BotSuggestMemoryInput,
  type BotDecideMemory,
  type BotDocRef,
  type BotMemoryProposal,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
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
  const propose = Effect.fn("BotFeedback.propose")(function* (
    threadId: ThreadId,
    input: typeof BotSuggestMemoryInput.Type,
  ) {
    yield* store.requireEnabled;
    const id = yield* sql.withTransaction(
      Effect.gen(function* () {
        const [previous] = yield* sql<{
          id: string;
          body: string;
        }>`SELECT id,body FROM bot_memory_proposals WHERE thread_id=${threadId} AND request_id=${input.requestId}`;
        if (previous) {
          if (previous.body !== input.text) return yield* conflict();
          return previous.id;
        }
        const [home] = yield* sql<{
          botId: string;
        }>`SELECT id AS botId FROM bots WHERE home_thread_id=${threadId} AND lifecycle='active'`;
        const ref = home ? { botId: home.botId, projectId: null } : yield* currentWork(threadId);
        const current = yield* store.memory(ref);
        const proposalId = yield* randomUuidV4;
        yield* sql`INSERT INTO bot_memory_proposals(id,bot_id,scope,thread_id,request_id,base_revision,body,created_at)
       VALUES(${proposalId},${ref.botId},${ref.projectId ?? ""},${threadId},${input.requestId},${current.entries[0]?.revision ?? 0},${input.text},${yield* now})`;
        return proposalId;
      }),
    );
    yield* store.changed;
    return id;
  });
  const proposals = Effect.fn("BotFeedback.proposals")(function* (ref: typeof BotDocRef.Type) {
    const profile = yield* store.profile(ref.botId);
    if (ref.projectId !== null && !profile.projectIds.includes(ref.projectId))
      return yield* new BotRequestError({ reason: "project" });
    return {
      proposals: yield* sql<
        typeof BotMemoryProposal.Type
      >`SELECT id,thread_id AS threadId,base_revision AS baseRevision,body AS text,created_at AS createdAt FROM bot_memory_proposals
     WHERE bot_id=${ref.botId} AND scope=${ref.projectId ?? ""} AND decision IS NULL ORDER BY created_at,id LIMIT 20`,
    };
  });
  const decide = Effect.fn("BotFeedback.decide")(function* (
    input: typeof BotDecideMemory.Type,
    author: string,
  ) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const [proposal] = yield* sql<{
          body: string;
          base_revision: number;
          decision: string | null;
        }>`SELECT body,base_revision,decision FROM bot_memory_proposals WHERE id=${input.proposalId} AND bot_id=${input.botId} AND scope=${input.projectId ?? ""}`;
        if (!proposal) return yield* new BotRequestError({ reason: "not_found" });
        if (proposal.decision === input.decision) return;
        if (proposal.decision !== null) return yield* conflict();
        if (input.decision === "accept") {
          yield* store.saveMemory(
            { ...input, text: proposal.body, expectedRevision: proposal.base_revision },
            author,
          );
        }
        yield* sql`UPDATE bot_memory_proposals SET decision=${input.decision},decided_by=${author} WHERE id=${input.proposalId}`;
      }),
    );
    yield* store.changed;
    return yield* proposals(input);
  });
  return { report, propose, proposals, decide };
});

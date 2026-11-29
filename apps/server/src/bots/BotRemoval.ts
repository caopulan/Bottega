import {
  BotRequestError,
  CommandId,
  type BotRemoveInput,
  type ThreadId,
  ScheduledTaskId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schedules from "../scheduledTasks/ScheduledTaskService.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Secrets from "../auth/ServerSecretStore.ts";
import { hookKey } from "./BotWebhook.ts";
import * as Store from "./BotStore.ts";

export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore,
    sql = store.sql,
    threads = yield* Threads.ThreadManagementService,
    secrets = yield* Secrets.ServerSecretStore,
    lock = yield* Semaphore.make(1);
  const schedules = yield* Schedules.ScheduledTaskService;
  const plan = Effect.fn("BotRemoval.plan")(function* (botId: string) {
    yield* store.profile(botId);
    const [row] = yield* sql<{
      items: number;
      threads: number;
      memory: number;
      publications: number;
      schedules: number;
    }>`SELECT
       (SELECT count(*) FROM bot_items WHERE bot_id=${botId}) AS items,
       (SELECT count(*) FROM bot_attempts a JOIN bot_items i ON i.id=a.item_id WHERE i.bot_id=${botId} AND a.phase IN ('running','finished','stopping'))+(SELECT home_thread_id IS NOT NULL FROM bots WHERE id=${botId})+(SELECT count(*) FROM bot_previous_homes WHERE bot_id=${botId}) AS threads,
       (SELECT count(*) FROM bot_memory WHERE bot_id=${botId}) AS memory,(SELECT count(*) FROM scheduled_tasks WHERE bot_id=${botId}) AS schedules,
       (SELECT count(*) FROM bot_github_publications p JOIN bot_items i ON i.id=p.item_id WHERE i.bot_id=${botId}) AS publications`;
    return row!;
  });
  const finish = Effect.fn("BotRemoval.finish")(function* (id: string, removeThreads: boolean) {
    if (removeThreads) {
      const roots = yield* sql<{
        id: ThreadId;
      }>`SELECT home_thread_id AS id FROM bots WHERE id=${id} AND home_thread_id IS NOT NULL UNION SELECT thread_id FROM bot_previous_homes WHERE bot_id=${id} UNION SELECT a.thread_id AS id FROM bot_attempts a JOIN bot_items i ON i.id=a.item_id WHERE i.bot_id=${id}`;
      for (const root of roots) {
        const thread = yield* threads.getThreadShell(root.id);
        if (thread && thread.deletedAt === null)
          yield* threads.dispatch({
            type: "thread.delete",
            threadId: root.id,
            commandId: CommandId.make("bot-remove:" + root.id),
          });
      }
    }
    const timers = yield* sql<{
      id: string;
    }>`SELECT task_id AS id FROM scheduled_tasks WHERE bot_id=${id}`;
    for (const t of timers) yield* schedules.delete({ id: ScheduledTaskId.make(t.id) });
    const bindings = yield* sql<{
      id: string;
      text_key_id: string | null;
    }>`SELECT id,text_key_id FROM bot_github_bindings WHERE bot_id=${id}`;
    const connectors = yield* sql<{
      secret_name: string;
    }>`SELECT secret_name FROM bot_app_bindings WHERE bot_id=${id} AND secret_name IS NOT NULL`;
    for (const connector of connectors) yield* secrets.remove(connector.secret_name);
    for (const b of bindings) {
      yield* secrets.remove("bot-app-" + b.id);
      yield* secrets.remove(hookKey(b.id));
      if (b.text_key_id) yield* secrets.remove("bot-text-" + b.text_key_id);
    }
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const items = sql`SELECT id FROM bot_items WHERE bot_id=${id}`;
        yield* sql`DELETE FROM bot_work_reports WHERE thread_id IN (SELECT thread_id FROM bot_attempts WHERE item_id IN (${items}))`;
        yield* sql`DELETE FROM bot_followups WHERE item_id IN (${items})`;
        yield* sql`DELETE FROM bot_attempts WHERE item_id IN (${items})`;
        yield* sql`DELETE FROM bot_pr_requests WHERE bot_id=${id}`;
        yield* sql`DELETE FROM bot_version_history WHERE item_id IN (${items})`;
        yield* sql`DELETE FROM bot_github_publications WHERE item_id IN (${items})`;
        yield* sql`DELETE FROM bot_github_reviews WHERE item_id IN (${items})`;
        yield* sql`DELETE FROM bot_github_deliveries WHERE binding_id IN (SELECT id FROM bot_github_bindings WHERE bot_id=${id})`;
        yield* sql`DELETE FROM bot_github_bindings WHERE bot_id=${id}`;
        yield* sql`DELETE FROM bot_memory_proposals WHERE bot_id=${id}`;
        yield* sql`DELETE FROM bot_memory WHERE bot_id=${id}`;
        yield* sql`DELETE FROM bot_items WHERE bot_id=${id}`;
        yield* sql`DELETE FROM bots WHERE id=${id}`;
        yield* sql`UPDATE bot_removals SET finished=1 WHERE bot_id=${id}`;
      }),
    );
    yield* store.changed;
  });
  const remove = Effect.fn("BotRemoval.remove")(function* (input: typeof BotRemoveInput.Type) {
    const prior = yield* sql.withTransaction(
      Effect.gen(function* () {
        const [receipt] = yield* sql<{
          remove_threads: number;
          revision: number;
          finished: number;
        }>`SELECT * FROM bot_removals WHERE bot_id=${input.botId}`;
        if (receipt) {
          if (
            receipt.revision !== input.expectedRevision ||
            Boolean(receipt.remove_threads) !== input.removeThreads
          )
            return yield* new BotRequestError({ reason: "conflict" });
          return receipt.finished !== 0;
        }
        const profile = yield* store.profile(input.botId);
        if (
          profile.lifecycle !== "archived" ||
          profile.name !== input.confirmName ||
          profile.revision !== input.expectedRevision
        )
          return yield* new BotRequestError({ reason: "conflict" });
        const active =
          yield* sql`SELECT 1 FROM bot_attempts a JOIN bot_items i ON i.id=a.item_id WHERE i.bot_id=${input.botId} AND a.phase IN ('running','launching','stopping','text_reviewing') LIMIT 1`;
        if (active.length) return yield* new BotRequestError({ reason: "state" });
        yield* sql`INSERT INTO bot_removals(bot_id,revision,remove_threads,finished) VALUES(${input.botId},${input.expectedRevision},${Number(input.removeThreads)},0)`;
        yield* sql`UPDATE bot_github_bindings SET enabled=0,auto_publish=0 WHERE bot_id=${input.botId}`;
        return false;
      }),
    );
    if (!prior) yield* finish(input.botId, input.removeThreads);
  }, lock.withPermit);
  const recover = Effect.fn("BotRemoval.recover")(function* () {
    const pending = yield* sql<{
      bot_id: string;
      remove_threads: number;
    }>`SELECT bot_id,remove_threads FROM bot_removals WHERE finished=0`;
    for (const p of pending) yield* finish(p.bot_id, Boolean(p.remove_threads));
  }, lock.withPermit);
  return { removalPlan: plan, remove, recover };
});

import { assert, it } from "@effect/vitest";
import { ProviderInstanceId, ProjectId, type BotSaveInput } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Settings from "../serverSettings.ts";
import * as Store from "./BotStore.ts";
import * as WorkspaceTest from "./testWorkspaceLayer.ts";

const layer = Store.layer.pipe(
  Layer.provide(WorkspaceTest.layer),
  Layer.provideMerge(Layer.merge(Sqlite.layerMemory, Settings.layerTest())),
);
const show = ProjectId.make("show"),
  draw = ProjectId.make("draw");
const profile: BotSaveInput = {
  botId: "reviewer",
  name: "Reviewer",
  expectedRevision: 0,
  purpose: "Review the submitted change.",
  projectIds: [show, draw],
  modelSelection: null,
  runtimeMode: "approval-required",
  pinned: true,
  lifecycle: "active",
};
it.effect(
  "round-trips bot pictures, project bindings and the native picker selection without resetting the scheduler",
  () =>
    Effect.gen(function* () {
      const bots = yield* Store.BotStore;
      const appearance = { mascot: "A1", color: "#b3dbf4" } as const;
      const modelSelection = {
        instanceId: ProviderInstanceId.make("codex-account"),
        model: "gpt",
        options: [{ id: "reasoning_effort", value: "high" }],
      };
      const created = yield* bots.save({ ...profile, appearance, modelSelection });
      assert.equal(created.maxActive, 1);
      assert.deepEqual((yield* bots.directory({})).bots[0]?.appearance, appearance);
      yield* bots.save({ ...profile, expectedRevision: 1, modelSelection, maxActive: 7 });
      const snapshot = yield* bots.save({
        ...profile,
        name: "Renamed",
        expectedRevision: 2,
        modelSelection,
      });
      assert.deepEqual(snapshot.appearance, appearance);
      assert.deepEqual(snapshot.projectIds, [show, draw]);
      assert.deepEqual(snapshot.modelSelection, modelSelection);
      assert.equal(snapshot.maxActive, 7);
    }).pipe(Effect.provide(layer)),
);
it.effect("replays a submitted request once and binds only the target project's memory", () =>
  Effect.gen(function* () {
    const bots = yield* Store.BotStore;
    const sql = yield* SqlClient.SqlClient;
    yield* bots.save(profile);
    for (const [projectId, text] of [
      [null, "shared"],
      [show, "show-only"],
      [draw, "draw-only"],
    ] as const) {
      yield* bots.saveMemory(
        { botId: profile.botId, projectId, text, expectedRevision: 0 },
        "owner",
      );
    }
    const input = {
      botId: profile.botId,
      projectId: show,
      instruction: "Review",
      requestId: "delivery",
    };
    const [a, b] = yield* Effect.all([bots.submit(input), bots.submit(input)], { concurrency: 2 });
    assert.equal(a.id, b.id);
    assert.equal((yield* bots.list({ botId: profile.botId })).total, 1);
    const [attempt] = yield* sql<{ snapshot: string }>`SELECT snapshot FROM bot_attempts`;
    assert.include(attempt!.snapshot, "shared");
    assert.include(attempt!.snapshot, "show-only");
    assert.notInclude(attempt!.snapshot, "draw-only");
    const conflict = yield* Effect.flip(bots.submit({ ...input, instruction: "Other input" }));
    assert.equal(conflict._tag, "BotRequestError");
    const stale = yield* Effect.flip(
      bots.saveMemory(
        { botId: profile.botId, projectId: show, expectedRevision: 0, text: "old" },
        "other",
      ),
    );
    assert.equal(stale._tag, "BotRequestError");
  }).pipe(Effect.provide(layer)),
);
it.effect(
  "holds external material before any launch and requires an active, bound bot to retry",
  () =>
    Effect.gen(function* () {
      const bots = yield* Store.BotStore;
      yield* bots.save(profile);
      const item = yield* bots.submit(
        { botId: profile.botId, requestId: "remote", projectId: show, instruction: "external" },
        { external: true, ceiling: "approval-required" },
      );
      assert.equal(item.state, "needs_you");
      assert.equal(item.threadId, null);
      assert.equal((yield* bots.directory({ limit: 5 })).bots[0]?.needsYou, 1);
      yield* bots.save({ ...profile, lifecycle: "paused", expectedRevision: 1 });
      assert.equal(
        (yield* Effect.flip(
          bots.act({
            botId: profile.botId,
            itemId: item.id,
            action: "retry",
            expectedRevision: item.revision,
          }),
        ))._tag,
        "BotRequestError",
      );
      yield* bots.save({ ...profile, projectIds: [draw], expectedRevision: 2 });
      assert.equal(
        (yield* Effect.flip(
          bots.act({
            botId: profile.botId,
            itemId: item.id,
            action: "retry",
            expectedRevision: item.revision,
          }),
        ))._tag,
        "BotRequestError",
      );
      assert.equal((yield* bots.list({ botId: profile.botId })).total, 1);
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "keeps a same-version follow-up in its original thread and waits for approval of incoming comments",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore;
      yield* store.save(profile);
      const item = yield* store.submit(
        {
          botId: profile.botId,
          projectId: show,
          requestId: "first",
          instruction: "Review the local revision",
        },
        { external: true, ceiling: "approval-required" },
      );
      const [first] = yield* store.sql<{
        current_thread: string;
      }>`SELECT current_thread FROM bot_items WHERE id=${item.id}`;
      yield* store.addFollowup(item.id, "comment", "Check an additional detail", [], true);
      const held = yield* store.detail({ botId: profile.botId, itemId: item.id });
      assert.equal(held.pending.length, 1);
      assert.equal(held.state, "needs_you");
      const admitted = yield* store.answer({
        botId: profile.botId,
        itemId: item.id,
        requestId: "approve",
        expectedRevision: held.revision,
        followupId: held.pending[0]!.id,
      });
      assert.equal(admitted.state, "queued");
      assert.lengthOf(admitted.pending, 0);
      assert.include(admitted.instruction, "Check an additional detail");
      const [current] = yield* store.sql<{
        current_thread: string;
      }>`SELECT current_thread FROM bot_items WHERE id=${item.id}`;
      assert.equal(current!.current_thread, first!.current_thread);
      assert.lengthOf(yield* store.sql`SELECT thread_id FROM bot_attempts`, 1);
      yield* store.replaceExternalAttempt(item.id, profile.botId, show, "Review a new revision");
      const [next] = yield* store.sql<{
        current_thread: string;
      }>`SELECT current_thread FROM bot_items WHERE id=${item.id}`;
      assert.notEqual(next!.current_thread, first!.current_thread);
    }).pipe(Effect.provide(layer)),
);
it.effect("refuses new work when the environment disables bots", () =>
  Effect.gen(function* () {
    const store = yield* Store.BotStore;
    assert.equal((yield* Effect.flip(store.save(profile)))._tag, "BotRequestError");
  }).pipe(
    Effect.provide(
      Store.layer.pipe(
        Layer.provide(WorkspaceTest.layer),
        Layer.provideMerge(
          Layer.merge(Sqlite.layerMemory, Settings.layerTest({ botsEnabled: false })),
        ),
      ),
    ),
  ),
);

it.effect(
  "keeps work pages below the wire budget and resumes a cursor after activity on earlier items",
  () =>
    Effect.gen(function* () {
      const bots = yield* Store.BotStore;
      const sql = yield* SqlClient.SqlClient;
      for (let i = 0; i < 6; i++)
        yield* bots.save({
          ...profile,
          botId: i === 0 ? profile.botId : "extra-" + i,
          pinned: i === 0,
        });
      const sidebar = yield* bots.directory({ limit: 5 });
      assert.equal(sidebar.total, 6);
      assert.equal(sidebar.bots.length, 5);
      assert.equal(sidebar.bots[0]?.id, profile.botId);
      const title = "编".repeat(100),
        reason = "排".repeat(1000),
        result = "review".repeat(5000);
      const ids = new Set<string>();
      for (let i = 0; i < 52; i++) {
        const item = yield* bots.submit({
          botId: profile.botId,
          projectId: show,
          requestId: "page-" + i,
          instruction: title,
        });
        ids.add(item.id);
      }
      yield* sql`UPDATE bot_items SET detail=${reason},result=${result},state='needs_you'`;
      const page = yield* bots.list({ botId: profile.botId, limit: 50, state: "needs_you" });
      assert.equal(page.items.length, 50);
      assert.equal(page.total, 52);
      assert.isDefined(page.nextCursor);
      assert.isBelow(new TextEncoder().encode(JSON.stringify(page)).length, 64 * 1024);
      assert.equal(
        (yield* bots.detail({ botId: profile.botId, itemId: page.items[0]!.id })).detail,
        reason,
      );
      yield* bots.submit({
        botId: profile.botId,
        projectId: show,
        requestId: "newer",
        instruction: title,
      });
      yield* sql`UPDATE bot_items SET updated_at='2099-01-01' WHERE id=${page.items[0]!.id}`;
      const rest = yield* bots.list({
        botId: profile.botId,
        limit: 50,
        cursor: page.nextCursor,
        state: "needs_you",
      });
      assert.deepEqual(new Set([...page.items, ...rest.items].map((i) => i.id)), ids);
      assert.equal(rest.items.length, 2);
      assert.isUndefined(rest.nextCursor);
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "hands work across bots once, preserves source receipts, and rejects cross-project or cyclic handoffs",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore;
      yield* store.save(profile);
      yield* store.save({ ...profile, botId: "writer", name: "Writer" });
      yield* store.save({ ...profile, botId: "third", name: "Third" });
      const root = yield* store.submit({
        botId: profile.botId,
        projectId: show,
        requestId: "root",
        instruction: "Review",
      });
      const [source] = yield* store.sql<{
        thread_id: import("@renaissancemind/contracts").ThreadId;
      }>`SELECT thread_id FROM bot_attempts WHERE item_id=${root.id}`;
      const request = {
        botId: "writer",
        projectId: show,
        requestId: "handoff",
        instruction: "Prepare result",
        sourceThreadId: source!.thread_id,
      };
      const origin = { external: false, ceiling: "approval-required" as const, handoff: true };
      const [a, b] = yield* Effect.all(
        [store.submit(request, origin), store.submit(request, origin)],
        { concurrency: 2 },
      );
      assert.equal(a.id, b.id);
      assert.equal(a.sourceBotName, profile.name);
      assert.equal((yield* store.source(source!.thread_id)).items[0]?.id, a.id);
      const [target] = yield* store.sql<{
        thread_id: import("@renaissancemind/contracts").ThreadId;
      }>`SELECT thread_id FROM bot_attempts WHERE item_id=${a.id}`;
      const cycle = yield* Effect.flip(
        store.submit(
          {
            ...request,
            botId: profile.botId,
            requestId: "cycle",
            sourceThreadId: target!.thread_id,
          },
          origin,
        ),
      );
      assert.equal(cycle._tag, "BotRequestError");
      const cross = yield* Effect.flip(
        store.submit(
          {
            ...request,
            botId: "third",
            projectId: draw,
            requestId: "cross",
            sourceThreadId: target!.thread_id,
          },
          origin,
        ),
      );
      assert.equal(cross._tag, "BotRequestError");
    }).pipe(Effect.provide(layer)),
);

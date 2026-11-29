import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Settings from "../serverSettings.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Store from "./BotStore.ts";
import * as WorkspaceTest from "./testWorkspaceLayer.ts";
import * as Feedback from "./BotFeedback.ts";

const layer = Store.layer.pipe(
  Layer.provide(WorkspaceTest.layer),
  Layer.provideMerge(Layer.merge(Sqlite.layerMemory, Settings.layerTest())),
);
it.effect(
  "accepts reports only from the current attempt and requires a person to promote a memory proposal",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        feedback = yield* Feedback.make,
        projectId = ProjectId.make("project");
      const profile = yield* store.save({
        botId: "agent",
        expectedRevision: 0,
        name: "Review",
        purpose: "",
        projectIds: [projectId],
        modelSelection: null,
        runtimeMode: "approval-required",
        pinned: false,
        lifecycle: "active",
      });
      const item = yield* store.submit({
        botId: profile.id,
        projectId,
        instruction: "Review",
        requestId: "first",
      });
      const [attempt] = yield* store.sql<{
        thread_id: ThreadId;
      }>`SELECT thread_id FROM bot_attempts WHERE item_id=${item.id}`;
      const thread = attempt!.thread_id;
      yield* store.sql`UPDATE bot_attempts SET phase='running' WHERE thread_id=${thread}`;
      yield* store.sql`UPDATE bot_items SET state='running' WHERE id=${item.id}`;
      const report = {
        requestId: "one",
        state: "waiting" as const,
        summary: "Draft ready",
        reason: "Waiting for CI",
      };
      yield* feedback.report(thread, report);
      yield* feedback.report(thread, report);
      assert.equal((yield* store.sql`SELECT 1 FROM bot_work_reports`).length, 1);
      assert.equal(
        (yield* Effect.flip(feedback.report(thread, { ...report, summary: "Different" })))._tag,
        "BotRequestError",
      );
      const id = yield* feedback.propose(thread, {
        requestId: "note",
        text: "Review both clients.",
      });
      const ref = { botId: profile.id, projectId };
      assert.lengthOf((yield* store.memory(ref)).entries, 0);
      yield* feedback.decide({ ...ref, proposalId: id, decision: "accept" }, "reviewer");
      assert.equal((yield* store.memory(ref)).entries[0]?.text, "Review both clients.");
      assert.lengthOf((yield* store.memory({ ...ref, projectId: null })).entries, 0);
      const stale = yield* feedback.propose(thread, {
        requestId: "second",
        text: "Earlier suggestion",
      });
      yield* store.saveMemory({ ...ref, expectedRevision: 1, text: "Human edit" }, "reviewer");
      assert.equal(
        (yield* Effect.flip(
          feedback.decide({ ...ref, proposalId: stale, decision: "accept" }, "reviewer"),
        ))._tag,
        "BotRequestError",
      );
      yield* store.sql`UPDATE bot_attempts SET phase='finished' WHERE thread_id=${thread}`;
      assert.equal(
        (yield* Effect.flip(feedback.report(thread, { ...report, requestId: "late" })))._tag,
        "BotRequestError",
      );
    }).pipe(Effect.provide(layer)),
);

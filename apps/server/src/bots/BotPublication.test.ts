import { assert, it } from "@effect/vitest";
import { ProjectId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Settings from "../serverSettings.ts";
import * as Store from "./BotStore.ts";
import * as WorkspaceTest from "./testWorkspaceLayer.ts";
import * as Publication from "./BotPublication.ts";

it.effect(
  "claims a draft once and reconciles a late receipt against the version that was sent",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        projectId = ProjectId.make("project"),
        botId = "review";
      yield* store.save({
        botId,
        name: "Review",
        purpose: "",
        expectedRevision: 0,
        modelSelection: null,
        runtimeMode: "approval-required",
        projectIds: [projectId],
        pinned: false,
        lifecycle: "active",
      });
      const item = yield* store.submit(
        { botId, projectId, instruction: "Review", requestId: "first" },
        { external: true, ceiling: "approval-required" },
      );
      yield* store.sql`INSERT INTO bot_github_bindings(id,bot_id,project_id,repo_id,repository,app_id,app_slug,installation_id,hook_token,started_at,cursor)
   VALUES('binding',${botId},${projectId},'7','example/source','8','review-app','9','endpoint','start','start')`;
      yield* store.sql`INSERT INTO bot_github_reviews(item_id,binding_id,bot_id,repository,repo_id,number,base_sha,head_sha,draft,draft_revision)
   VALUES(${item.id},'binding',${botId},'example/source','7',1,'A','B','First draft',1)`;
      const input = { botId, itemId: item.id, baseSha: "A", headSha: "B", draftRevision: 1 };
      const sender = yield* Publication.make;
      assert.equal(
        (yield* Effect.flip(sender.claim(input, "automatic", true)))._tag,
        "BotGitHubError",
      );
      assert.equal(
        (yield* Effect.flip(sender.claim({ ...input, headSha: "C" }, "stale", false)))._tag,
        "BotGitHubError",
      );
      const [a, b] = yield* Effect.all(
        [
          Effect.result(sender.claim(input, "first", false)),
          Effect.result(sender.claim(input, "second", false)),
        ],
        { concurrency: 2 },
      );
      const won = a._tag === "Success" ? a : b;
      assert.equal(won._tag, "Success");
      assert.isTrue(a._tag !== b._tag);
      if (won._tag !== "Success") return;
      const recovered = yield* Publication.make;
      yield* store.sql`UPDATE bot_github_reviews SET head_sha='C',draft_revision=2,draft='Next draft',publish_state='draft' WHERE item_id=${item.id}`;
      assert.equal(
        (yield* Effect.flip(
          recovered.claim({ ...input, headSha: "C", draftRevision: 2 }, "third", false),
        ))._tag,
        "BotGitHubError",
      );
      yield* recovered.record(won.success, {
        id: 12,
        html_url: "https://github.com/example/source/pull/1#issuecomment-12",
      });
      assert.equal((yield* store.detail({ botId, itemId: item.id })).state, "needs_you");
      const current = yield* recovered.claim(
        { ...input, headSha: "C", draftRevision: 2 },
        "current",
        false,
      );
      yield* recovered.record(current, {
        id: 13,
        html_url: "https://github.com/example/source/pull/1#issuecomment-13",
      });
      const firstDone = yield* store.detail({ botId, itemId: item.id });
      yield* recovered.record(current, {
        id: 13,
        html_url: "https://github.com/example/source/pull/1#issuecomment-13",
      });
      const done = yield* store.detail({ botId, itemId: item.id });
      assert.equal(done.state, "done");
      assert.equal(done.revision, firstDone.revision);
      const [doc] = yield* store.sql<{
        document: string;
        body: string;
      }>`SELECT document,body FROM bot_memory WHERE author='journal' AND revision>0`;
      assert.match(doc!.document, /^memory\/journal\/\d{4}-\d{2}\.md$/);
      assert.equal(doc!.body.trim().split("\n").length, 1);
      assert.include(doc!.body, "example/source#1");
      const local = yield* store.submit({
        botId,
        projectId,
        instruction: "Compare notes",
        requestId: "no-pr",
      });
      yield* store.sql`UPDATE bot_items SET state='waiting',result='Compared two options' WHERE id=${local.id}`;
      const pending = yield* store.detail({ botId, itemId: local.id });
      yield* store.act({
        botId,
        itemId: local.id,
        expectedRevision: pending.revision,
        action: "complete",
      });
      const journal = (yield* store.memory({ botId, projectId, document: doc!.document }))
        .entries[0]!.text;
      assert.equal(journal.trim().split("\n").length, 2);
      assert.include(journal, "Compare notes | Compared two options");
      assert.equal(yield* store.flushJournal(), 0);
    }).pipe(
      Effect.provide(
        Store.layer.pipe(
          Layer.provide(WorkspaceTest.layer),
          Layer.provideMerge(Layer.merge(Sqlite.layerMemory, Settings.layerTest())),
        ),
      ),
    ),
);

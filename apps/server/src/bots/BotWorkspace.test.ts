import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { BotRequestError, ProjectId, ThreadId, type BotSaveInput } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Settings from "../serverSettings.ts";
import * as Store from "./BotStore.ts";
import * as BotTurnContext from "./BotTurnContext.ts";
import * as BotMentionContext from "./BotMentionContext.ts";
import * as Option from "effect/Option";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import * as Workspace from "./BotWorkspace.ts";
import * as TestWorkspace from "./testWorkspaceLayer.ts";

const decodeSnapshot = Schema.decodeEffect(Store.botContextJson);
const layer = Store.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Sqlite.layerMemory, Settings.layerTest(), TestWorkspace.layer)),
  Layer.provideMerge(NodeServices.layer),
);
const show = ProjectId.make("show"),
  draw = ProjectId.make("draw");
const bot: BotSaveInput = {
  botId: "review",
  name: "审查助手",
  purpose: "Review local changes",
  expectedRevision: 0,
  projectIds: [show, draw],
  modelSelection: null,
  runtimeMode: "approval-required",
  pinned: false,
  lifecycle: "active",
};
const isBotRequestError = Schema.is(BotRequestError);
const reason = (err: unknown) => (isBotRequestError(err) ? err.reason : null);

it.effect(
  "materializes a legacy workspace once and keeps existing files and revisions across renames",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        fs = yield* FileSystem.FileSystem,
        path = yield* Path.Path,
        sql = store.sql;
      yield* sql`INSERT INTO bots(id,name,purpose,project_ids,runtime_mode,lifecycle,pinned,revision,updated_at)
   VALUES('review','审查助手','Existing instructions','["show","draw"]','approval-required','active',0,7,'2026-01-01')`;
      yield* sql`INSERT INTO bot_memory(bot_id,scope,revision,body,author,updated_at) VALUES('review','',2,'Shared conventions','owner','2026-01-01'),('review','show',1,'Show conventions','owner','2026-01-01')`;
      const [home, other] = yield* Effect.all(
        [store.workspace.ensure("review"), store.workspace.ensure("review")],
        { concurrency: 2 },
      );
      assert.equal(home.root, other.root);
      for (const name of [
        "AGENTS.md",
        "CLAUDE.md",
        "IDENTITY.md",
        "SOUL.md",
        "MEMORY.md",
        "memory",
        "files",
        "projects",
      ])
        assert.isTrue(yield* fs.exists(path.join(home.root, name)), name);
      assert.equal(
        yield* fs.readFileString(path.join(home.root, "SOUL.md")),
        "Existing instructions",
      );
      assert.equal(
        yield* fs.readFileString(path.join(home.root, "MEMORY.md")),
        "Shared conventions",
      );
      assert.equal(
        yield* fs.readFileString(path.join(home.root, Workspace.memoryPath(show))),
        "Show conventions",
      );
      yield* fs.writeFileString(path.join(home.root, "AGENTS.md"), "Owner's instructions");
      yield* store.save({
        ...bot,
        name: "Renamed",
        purpose: "Existing instructions",
        expectedRevision: 7,
      });
      const again = yield* (yield* Workspace.make).ensure("review");
      assert.equal(again.root, home.root);
      assert.equal(
        yield* fs.readFileString(path.join(home.root, "AGENTS.md")),
        "Owner's instructions",
      );
      assert.equal((yield* store.memory({ botId: bot.botId, projectId: null })).entries.length, 1);
      yield* store.save({ ...bot, botId: "second", name: "Renamed" });
      assert.notEqual((yield* store.workspace.locate("second")).root, home.root);
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "snapshots editor changes and exposes only the calling bot's shared or bound project topics",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        fs = yield* FileSystem.FileSystem,
        path = yield* Path.Path;
      yield* store.save(bot);
      const { root } = yield* store.workspace.locate(bot.botId);
      yield* fs.writeFileString(path.join(root, "SOUL.md"), "Instructions edited on disk");
      yield* fs.writeFileString(path.join(root, "MEMORY.md"), "Shared on disk");
      for (const [id, text] of [
        [show, "Show only"],
        [draw, "Draw only"],
      ] as const) {
        const file = path.join(root, Workspace.memoryPath(id));
        yield* fs.writeFileString(file, text);
        yield* fs.writeFileString(path.join(path.dirname(file), "memory", "release.md"), text);
      }
      yield* fs.writeFileString(path.join(root, "memory", "shared.md"), "Shared topic");
      const item = yield* store.submit({
        botId: bot.botId,
        projectId: show,
        requestId: "one",
        instruction: "Review",
      });
      const [attempt] = yield* store.sql<{
        thread_id: ThreadId;
        snapshot: string;
      }>`SELECT thread_id,snapshot FROM bot_attempts WHERE item_id=${item.id}`;
      const snap = yield* decodeSnapshot(attempt!.snapshot);
      assert.equal(snap.purpose, "Instructions edited on disk");
      assert.sameMembers(
        snap.notes.map((n) => n.body),
        ["Show only", "Shared on disk"],
      );
      assert.isTrue(snap.topics!.some((s) => s.includes("shared.md")));
      assert.isTrue(snap.topics!.some((s) => s.includes("release.md")));
      assert.deepEqual(
        yield* store.workspace.readTopic(attempt!.thread_id, {
          scope: "project",
          topic: "release.md",
        }),
        { text: "Show only", nextOffset: null },
      );
      assert.deepEqual(yield* store.workspace.readTopic(attempt!.thread_id, { scope: "shared" }), {
        topics: ["shared.md"],
        next: null,
      });
      assert.equal(
        reason(
          yield* Effect.flip(
            store.workspace.readTopic(ThreadId.make("unrelated"), { scope: "shared" }),
          ),
        ),
        "project",
      );
      const profile = yield* store.profile(bot.botId);
      yield* store.save({
        ...bot,
        purpose: profile.purpose,
        expectedRevision: profile.revision,
        projectIds: [draw],
      });
      assert.equal(
        reason(
          yield* Effect.flip(
            store.workspace.readTopic(attempt!.thread_id, {
              scope: "project",
              topic: "release.md",
            }),
          ),
        ),
        "project",
      );
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "rejects stale saves, preserves divergent edits and never follows linked topic files",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        fs = yield* FileSystem.FileSystem,
        path = yield* Path.Path;
      yield* store.save(bot);
      const { root } = yield* store.workspace.locate(bot.botId);
      const ref = { botId: bot.botId, projectId: null },
        ui = yield* store.saveMemory({ ...ref, text: "UI revision", expectedRevision: 0 }, "owner");
      const file = { botId: bot.botId, path: "MEMORY.md" },
        original = yield* store.workspace.read(file);
      yield* fs.writeFileString(path.join(root, file.path), "Editor revision");
      assert.equal(
        reason(
          yield* Effect.flip(
            store.workspace.write({ ...file, expectedVersion: original.version, text: "Stale" }),
          ),
        ),
        "conflict",
      );
      assert.equal(
        reason(
          yield* Effect.flip(
            store.saveMemory({ ...ref, expectedRevision: ui.revision, text: "Stale" }, "owner"),
          ),
        ),
        "conflict",
      );
      assert.equal((yield* store.memory(ref)).entries[0]?.text, "Editor revision");
      yield* store.sql`UPDATE bots SET purpose='Committed UI edit',revision=revision+1 WHERE id=${bot.botId}`;
      yield* fs.writeFileString(path.join(root, "SOUL.md"), "Concurrent disk edit");
      const restored = yield* Workspace.make;
      yield* restored.ensure(bot.botId);
      assert.equal((yield* store.profile(bot.botId)).purpose, "Concurrent disk edit");
      const recovered = yield* restored.list({ botId: bot.botId, directory: "recovered" });
      assert.lengthOf(recovered.entries, 1);
      assert.equal(
        (yield* restored.read({
          botId: bot.botId,
          path: "recovered/" + recovered.entries[0]!.name,
        })).text,
        "Committed UI edit",
      );
      if ((yield* HostProcess.Platform) !== "win32") {
        yield* fs.symlink(path.join(root, "SOUL.md"), path.join(root, "memory", "linked.md"));
        assert.equal(
          reason(yield* Effect.flip(restored.read({ botId: bot.botId, path: "memory/linked.md" }))),
          "workspace_path",
        );
      }
      assert.equal(
        reason(yield* Effect.flip(restored.read({ botId: bot.botId, path: "../SOUL.md" }))),
        "workspace_path",
      );
      const topic = { botId: bot.botId, path: "memory/choice.md" };
      yield* restored.write({ ...topic, text: "New", expectedVersion: null });
      const saved = yield* restored.read(topic);
      const writes = yield* Effect.forEach(
        ["one", "two"],
        (text) => Effect.result(restored.write({ ...topic, text, expectedVersion: saved.version })),
        { concurrency: 2 },
      );
      assert.lengthOf(
        writes.filter((w) => w._tag === "Success"),
        1,
      );
      const winner = yield* restored.read(topic);
      assert.include(["one", "two"], winner.text);
      yield* restored.write({ ...topic, text: null, expectedVersion: winner.version });
      assert.equal(reason(yield* Effect.flip(restored.read(topic))), "not_found");
    }).pipe(Effect.provide(layer)),
);

it("bounds context in UTF-8 without splitting Unicode", () => {
  const text = BotTurnContext.boundedText("界".repeat(4096), 4096);
  assert.isAtMost(new TextEncoder().encode(text).length, 4096);
  assert.notInclude(text, "�");
  assert.equal(BotTurnContext.boundedText("Review", 4096), "Review");
});

it.effect("refreshes bot context on each turn without crossing project scopes", () =>
  Effect.gen(function* () {
    const store = yield* Store.BotStore;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* store.save(bot);
    const { root } = yield* store.workspace.ensure(bot.botId);
    const work = yield* store.submit({
      botId: bot.botId,
      projectId: show,
      requestId: "context",
      instruction: "Review",
    });
    const [attempt] = yield* store.sql<{
      thread_id: ThreadId;
    }>`SELECT thread_id FROM bot_attempts WHERE item_id=${work.id}`;
    yield* fs.writeFileString(path.join(root, "IDENTITY.md"), "IDENTITY_ONLY");
    yield* fs.writeFileString(path.join(root, "SOUL.md"), "SOUL_ONLY");
    yield* fs.writeFileString(path.join(root, "MEMORY.md"), "SHARED_ONLY");
    yield* fs.writeFileString(path.join(root, Workspace.memoryPath(show)), "SHOW_ONLY");
    yield* fs.writeFileString(path.join(root, Workspace.memoryPath(draw)), "DRAW_ONLY");
    const read = () => BotTurnContext.forThread(store, attempt!.thread_id);
    const first = (yield* read()).map((x) => x.text).join("\n");
    for (const marker of ["IDENTITY_ONLY", "SOUL_ONLY", "SHARED_ONLY", "SHOW_ONLY"])
      assert.include(first, marker);
    assert.notInclude(first, "DRAW_ONLY");
    yield* fs.writeFileString(path.join(root, "MEMORY.md"), "UPDATED_ONLY");
    const next = (yield* read()).map((x) => x.text).join("\n");
    assert.include(next, "UPDATED_ONLY");
    assert.notInclude(next, "SHARED_ONLY");
    const archive = yield* store.workspace.readTopic(attempt!.thread_id, {
      scope: "shared",
      document: "archive",
    });
    assert.isTrue(
      "text" in archive &&
        archive.text.includes("SHARED_ONLY") &&
        !archive.text.includes("UPDATED_ONLY"),
    );
    yield* store.save({ ...bot, botId: "other", name: "Other bot", projectIds: [draw] });
    const mention = (botId: string) =>
      formatComposerContextReference({
        kind: "bot",
        contextId: toKindScopedComposerContextId("bot", botId),
        label: botId,
      });
    const records = yield* BotMentionContext.resolveRecords(
      Option.some(store),
      attempt!.thread_id,
      show,
      mention(bot.botId) + " " + mention("other"),
      [],
    );
    assert.equal(records.length, 1);
    assert.equal(records[0]?.label, bot.name);
    assert.equal((yield* store.list({ botId: "other" })).total, 0);
    assert.deepEqual(yield* BotTurnContext.forThread(store, ThreadId.make("unrelated")), []);
  }).pipe(Effect.provide(layer)),
);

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
import * as MemorySearch from "./BotMemorySearch.ts";
import { applyOperation, dueMemoryWork, maintenanceEvidence } from "./BotMemoryMaintenance.ts";
import { memoryEntries } from "./botMemoryDocuments.ts";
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
      document: "history",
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

it.effect(
  "tidies existing entries independently and retains the originals in the project archive",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore;
      yield* store.save(bot);
      const ref = { botId: bot.botId, projectId: show };
      yield* store.saveMemory(
        { ...ref, expectedRevision: 0, text: "Alpha\nBeta\nObsolete\nLong detail\n" },
        "owner",
      );
      const [a, b, c, d] = memoryEntries((yield* store.memory(ref)).entries[0]!.text);
      const base = { document: "MEMORY.md", topic: "", text: "", entries: [] };
      yield* applyOperation(store, ref, "tidy", {
        ...base,
        op: "merge",
        text: "Merged",
        entries: [a!.id, b!.id],
      });
      assert.equal(
        (yield* Effect.flip(
          applyOperation(store, ref, "tidy", { ...base, op: "retire", entries: [a!.id] }),
        ))._tag,
        "BotRequestError",
      );
      yield* applyOperation(store, ref, "tidy", { ...base, op: "retire", entries: [c!.id] });
      yield* applyOperation(store, ref, "tidy", {
        ...base,
        op: "demote",
        topic: "details.md",
        entries: [d!.id],
      });
      yield* applyOperation(store, ref, "review", {
        ...base,
        op: "add",
        text: "Check the release signature.",
      });
      assert.equal(
        (yield* store.memory(ref)).entries[0]!.text,
        "Merged\nCheck the release signature.\n",
      );
      assert.equal(
        (yield* store.memory({ ...ref, document: "memory/details.md" })).entries[0]!.text,
        "Long detail\n",
      );
      const archive = (yield* store.memory({ ...ref, document: "memory/archive.md" })).entries[0]!
        .text;
      for (const fact of ["Alpha", "Beta", "Obsolete", "Long detail"])
        assert.include(archive, fact);
      const archiveRef = { ...ref, document: "memory/archive.md" };
      const snapshot = (yield* store.memory(archiveRef)).entries[0]!;
      const restore = { ...archiveRef, expectedRevision: snapshot.revision, restoreLine: 0 };
      const revived = yield* store.saveMemory(restore, "owner"),
        again = yield* store.saveMemory(restore, "owner");
      assert.equal(revived.revision, again.revision);
      assert.include(revived.text, "Alpha");
      assert.include(revived.text, "Check the release signature.");
      assert.equal((yield* store.memory({ ...ref, projectId: draw })).entries.length, 0);
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "searches current files, archived facts and receipts without crossing bot or project boundaries",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        search = yield* MemorySearch.make;
      yield* store.save(bot);
      yield* store.save({ ...bot, botId: "another" });
      const sample = yield* store.submit({
        botId: bot.botId,
        projectId: show,
        instruction: "发布测试",
        requestId: "search",
      });
      const [attempt] = yield* store.sql<{
        thread_id: ThreadId;
      }>`SELECT thread_id FROM bot_attempts WHERE item_id=${sample.id}`;
      const thread = attempt!.thread_id;
      const ref = { botId: bot.botId, projectId: show };
      yield* store.saveMemory({ ...ref, expectedRevision: 0, text: "签名发布报告" }, "owner");
      yield* store.saveMemory({ ...ref, expectedRevision: 1, text: "正式发布流程" }, "owner");
      yield* store.saveMemory(
        { ...ref, document: "memory/checks.md", expectedRevision: 0, text: "中文发布检查" },
        "owner",
      );
      yield* store.saveMemory(
        { ...ref, projectId: draw, expectedRevision: 0, text: "隔离发布秘密" },
        "owner",
      );
      yield* store.saveMemory(
        { ...ref, botId: "another", expectedRevision: 0, text: "隔离发布秘密" },
        "owner",
      );
      yield* store.sql`UPDATE bot_items SET state='done',result='发布完成' WHERE id=${sample.id}`;
      yield* store.flushJournal(sample.id);
      yield* store.sql`INSERT INTO orchestration_v2_projection_threads(thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,created_at,updated_at,payload_json)
      VALUES(${thread},${show},'发布线程摘要','codex','approval-required','default','2026-01-01','2026-01-01','{}')`;
      const hits = (yield* search(thread, { query: "发布" })).results;
      assert.includeMembers(
        hits.map((row) => row.kind),
        ["file", "work", "thread"],
      );
      assert.isTrue(hits.some((row) => row.ref.startsWith("memory/journal/")));
      assert.isTrue(hits.some((row) => row.ref === "memory/archive.md"));
      assert.isFalse(hits.some((row) => row.excerpt.includes("秘密")));
      assert.equal((yield* search(thread, { query: "正式发布流程" })).results[0]?.ref, "MEMORY.md");
      assert.equal((yield* search(thread, { query: '" OR *' })).results.length, 0);
      const fs = yield* FileSystem.FileSystem,
        path = yield* Path.Path;
      const home = yield* store.workspace.locate(ref.botId);
      yield* fs.remove(
        path.join(home.root, Workspace.fileParent(Workspace.memoryPath(show)), "memory/checks.md"),
      );
      assert.isFalse(
        (yield* search(thread, { query: "中文发布检查" })).results.some(
          (row) => row.ref === "memory/checks.md",
        ),
      );
      assert.isTrue(
        (yield* search(thread, { query: "中文发布检查" })).results.some(
          (row) => row.ref === "memory/archive.md",
        ),
      );
      assert.equal(
        (yield* store.sql`SELECT count(*) AS n FROM bot_memory_fts WHERE bot_memory_fts MATCH '正式发布'`)[0]
          ?.n,
        1,
      );
      yield* store.save({ ...bot, expectedRevision: 1, projectIds: [draw] });
      assert.equal((yield* Effect.flip(search(thread, { query: "发布" })))._tag, "BotRequestError");
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "resumes due maintenance from completed items and unseen Home messages without journaling chat",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        sql = store.sql;
      yield* store.save(bot);
      const home = ThreadId.make("bot-home:example");
      yield* sql`UPDATE bots SET home_thread_id=${home} WHERE id=${bot.botId}`;
      const [time] = yield* sql<{
        stamp: string;
      }>`SELECT strftime('%Y-%m-%dT%H:%M:%fZ','2026-12-05 12:00:00','utc') AS stamp`;
      const stamp = time!.stamp;
      yield* sql`INSERT INTO orchestration_v2_projection_messages(message_id,thread_id,role,streaming,created_at,updated_at,payload_json)
      VALUES('m1',${home},'user',0,${stamp},${stamp},'{"text":"Prefer a compact table."}')`;
      const ref = { botId: bot.botId, projectId: null };
      const evidence = yield* maintenanceEvidence(sql, ref, home, "", "2026-12-01");
      assert.equal(evidence.messages[0]?.text, "Prefer a compact table.");
      assert.lengthOf(evidence.items, 0);
      assert.deepEqual(yield* dueMemoryWork(sql, stamp), [{ ...ref, kind: "review" }]);
      yield* sql`INSERT INTO bot_memory_runs(bot_id,scope,kind,state,started_at,home_cursor)
      VALUES(${bot.botId},'','review','complete',${stamp},${evidence.messages[0]!.cursor})`;
      assert.isEmpty(yield* dueMemoryWork(sql, stamp));
      assert.equal(yield* store.flushJournal(), 0);
      yield* store.saveMemory(
        { botId: bot.botId, projectId: show, expectedRevision: 0, text: "水".repeat(3100) },
        "owner",
      );
      assert.deepEqual(yield* dueMemoryWork(sql, stamp), [
        { botId: bot.botId, projectId: show, kind: "tidy" },
      ]);
      yield* store.saveMemory(
        { botId: bot.botId, projectId: show, expectedRevision: 1, text: "Small recent edit" },
        "owner",
      );
      yield* sql`UPDATE bot_memory SET updated_at=${stamp} WHERE bot_id=${bot.botId} AND scope=${show} AND document='MEMORY.md' AND revision=2`;
      assert.deepEqual(yield* dueMemoryWork(sql, stamp), [
        { botId: bot.botId, projectId: show, kind: "tidy" },
      ]);
      yield* sql`UPDATE bots SET memory_tidy=0 WHERE id=${bot.botId}`;
      const item = yield* store.submit({
        botId: bot.botId,
        projectId: show,
        instruction: "Release notes",
        requestId: "scheduled",
      });
      yield* sql`UPDATE bot_items SET state='done',result='Check both signatures' WHERE id=${item.id}`;
      assert.deepEqual(yield* dueMemoryWork(sql, stamp), [
        { botId: bot.botId, projectId: show, kind: "review" },
      ]);
      const jobs = yield* maintenanceEvidence(
        sql,
        { ...ref, projectId: show },
        home,
        "",
        "2026-12-01",
      );
      assert.equal(jobs.items[0]?.result, "Check both signatures");
      assert.isEmpty(jobs.messages);
      yield* sql`UPDATE bot_items SET memory_reviewed=memory_done WHERE id=${item.id}`;
      assert.isEmpty(yield* dueMemoryWork(sql, stamp));
    }).pipe(Effect.provide(layer)),
);

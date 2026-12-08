import { assert, it } from "@effect/vitest";
import { type GrokBotExport, ProjectId, ThreadId } from "@renaissancemind/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Settings from "../serverSettings.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Store from "./BotStore.ts";
import * as WorkspaceTest from "./testWorkspaceLayer.ts";
import * as BotImport from "./BotImport.ts";
import * as Feedback from "./BotFeedback.ts";
import { maintenanceEvidence } from "./BotMemoryMaintenance.ts";
import * as Search from "./BotMemorySearch.ts";

const layer = Store.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(WorkspaceTest.layer, Sqlite.layerMemory, Settings.layerTest())),
  Layer.provideMerge(NodeServices.layer),
);
const sample: GrokBotExport = {
  format: "t3.grok-bot/v1",
  name: "Field notes",
  identity: "A field notebook.",
  instructions: "Write field reports.",
  user: "Use metric units.",
  memory: "Keep the original observation.",
  topics: [
    { name: "Field/Notes", text: "First specimen." },
    { name: "Field Notes", text: "Second specimen." },
    { name: "CON", text: "Portable name." },
  ],
};

it.effect("imports owner material once across retries and preserves later T3 edits", () =>
  Effect.gen(function* () {
    const store = yield* Store.BotStore,
      fromGrok = yield* BotImport.make;
    const [a, b] = yield* Effect.all([fromGrok(sample), fromGrok(sample)], { concurrency: 2 });
    assert.equal(a.botId, b.botId);
    assert.notEqual(a.existing, b.existing);
    const bot = yield* store.profile(a.botId),
      ref = { botId: bot.id, projectId: null };
    assert.equal(bot.name, sample.name);
    assert.equal(bot.purpose, sample.instructions);
    assert.deepEqual(bot.projectIds, []);
    assert.equal(
      (yield* store.workspace.read({ ...ref, path: "IDENTITY.md" })).text,
      sample.identity,
    );
    assert.equal(
      (yield* store.memory({ ...ref, document: "USER.md" })).entries[0]?.text,
      sample.user,
    );
    assert.equal(
      (yield* store.workspace.read({ ...ref, path: "memory/grok/Field-Notes.md" })).text,
      "First specimen.",
    );
    assert.equal(
      (yield* store.workspace.read({ ...ref, path: "memory/grok/Field-Notes-2.md" })).text,
      "Second specimen.",
    );
    assert.equal(
      (yield* store.workspace.read({ ...ref, path: "memory/grok/topic-CON.md" })).text,
      "Portable name.",
    );
    yield* store.saveMemory({ ...ref, expectedRevision: 1, text: "An edit made in T3." }, "owner");
    assert.isTrue((yield* fromGrok(sample)).existing);
    assert.equal((yield* store.memory(ref)).entries[0]?.text, "An edit made in T3.");
    assert.deepEqual(
      (yield* store.directory({})).bots.map((row) => row.id),
      [bot.id],
    );
    assert.equal(
      (yield* Effect.flip(fromGrok({ ...sample, instructions: "Invalid\0markdown" })))._tag,
      "BotRequestError",
    );
  }).pipe(Effect.provide(layer)),
);

it.effect("keeps additional chats with their bot across selection, memory writes and search", () =>
  Effect.gen(function* () {
    const store = yield* Store.BotStore,
      fromGrok = yield* BotImport.make,
      feedback = yield* Feedback.make,
      search = yield* Search.make;
    const { botId } = yield* fromGrok(sample),
      other = yield* fromGrok({ ...sample, name: "Second bot" });
    const sql = store.sql,
      home = ThreadId.make("bot-home:one"),
      chat = ThreadId.make("bot-home:two"),
      previous = ThreadId.make("bot-home:old"),
      foreign = ThreadId.make("bot-home:foreign");
    const project = ProjectId.make("scratch");
    yield* sql`UPDATE bots SET home_thread_id=${home} WHERE id=${botId}`;
    yield* sql`INSERT INTO bot_chats VALUES(${chat},${botId},'req1'),(${foreign},${other.botId},'req2')`;
    yield* sql`INSERT INTO bot_previous_homes VALUES(${previous},${botId})`;
    for (const id of [home, chat, previous, foreign])
      yield* sql`INSERT INTO orchestration_v2_projection_threads(thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,created_at,updated_at,payload_json)
    VALUES(${id},${project},${id},'codex','approval-required','default','2026-01-01','2026-01-01','{}')`;
    assert.sameMembers(
      (yield* store.sessions({ botId })).chats.map((row) => row.kind),
      ["home", "chat", "previous"],
    );
    assert.isTrue((yield* store.sessions({ botId, limit: 1 })).hasMore);
    assert.isEmpty((yield* store.sessions({ botId, threadId: foreign })).chats);
    assert.equal((yield* store.turnOwner(chat))?.botId, botId);
    yield* feedback.editMemory(chat, {
      document: "user",
      operation: "add",
      text: "Prefer tables.",
    });
    assert.equal(
      (yield* Effect.flip(
        feedback.editMemory(previous, { document: "user", operation: "add", text: "Old home" }),
      ))._tag,
      "BotRequestError",
    );
    const owner = yield* store.workspace.readTopic(chat, { scope: "shared", document: "user" });
    assert.isTrue("text" in owner && owner.text.includes("Prefer tables."));
    yield* sql`INSERT INTO orchestration_v2_projection_messages(message_id,thread_id,role,streaming,created_at,updated_at,payload_json)
    VALUES('m1',${chat},'user',0,'2026-01-10','2026-01-10','{"text":"Use Monday for reporting."}')`;
    const material = yield* maintenanceEvidence(sql, { botId, projectId: null }, "", "2026-01-01");
    assert.equal(material.messages[0]?.text, "Use Monday for reporting.");
    assert.isTrue(
      (yield* search(home, { query: "bot-home:two" })).results.some((row) => row.ref === chat),
    );
    assert.isEmpty((yield* search(foreign, { query: "Prefer tables." })).results);
  }).pipe(Effect.provide(layer)),
);

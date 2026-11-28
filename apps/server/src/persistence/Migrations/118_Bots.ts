import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE bots (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, purpose TEXT NOT NULL, project_ids TEXT NOT NULL,
    model_json TEXT, runtime_mode TEXT NOT NULL, lifecycle TEXT NOT NULL, pinned INTEGER NOT NULL,
    revision INTEGER NOT NULL, updated_at TEXT NOT NULL, home_thread_id TEXT)`;
  yield* sql`CREATE INDEX bots_directory ON bots(lifecycle, pinned DESC, updated_at DESC, id)`;
  yield* sql`CREATE TABLE bot_memory (
    bot_id TEXT NOT NULL REFERENCES bots(id), scope TEXT NOT NULL, revision INTEGER NOT NULL,
    body TEXT NOT NULL, author TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(bot_id, scope, revision))`;
  yield* sql`CREATE TABLE bot_items (
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id), project_id TEXT NOT NULL,
    title TEXT NOT NULL, instruction TEXT NOT NULL, completion TEXT NOT NULL, isolated INTEGER NOT NULL,
    state TEXT NOT NULL, detail TEXT NOT NULL, result TEXT NOT NULL, current_thread TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    request_id TEXT NOT NULL, UNIQUE(bot_id,request_id))`;
  yield* sql`CREATE INDEX bot_items_list ON bot_items(bot_id,updated_at DESC,id)`;
  yield* sql`CREATE INDEX bot_items_ready ON bot_items(bot_id,state,created_at,id)`;
  yield* sql`CREATE TABLE bot_attempts (
    thread_id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES bot_items(id),
    phase TEXT NOT NULL, snapshot TEXT NOT NULL, created_at TEXT NOT NULL)`;
  yield* sql`CREATE INDEX bot_attempts_item ON bot_attempts(item_id,created_at)`;
});

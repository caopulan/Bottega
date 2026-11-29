import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE bot_app_bindings(
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    app_id TEXT NOT NULL, scope TEXT, secret_name TEXT,
    status TEXT NOT NULL DEFAULT 'unbound', tools TEXT NOT NULL DEFAULT '[]',
    revision INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(bot_id,app_id))`;
  yield* sql`CREATE TABLE bot_app_requests(
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    app_id TEXT NOT NULL, name TEXT NOT NULL, thread_id TEXT NOT NULL, request_id TEXT NOT NULL,
    binding_revision INTEGER NOT NULL, args TEXT NOT NULL, state TEXT NOT NULL,
    result TEXT NOT NULL DEFAULT 'null', created_at TEXT NOT NULL,
    UNIQUE(thread_id,request_id))`;
  yield* sql`CREATE INDEX bot_app_requests_by_bot ON bot_app_requests(bot_id,state,created_at)`;
});

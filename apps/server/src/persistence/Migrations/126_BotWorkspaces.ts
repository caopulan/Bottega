import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bots ADD COLUMN workspace_folder TEXT`;
  yield* sql`CREATE UNIQUE INDEX bot_workspace_folder ON bots(workspace_folder) WHERE workspace_folder IS NOT NULL`;
  yield* sql`CREATE TABLE bot_workspace_documents (
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    path TEXT NOT NULL, disk_hash TEXT NOT NULL, PRIMARY KEY(bot_id,path))`;
  yield* sql`CREATE TABLE bot_previous_homes (
    thread_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE)`;
});

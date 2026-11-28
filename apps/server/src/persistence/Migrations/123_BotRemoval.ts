import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bot_removals(bot_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,remove_threads INTEGER NOT NULL,finished INTEGER NOT NULL)`;
  yield* sql`CREATE INDEX IF NOT EXISTS scheduled_tasks_bot ON scheduled_tasks(bot_id) WHERE bot_id IS NOT NULL`;
});

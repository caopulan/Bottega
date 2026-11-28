import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bot_items ADD COLUMN source_thread_id TEXT`;
  yield* sql`ALTER TABLE bot_items ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]'`;
  yield* sql`CREATE INDEX bot_items_source ON bot_items(source_thread_id,updated_at DESC) WHERE source_thread_id IS NOT NULL`;
});

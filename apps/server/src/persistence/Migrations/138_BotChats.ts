import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE bot_chats(thread_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, UNIQUE(bot_id,request_id))`;
  yield* sql`CREATE VIEW bot_home_sessions AS
    SELECT id AS bot_id,home_thread_id AS thread_id,'home' AS kind FROM bots WHERE home_thread_id IS NOT NULL
    UNION ALL SELECT bot_id,thread_id,'chat' FROM bot_chats
    UNION ALL SELECT bot_id,thread_id,'previous' FROM bot_previous_homes`;
  yield* sql`DROP VIEW bot_memory_thread_owners`;
  yield* sql`CREATE VIEW bot_memory_thread_owners AS SELECT bot_id,'' AS scope,thread_id FROM bot_home_sessions
    UNION ALL SELECT i.bot_id,i.project_id,a.thread_id FROM bot_attempts a JOIN bot_items i ON i.id=a.item_id`;
});

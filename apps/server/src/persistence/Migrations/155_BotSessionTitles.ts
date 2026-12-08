import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE collaboration_rooms ADD COLUMN title_source TEXT`;
  yield* sql`UPDATE collaboration_rooms SET title_source='manual' WHERE title_source IS NULL`;
  yield* sql`ALTER TABLE openclaw_conversation_sidebar ADD COLUMN title TEXT`;
  yield* sql`ALTER TABLE openclaw_conversation_sidebar ADD COLUMN title_source TEXT`;
  yield* sql`ALTER TABLE openclaw_project_session_sidebar ADD COLUMN title TEXT`;
  yield* sql`ALTER TABLE openclaw_project_session_sidebar ADD COLUMN title_source TEXT`;
});

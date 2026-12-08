import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE collaboration_rooms ADD COLUMN settled_at INTEGER`;
  yield* sql`ALTER TABLE collaboration_rooms ADD COLUMN unsettled_at INTEGER`;
  yield* sql`ALTER TABLE collaboration_rooms ADD COLUMN latest_user_message_at INTEGER`;
  yield* sql`UPDATE collaboration_rooms SET latest_user_message_at=(
    SELECT MAX(created_at) FROM collaboration_messages
    WHERE room_id=collaboration_rooms.id AND json_extract(author_json,'$.kind')='user'
  ) WHERE project_id IS NOT NULL AND worker_thread_id IS NULL`;
});

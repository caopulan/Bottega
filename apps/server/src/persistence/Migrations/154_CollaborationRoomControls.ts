import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Development builds ran this same transaction at 151 before the fork shipped migration 152.
  const previous =
    yield* sql`SELECT 1 FROM effect_sql_migrations WHERE migration_id = 151 AND name = 'CollaborationRoomControls'`;
  if (previous.length) return;
  yield* sql`ALTER TABLE collaboration_rooms ADD COLUMN settings_json TEXT`;
  yield* sql`ALTER TABLE collaboration_rooms ADD COLUMN settings_version INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE collaboration_messages ADD COLUMN reply_to_id TEXT`;
  yield* sql`ALTER TABLE collaboration_messages ADD COLUMN uploads_json TEXT`;
  yield* sql`CREATE TABLE collaboration_stops (request_id TEXT NOT NULL, delivery_id TEXT NOT NULL, PRIMARY KEY(request_id, delivery_id))`;
  yield* sql`ALTER TABLE collaboration_proposals ADD COLUMN automatic INTEGER NOT NULL DEFAULT 1`;
  yield* sql`ALTER TABLE collaboration_proposals ADD COLUMN dispatched_instruction TEXT`;
});

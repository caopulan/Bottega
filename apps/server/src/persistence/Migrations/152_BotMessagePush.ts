import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE private_push_devices ADD COLUMN bot_messages_enabled INTEGER NOT NULL DEFAULT 0`;
  yield* sql`CREATE TABLE private_bot_push_deliveries (
    device_id TEXT NOT NULL REFERENCES private_push_devices(device_id) ON DELETE CASCADE,
    message_key TEXT NOT NULL,
    session_id TEXT NOT NULL,
    payload TEXT,
    expires_at INTEGER NOT NULL,
    next_attempt_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (device_id, message_key)
  )`;
  yield* sql`CREATE INDEX private_bot_push_due ON private_bot_push_deliveries(next_attempt_at) WHERE payload IS NOT NULL`;
  yield* sql`CREATE INDEX private_bot_push_expiry ON private_bot_push_deliveries(expires_at)`;
});

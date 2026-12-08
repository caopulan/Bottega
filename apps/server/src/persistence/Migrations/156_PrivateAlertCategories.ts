import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE private_push_devices ADD COLUMN alert_categories_json TEXT`;
  yield* sql`ALTER TABLE private_push_devices ADD COLUMN alert_categories_revision INTEGER`;
  yield* sql`ALTER TABLE private_bot_push_deliveries ADD COLUMN category TEXT NOT NULL DEFAULT 'botMessages'`;
  yield* sql`ALTER TABLE private_bot_push_deliveries ADD COLUMN bot_key TEXT`;
  yield* sql`UPDATE private_bot_push_deliveries SET bot_key = CASE json_extract(payload, '$.body.target.kind')
    WHEN 'bot' THEN json_array('bot', json_extract(payload, '$.body.target.botId'))
    WHEN 'openclaw' THEN json_array('openclaw', json_extract(payload, '$.body.target.bindingId'), json_extract(payload, '$.body.target.agentId'))
    END WHERE payload IS NOT NULL AND json_valid(payload)`;
  yield* sql`CREATE TABLE private_push_muted_bots (bot_key TEXT PRIMARY KEY, payload TEXT NOT NULL)`;
  yield* sql`CREATE TABLE private_alert_dedupes (key TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`;
});

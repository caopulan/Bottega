import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE private_push_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    team_id TEXT,
    key_id TEXT,
    bundle_id TEXT,
    aps_environment TEXT NOT NULL DEFAULT 'production',
    alerts_enabled INTEGER NOT NULL DEFAULT 1,
    key_fingerprint TEXT,
    updated_at TEXT NOT NULL,
    last_delivery_at TEXT,
    last_error TEXT
  )`;
  yield* sql`CREATE TABLE private_push_devices (
    device_id TEXT PRIMARY KEY,
    session_id TEXT,
    label TEXT NOT NULL,
    bundle_id TEXT NOT NULL,
    aps_environment TEXT NOT NULL,
    ios_major_version INTEGER,
    app_version TEXT,
    alert_token TEXT,
    widget_push_token TEXT,
    widget_kinds_json TEXT NOT NULL DEFAULT '[]',
    live_activity_push_to_start_token TEXT,
    live_activity_update_token TEXT,
    active_activity_id TEXT,
    alerts_enabled INTEGER NOT NULL DEFAULT 1,
    live_activities_enabled INTEGER NOT NULL DEFAULT 1,
    widgets_enabled INTEGER NOT NULL DEFAULT 1,
    snapshot_token_version INTEGER NOT NULL DEFAULT 1,
    last_registered_at TEXT NOT NULL,
    last_push_at TEXT,
    last_push_error TEXT,
    last_widget_refresh_at TEXT
  )`;
  yield* sql`CREATE INDEX private_push_devices_session_idx ON private_push_devices(session_id)`;
});

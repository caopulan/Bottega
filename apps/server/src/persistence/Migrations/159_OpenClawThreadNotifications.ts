import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE openclaw_thread_origins (
    thread_id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    session_key TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`;
  yield* sql`CREATE TABLE openclaw_thread_notifications (
    id TEXT PRIMARY KEY,
    binding_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    session_key TEXT NOT NULL,
    source_thread_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    status TEXT NOT NULL,
    body TEXT NOT NULL,
    message TEXT NOT NULL,
    session_id TEXT,
    run_id TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE(binding_id, source_thread_id, request_id)
  )`;
  yield* sql`CREATE INDEX openclaw_thread_notifications_session ON openclaw_thread_notifications(binding_id, agent_id, session_key, session_id)`;
});

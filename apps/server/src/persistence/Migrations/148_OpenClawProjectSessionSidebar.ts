import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE openclaw_project_session_sidebar (
    binding_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_key TEXT NOT NULL,
    settled_at INTEGER, unsettled_at INTEGER, latest_user_message_at INTEGER,
    PRIMARY KEY(binding_id, agent_id, session_key)
  )`;
  yield* sql`CREATE TABLE openclaw_project_session_sends (
    binding_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_key TEXT NOT NULL,
    request_id TEXT NOT NULL,
    PRIMARY KEY(binding_id, agent_id, session_key, request_id)
  )`;
});

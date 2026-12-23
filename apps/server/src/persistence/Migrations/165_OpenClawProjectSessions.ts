import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE openclaw_project_sessions (
    id TEXT PRIMARY KEY,
    binding_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    session_key TEXT NOT NULL,
    session_id TEXT,
    project_id TEXT NOT NULL,
    project_environment_id TEXT NOT NULL,
    project_title TEXT NOT NULL,
    workspace_root TEXT,
    host_label TEXT,
    native_cwd_bound INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    UNIQUE(binding_id, agent_id, session_key)
  )`;
});

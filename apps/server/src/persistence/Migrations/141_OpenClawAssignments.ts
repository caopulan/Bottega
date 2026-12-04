import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE openclaw_project_assignments (
    id TEXT PRIMARY KEY, binding_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_key TEXT NOT NULL,
    source_thread_id TEXT NOT NULL, project_id TEXT NOT NULL, request_id TEXT NOT NULL, instruction TEXT NOT NULL, message TEXT NOT NULL,
    session_id TEXT, run_id TEXT, phase TEXT NOT NULL, result TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
    UNIQUE(binding_id, source_thread_id, request_id)
  )`;
  yield* sql`CREATE INDEX openclaw_assignments_pending ON openclaw_project_assignments(binding_id,created_at) WHERE phase IN ('pending','sending')`;
  yield* sql`CREATE INDEX openclaw_assignments_source ON openclaw_project_assignments(source_thread_id, created_at DESC)`;
});

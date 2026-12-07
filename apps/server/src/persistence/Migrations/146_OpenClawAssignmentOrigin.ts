import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE openclaw_project_assignments ADD COLUMN origin TEXT NOT NULL DEFAULT 'unknown'
    CHECK(origin IN ('user','mcp','unknown'))`;
  yield* sql`CREATE INDEX openclaw_assignments_native_session ON openclaw_project_assignments(binding_id,agent_id,session_key,session_id)`;
});

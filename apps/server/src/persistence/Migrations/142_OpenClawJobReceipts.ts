import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE openclaw_job_creations (
    binding_id TEXT NOT NULL, agent_id TEXT NOT NULL, request_id TEXT NOT NULL,
    signature TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(binding_id, agent_id, request_id)
  )`;
});

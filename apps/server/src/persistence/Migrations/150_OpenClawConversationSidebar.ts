import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE openclaw_conversation_sidebar (
    binding_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_key TEXT NOT NULL,
    pinned INTEGER, settled INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (binding_id, agent_id, session_key)
  )`;
});

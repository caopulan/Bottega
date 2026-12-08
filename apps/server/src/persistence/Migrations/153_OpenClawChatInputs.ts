import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE openclaw_project_assignments ADD COLUMN input_attachments TEXT`;
  yield* sql`CREATE TABLE openclaw_chat_outbox (
    binding_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_key TEXT NOT NULL,
    session_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL, attachments TEXT NOT NULL,
    reply_to TEXT, signature TEXT NOT NULL, state TEXT NOT NULL, error TEXT,
    PRIMARY KEY (binding_id,agent_id,session_key,session_id,id)
  )`;
  yield* sql`CREATE INDEX openclaw_chat_outbox_ready
    ON openclaw_chat_outbox(binding_id,agent_id,session_key,session_id,position) WHERE state <> 'sent'`;
});

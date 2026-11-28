import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bots ADD COLUMN skill_names TEXT NOT NULL DEFAULT '[]'`;
  yield* sql`ALTER TABLE bots ADD COLUMN max_active INTEGER NOT NULL DEFAULT 1`;
  yield* sql`ALTER TABLE bots ADD COLUMN last_used_at TEXT`;
  yield* sql`CREATE TABLE bot_work_reports(
    thread_id TEXT NOT NULL REFERENCES bot_attempts(thread_id), request_id TEXT NOT NULL,
    state TEXT NOT NULL, summary TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY(thread_id,request_id))`;
  yield* sql`CREATE INDEX bot_reports_latest ON bot_work_reports(thread_id,created_at DESC)`;
  yield* sql`CREATE TABLE bot_memory_proposals(
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id),scope TEXT NOT NULL,
    thread_id TEXT NOT NULL,request_id TEXT NOT NULL,base_revision INTEGER NOT NULL,
    body TEXT NOT NULL, created_at TEXT NOT NULL,decision TEXT,decided_by TEXT,
    UNIQUE(thread_id,request_id))`;
  yield* sql`CREATE INDEX bot_memory_proposals_pending ON bot_memory_proposals(bot_id,scope,created_at) WHERE decision IS NULL`;
});

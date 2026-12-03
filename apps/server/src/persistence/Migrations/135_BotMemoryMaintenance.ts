import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bots ADD COLUMN memory_review INTEGER NOT NULL DEFAULT 1`;
  yield* sql`ALTER TABLE bots ADD COLUMN memory_tidy INTEGER NOT NULL DEFAULT 1`;
  yield* sql`CREATE TABLE bot_memory_runs (
    id INTEGER PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    scope TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, started_at TEXT NOT NULL,
    finished_at TEXT, model TEXT, instance TEXT, applied INTEGER NOT NULL DEFAULT 0,
    skipped INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '', home_cursor TEXT NOT NULL DEFAULT '')`;
  yield* sql`CREATE INDEX bot_memory_runs_recent ON bot_memory_runs(bot_id,scope,kind,id DESC)`;
  yield* sql`CREATE INDEX bot_items_review_due ON bot_items(bot_id,project_id,updated_at) WHERE memory_done>memory_reviewed`;
});

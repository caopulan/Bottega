import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const taskColumns = yield* sql<{ name: string }>`PRAGMA table_info(scheduled_tasks)`;
  if (!taskColumns.some((c) => c.name === "bot_id"))
    yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN bot_id TEXT`;
  const bindingColumns = yield* sql<{ name: string }>`PRAGMA table_info(bot_github_bindings)`;
  if (!bindingColumns.some((c) => c.name === "disconnected_at")) {
    yield* sql`ALTER TABLE bot_github_bindings RENAME TO bot_github_bindings_prior`;
    yield* sql`CREATE TABLE bot_github_bindings (
     id TEXT PRIMARY KEY,bot_id TEXT NOT NULL REFERENCES bots(id),project_id TEXT NOT NULL,repo_id TEXT NOT NULL,repository TEXT NOT NULL,
     app_id TEXT NOT NULL,app_slug TEXT NOT NULL,installation_id TEXT NOT NULL,key_ref TEXT,hook_token TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 1,auto_publish INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,
     started_at TEXT NOT NULL,cursor TEXT NOT NULL,last_sync TEXT,issue TEXT,next_sync INTEGER NOT NULL DEFAULT 0,disconnected_at TEXT)`;
    yield* sql`INSERT INTO bot_github_bindings SELECT *,NULL FROM bot_github_bindings_prior`;
    yield* sql`DROP TABLE bot_github_bindings_prior`;
  }
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS bot_github_active_binding ON bot_github_bindings(bot_id,repo_id) WHERE disconnected_at IS NULL`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_github_due ON bot_github_bindings(enabled,next_sync)`;
  const reviewColumns = yield* sql<{ name: string }>`PRAGMA table_info(bot_github_reviews)`;
  if (!reviewColumns.some((c) => c.name === "repo_id")) {
    yield* sql`ALTER TABLE bot_github_reviews RENAME TO bot_github_reviews_prior`;
    yield* sql`CREATE TABLE bot_github_reviews(item_id TEXT PRIMARY KEY REFERENCES bot_items(id),binding_id TEXT,bot_id TEXT NOT NULL REFERENCES bots(id),
     repository TEXT NOT NULL,repo_id TEXT,requires_publish INTEGER NOT NULL DEFAULT 1,number INTEGER NOT NULL,base_sha TEXT NOT NULL,head_sha TEXT NOT NULL,
     draft TEXT NOT NULL DEFAULT '',draft_revision INTEGER NOT NULL DEFAULT 0,checks TEXT NOT NULL DEFAULT 'pending',closed INTEGER NOT NULL DEFAULT 0,
     publish_state TEXT NOT NULL DEFAULT 'draft',comment_url TEXT,UNIQUE(binding_id,number))`;
    yield* sql`INSERT INTO bot_github_reviews SELECT r.item_id,r.binding_id,i.bot_id,coalesce(b.repository,''),b.repo_id,1,r.number,r.base_sha,r.head_sha,
     r.draft,r.draft_revision,r.checks,r.closed,r.publish_state,r.comment_url FROM bot_github_reviews_prior r JOIN bot_items i ON i.id=r.item_id LEFT JOIN bot_github_bindings b ON r.binding_id=b.id`;
    yield* sql`DROP TABLE bot_github_reviews_prior`;
  }
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS bot_pr_remote ON bot_github_reviews(bot_id,repo_id,number) WHERE repo_id IS NOT NULL`;
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS bot_pr_local ON bot_github_reviews(bot_id,repository COLLATE NOCASE,number) WHERE repo_id IS NULL`;
  yield* sql`CREATE TABLE IF NOT EXISTS bot_followups(
    id TEXT PRIMARY KEY,item_id TEXT NOT NULL REFERENCES bot_items(id),thread_id TEXT NOT NULL,source_thread_id TEXT,
    request_id TEXT NOT NULL,body TEXT NOT NULL,files TEXT NOT NULL,ceiling TEXT,phase TEXT NOT NULL,created_at TEXT NOT NULL,
    UNIQUE(item_id,request_id))`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_followups_queue ON bot_followups(phase,created_at,id)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_followups_source ON bot_followups(source_thread_id,item_id) WHERE source_thread_id IS NOT NULL`;
  yield* sql`CREATE TABLE IF NOT EXISTS bot_pr_requests(bot_id TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,item_id TEXT NOT NULL,PRIMARY KEY(bot_id,request_id))`;
  yield* sql`CREATE TABLE IF NOT EXISTS bot_version_history(item_id TEXT NOT NULL,base_sha TEXT NOT NULL,head_sha TEXT NOT NULL,draft TEXT NOT NULL,comment_url TEXT,draft_revision INTEGER NOT NULL,archived_at TEXT NOT NULL,PRIMARY KEY (item_id,base_sha,head_sha,draft_revision))`;

  const columns = yield* sql<{ name: string }>`PRAGMA table_info(bot_followups)`;
  if (!columns.some((c) => c.name === "ceiling"))
    yield* sql`ALTER TABLE bot_followups ADD COLUMN ceiling TEXT`;
});

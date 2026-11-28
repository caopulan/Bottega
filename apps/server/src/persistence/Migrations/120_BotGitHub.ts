import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE bot_github_bindings (
 id TEXT PRIMARY KEY,bot_id TEXT NOT NULL REFERENCES bots(id),project_id TEXT NOT NULL,repo_id TEXT NOT NULL,repository TEXT NOT NULL,
 app_id TEXT NOT NULL,app_slug TEXT NOT NULL,installation_id TEXT NOT NULL,key_ref TEXT,hook_token TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,
 auto_publish INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,started_at TEXT NOT NULL,cursor TEXT NOT NULL,
 last_sync TEXT,issue TEXT,next_sync INTEGER NOT NULL DEFAULT 0,UNIQUE(bot_id,repo_id))`;
  yield* sql`CREATE INDEX bot_github_due ON bot_github_bindings(enabled,next_sync)`;
  yield* sql`CREATE TABLE bot_github_reviews (item_id TEXT PRIMARY KEY REFERENCES bot_items(id),binding_id TEXT NOT NULL,
 number INTEGER NOT NULL,base_sha TEXT NOT NULL,head_sha TEXT NOT NULL,draft TEXT NOT NULL DEFAULT '',draft_revision INTEGER NOT NULL DEFAULT 0,
 checks TEXT NOT NULL DEFAULT 'pending',closed INTEGER NOT NULL DEFAULT 0,publish_state TEXT NOT NULL DEFAULT 'draft',
 comment_url TEXT,UNIQUE(binding_id,number))`;
  yield* sql`CREATE TABLE bot_github_deliveries(binding_id TEXT NOT NULL,delivery_id TEXT NOT NULL,number INTEGER,comment_id TEXT,
 received_at TEXT NOT NULL,processed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(binding_id,delivery_id))`;
  yield* sql`CREATE INDEX bot_github_unprocessed ON bot_github_deliveries(binding_id,processed,received_at)`;
  yield* sql`CREATE TABLE bot_github_publications (marker TEXT PRIMARY KEY,item_id TEXT NOT NULL,base_sha TEXT NOT NULL,head_sha TEXT NOT NULL,
 revision INTEGER NOT NULL,body TEXT NOT NULL,state TEXT NOT NULL,comment_id TEXT,comment_url TEXT,created_at TEXT NOT NULL)`;
  yield* sql`CREATE INDEX bot_github_uncertain ON bot_github_publications(item_id,state)`;
});

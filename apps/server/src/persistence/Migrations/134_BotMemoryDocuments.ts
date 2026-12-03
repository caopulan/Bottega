import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bot_memory RENAME TO bot_memory_legacy`;
  yield* sql`CREATE TABLE bot_memory (
    bot_id TEXT NOT NULL REFERENCES bots(id), scope TEXT NOT NULL,
    document TEXT NOT NULL DEFAULT 'MEMORY.md', revision INTEGER NOT NULL,
    body TEXT NOT NULL, author TEXT NOT NULL, updated_at TEXT NOT NULL, dirty INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(bot_id,scope,document,revision))`;
  yield* sql`INSERT INTO bot_memory(bot_id,scope,revision,body,author,updated_at)
    SELECT bot_id,scope,revision,body,author,updated_at FROM bot_memory_legacy`;
  yield* sql`DROP TABLE bot_memory_legacy`;
  yield* sql`CREATE INDEX bot_memory_dirty ON bot_memory(bot_id,scope,document) WHERE dirty=1`;
  yield* sql`ALTER TABLE bot_items ADD COLUMN memory_journal TEXT NOT NULL DEFAULT '[]'`;
  yield* sql`ALTER TABLE bot_items ADD COLUMN memory_done INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE bot_items ADD COLUMN memory_reviewed INTEGER NOT NULL DEFAULT 0`;
  yield* sql`CREATE INDEX bot_items_journal ON bot_items(bot_id) WHERE memory_journal!='[]'`;
  // Freeze the receipt with the transition, including when the item is reopened before projection.
  yield* sql`CREATE TRIGGER bot_item_done_journal AFTER UPDATE OF state ON bot_items
    WHEN NEW.state='done' AND OLD.state<>'done' BEGIN
    UPDATE bot_items SET memory_done=NEW.revision,
      memory_journal=json_insert(memory_journal,'$[#]',json_object(
        'day',date(NEW.updated_at,'localtime'),'revision',NEW.revision,'title',substr(NEW.title,1,160),
        'result',substr(coalesce(nullif(NEW.result,''),(SELECT nullif(summary,'') FROM bot_work_reports
          WHERE thread_id=NEW.current_thread ORDER BY rowid DESC LIMIT 1),nullif(NEW.detail,''),'Done'),1,360),
        'pr',coalesce((SELECT g.repository||'#'||r.number FROM bot_github_reviews r JOIN bot_github_bindings g
          ON g.id=r.binding_id WHERE r.item_id=NEW.id),(SELECT json_extract(payload_json,'$.pullRequests[0].url')
          FROM orchestration_v2_projection_threads WHERE thread_id=NEW.current_thread))))
    WHERE id=NEW.id;
    END`;
});

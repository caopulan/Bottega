import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE bot_memory_sources (
    id INTEGER PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    scope TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, body TEXT NOT NULL,
    UNIQUE(bot_id,scope,kind,ref))`;
  const available = yield* sql`CREATE VIRTUAL TABLE bot_memory_fts USING fts5(body,
    content='bot_memory_sources',content_rowid='id',tokenize='trigram')`.pipe(
    Effect.as(true),
    Effect.catchIf(
      (e) => Predicate.hasProperty(e.reason.cause, "errcode") && e.reason.cause.errcode === 1,
      () => Effect.succeed(false),
    ),
  );
  if (available) {
    yield* sql`CREATE TRIGGER bot_memory_search_insert AFTER INSERT ON bot_memory_sources BEGIN
      INSERT INTO bot_memory_fts(rowid,body) VALUES(new.id,new.body); END`;
    yield* sql`CREATE TRIGGER bot_memory_search_delete AFTER DELETE ON bot_memory_sources BEGIN
      INSERT INTO bot_memory_fts(bot_memory_fts,rowid,body) VALUES('delete',old.id,old.body); END`;
    yield* sql`CREATE TRIGGER bot_memory_search_update AFTER UPDATE OF body ON bot_memory_sources WHEN new.body<>old.body BEGIN
      INSERT INTO bot_memory_fts(bot_memory_fts,rowid,body) VALUES('delete',old.id,old.body);
      INSERT INTO bot_memory_fts(rowid,body) VALUES(new.id,new.body); END`;
  }
  const store = sql`INSERT INTO bot_memory_sources(bot_id,scope,kind,ref,body)`;
  const update = sql`ON CONFLICT(bot_id,scope,kind,ref) DO UPDATE SET body=excluded.body WHERE body<>excluded.body`;
  yield* sql`CREATE VIEW bot_memory_thread_owners AS
    SELECT b.id AS bot_id,'' AS scope,b.home_thread_id AS thread_id FROM bots b WHERE b.home_thread_id IS NOT NULL
    UNION ALL SELECT bot_id,'',thread_id FROM bot_previous_homes
    UNION ALL SELECT i.bot_id,i.project_id,a.thread_id FROM bot_attempts a JOIN bot_items i ON i.id=a.item_id`;
  yield* sql`CREATE INDEX IF NOT EXISTS bots_memory_home ON bots(home_thread_id) WHERE home_thread_id IS NOT NULL`;
  const threadBody = sql`t.title||char(10)||coalesce((SELECT substr(coalesce(m.search_text,json_extract(m.payload_json,'$.text')),1,2400)
    FROM orchestration_v2_projection_messages m WHERE m.thread_id=t.thread_id AND m.role='assistant' AND m.streaming=0
    ORDER BY m.created_at DESC,m.message_id DESC LIMIT 1),'')`;
  const threads = sql`SELECT o.bot_id,o.scope,'thread',t.thread_id,${threadBody}
    FROM bot_memory_thread_owners o JOIN orchestration_v2_projection_threads t ON t.thread_id=o.thread_id WHERE t.deleted_at IS NULL`;
  yield* sql`${store} SELECT bot_id,scope,'file',document,body FROM bot_memory m WHERE revision=(
    SELECT max(revision) FROM bot_memory x WHERE x.bot_id=m.bot_id AND x.scope=m.scope AND x.document=m.document)`;
  yield* sql`${store} SELECT bot_id,project_id,'work',id,title||char(10)||result FROM bot_items`;
  yield* sql`${store} ${threads}`;
  yield* sql`CREATE TRIGGER bot_memory_source_file AFTER INSERT ON bot_memory BEGIN
    ${store} VALUES(new.bot_id,new.scope,'file',new.document,new.body) ${update}; END`;
  for (const [event, tag] of [
    ["INSERT", "insert"],
    ["UPDATE OF title,result", "update"],
  ] as const)
    yield* sql`CREATE TRIGGER ${sql("bot_memory_source_item_" + tag)} AFTER ${sql.literal(event)} ON bot_items BEGIN
      ${store} VALUES(new.bot_id,new.project_id,'work',new.id,new.title||char(10)||new.result) ${update}; END`;
  for (const [event, tag, table, condition] of [
    ["INSERT", "thread_insert", "orchestration_v2_projection_threads", "1"],
    [
      "UPDATE OF title,deleted_at",
      "thread_update",
      "orchestration_v2_projection_threads",
      "old.title<>new.title OR old.deleted_at IS NOT new.deleted_at",
    ],
    [
      "INSERT",
      "message_insert",
      "orchestration_v2_projection_messages",
      "new.role='assistant' AND new.streaming=0",
    ],
    [
      "UPDATE OF streaming,payload_json",
      "message_update",
      "orchestration_v2_projection_messages",
      "new.role='assistant' AND new.streaming=0",
    ],
  ] as const) {
    yield* sql`CREATE TRIGGER ${sql("bot_memory_source_" + tag)} AFTER ${sql.literal(event)} ON ${sql(table)}
      WHEN (${sql.literal(condition)}) AND EXISTS(SELECT 1 FROM bot_memory_thread_owners WHERE thread_id=new.thread_id) BEGIN
      ${store} ${threads} AND t.thread_id=new.thread_id ${update};
      END`;
  }
  yield* sql`CREATE TRIGGER bot_memory_source_thread_removed AFTER UPDATE OF deleted_at ON orchestration_v2_projection_threads
    WHEN new.deleted_at IS NOT NULL BEGIN DELETE FROM bot_memory_sources WHERE kind='thread' AND ref=new.thread_id; END`;
  yield* sql`CREATE TRIGGER bot_memory_source_message_deleted AFTER DELETE ON orchestration_v2_projection_messages
    WHEN old.role='assistant' AND old.streaming=0 AND EXISTS(SELECT 1 FROM bot_memory_thread_owners WHERE thread_id=old.thread_id) BEGIN
      ${store} ${threads} AND t.thread_id=old.thread_id ${update}; END`;
  yield* sql`CREATE TRIGGER bot_memory_source_thread_deleted AFTER DELETE ON orchestration_v2_projection_threads BEGIN
    DELETE FROM bot_memory_sources WHERE kind='thread' AND ref=old.thread_id; END`;
  yield* sql`CREATE INDEX bot_memory_source_reference ON bot_memory_sources(kind,ref)`;
});

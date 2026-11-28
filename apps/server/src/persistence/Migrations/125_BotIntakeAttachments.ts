import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE bot_attachment_claims (
    item_id TEXT NOT NULL REFERENCES bot_items(id) ON DELETE CASCADE,
    upload_id TEXT NOT NULL, original TEXT NOT NULL, claimed TEXT NOT NULL,
    PRIMARY KEY(item_id,upload_id))`;
  yield* sql`CREATE INDEX bot_items_created ON bot_items(bot_id,created_at DESC,id DESC)`;
  yield* sql`CREATE INDEX bot_items_by_state ON bot_items(bot_id,state,created_at DESC,id DESC)`;
  yield* sql`ALTER TABLE bot_items ADD COLUMN submitted_instruction TEXT`;
  yield* sql`ALTER TABLE bot_items ADD COLUMN submitted_files TEXT`;
  yield* sql`UPDATE bot_items SET submitted_instruction=instruction,submitted_files=attachments`;
});

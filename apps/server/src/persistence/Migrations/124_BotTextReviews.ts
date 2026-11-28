import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bot_github_bindings ADD COLUMN text_key_id TEXT`;
  yield* sql`ALTER TABLE bot_github_bindings ADD COLUMN text_driver TEXT`;
  yield* sql`ALTER TABLE bot_github_bindings ADD COLUMN text_instance TEXT`;
  yield* sql`ALTER TABLE bot_github_bindings ADD COLUMN text_model TEXT`;
  yield* sql`ALTER TABLE bot_attempts ADD COLUMN text_input_tokens INTEGER`;
  yield* sql`ALTER TABLE bot_attempts ADD COLUMN text_output_tokens INTEGER`;
});

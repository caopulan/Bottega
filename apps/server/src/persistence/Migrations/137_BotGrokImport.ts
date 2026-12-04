import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE bots ADD COLUMN initial_identity TEXT`;
  yield* sql`ALTER TABLE bots ADD COLUMN grok_import_hash TEXT`;
  yield* sql`CREATE UNIQUE INDEX bots_grok_import ON bots(grok_import_hash)`;
});

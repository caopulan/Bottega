import { type ProjectId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as Workspace from "./BotWorkspace.ts";
import { appendLines } from "./botMemoryDocuments.ts";

const receipt = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      day: Schema.String,
      revision: Schema.Int,
      title: Schema.String,
      result: Schema.String,
      pr: Schema.NullOr(Schema.String),
    }),
  ),
);
const inline = (value: string) => value.replace(/\s+/gu, " ").trim();
export const make = Effect.fn("BotJournal.make")(function* (
  workspace: Effect.Success<typeof Workspace.make>,
) {
  const sql = yield* SqlClient.SqlClient;
  return Effect.fn("BotJournal.flush")(function* (itemId?: string) {
    const rows = yield* sql<{ id: string; bot_id: string; project_id: ProjectId; entry: string }>`
      SELECT i.id,i.bot_id,i.project_id,j.value AS entry FROM bot_items i JOIN bots b ON b.id=i.bot_id, json_each(i.memory_journal) j
      WHERE i.memory_journal!='[]' AND EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=i.project_id) AND ${itemId ? sql`i.id=${itemId}` : sql`1`} ORDER BY i.updated_at,j.key LIMIT 64`;
    for (const row of rows) {
      const line = yield* receipt(row.entry);
      const ref = { botId: row.bot_id, projectId: row.project_id };
      const text =
        "- " +
        [line.day, inline(line.title), inline(line.result), line.pr].filter(Boolean).join(" | ");
      const document = "memory/journal/" + line.day.slice(0, 7) + ".md";
      yield* workspace
        .mutate(ref, "journal", [
          {
            document,
            update: Effect.fn("BotMemory.update")(function* (current) {
              const claimed =
                yield* sql`UPDATE bot_items SET memory_journal=json_remove(memory_journal,'$[0]')
          WHERE id=${row.id} AND json_extract(memory_journal,'$[0].revision')=${line.revision} RETURNING id`;
              return claimed.length ? appendLines(current.text, [text]) : current.text;
            }),
          },
        ])
        .pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Bot journal receipt will be retried", { itemId: row.id, cause }),
          ),
        );
    }
    return rows.length;
  });
});

import {
  BotRequestError,
  GrokBotExport,
  GROK_BOT_EXPORT_MAX_BYTES,
} from "@renaissancemind/contracts";
import { randomUuidV4 } from "@renaissancemind/provider-core/server/randomUuid";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as Store from "./BotStore.ts";
import * as Disk from "./botWorkspaceDisk.ts";

const encode = Schema.encodeSync(Schema.fromJsonString(GrokBotExport));

export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore,
    sql = store.sql;
  return Effect.fn("BotImport.fromGrok")(function* (data: GrokBotExport) {
    yield* store.requireEnabled;
    const encoded = encode(data);
    if (
      Buffer.byteLength(encoded) > GROK_BOT_EXPORT_MAX_BYTES ||
      Buffer.byteLength(data.identity) > 12288
    )
      return yield* new BotRequestError({ reason: "memory_limit" });
    const files = [
      { name: "USER.md", text: data.user },
      { name: "MEMORY.md", text: data.memory },
    ];
    const names = new Set<string>();
    for (const topic of data.topics) {
      const stem = Disk.topicStem(topic.name);
      let name = stem;
      for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = stem + "-" + suffix;
      names.add(name.toLowerCase());
      files.push({ name: "memory/grok/" + name + ".md", text: topic.text });
    }
    if (
      [data.name, data.identity, data.instructions, ...files.map((file) => file.text)].some((s) =>
        s.includes("\0"),
      )
    )
      return yield* new BotRequestError({ reason: "workspace_file" });
    const hash = Disk.digest(encoded);
    const result = yield* sql.withTransaction(
      Effect.gen(function* () {
        const id = yield* randomUuidV4,
          at = DateTime.formatIso(yield* DateTime.now);
        const rows = yield* sql<{
          id: string;
        }>`INSERT INTO bots(id,name,purpose,project_ids,model_json,runtime_mode,lifecycle,pinned,revision,updated_at,initial_identity,grok_import_hash)
        VALUES(${id},${data.name},${data.instructions},'[]',NULL,'approval-required','active',0,1,${at},${data.identity || null},${hash})
        ON CONFLICT(grok_import_hash) DO NOTHING RETURNING id`;
        if (!rows.length) {
          const [previous] = yield* sql<{
            id: string;
          }>`SELECT id FROM bots WHERE grok_import_hash=${hash}`;
          return { botId: previous!.id, existing: true };
        }
        for (const file of files) {
          if (!file.text) continue;
          yield* sql`INSERT INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at,dirty)
          VALUES(${id},'',${file.name},0,'','workspace',${at},0),(${id},'',${file.name},1,${file.text},'Grok Bot',${at},1)`;
        }
        return { botId: id, existing: false };
      }),
    );
    yield* store.workspace.ensure(result.botId);
    yield* store.changed;
    return result;
  });
});

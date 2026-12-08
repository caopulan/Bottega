import {
  BotRequestError,
  type BotSearchMemoryInput,
  type ThreadId,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Store from "./BotStore.ts";
import * as Disk from "./botWorkspaceDisk.ts";
import { documentPath } from "./botMemoryDocuments.ts";
import { listDocuments } from "./BotMemoryMaintenance.ts";

export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore,
    sql = store.sql;
  const stamps = new Map<string, string | null>();
  const fts = (yield* sql`SELECT 1 FROM sqlite_master WHERE name='bot_memory_fts'`).length > 0;
  return Effect.fn("BotMemorySearch.search")(function* (
    thread: ThreadId,
    input: typeof BotSearchMemoryInput.Type,
  ) {
    yield* store.requireEnabled;
    const { owner, home } = yield* store.workspace.reader(thread);
    if (input.scope === "project" && !owner.project_id)
      return yield* new BotRequestError({ reason: "project" });
    const scopes =
      input.scope === "shared" || !owner.project_id
        ? [null]
        : input.scope === "project"
          ? [owner.project_id]
          : [null, owner.project_id];
    for (const projectId of scopes) {
      const ref = { botId: owner.bot_id, projectId };
      const listed = yield* listDocuments(store, ref);
      const stored = yield* sql<{
        ref: string;
      }>`SELECT ref FROM bot_memory_sources WHERE bot_id=${ref.botId} AND scope=${projectId ?? ""} AND kind='file' AND body<>''`;
      for (const document of new Set([...listed, ...stored.map((row) => row.ref)])) {
        const path = yield* Disk.io(async () => documentPath({ ...ref, document }));
        const key = home.root + "/" + path;
        const stamp = yield* Disk.io(() => Disk.documentStamp(home.root, path)).pipe(
          Effect.catchIf(
            (e) => e._tag === "BotRequestError" && e.reason === "not_found",
            () => Effect.succeed(null),
          ),
        );
        if (stamps.get(key) === stamp) continue;
        yield* store.workspace.sync(owner.bot_id, home, projectId ?? "", document);
        if (stamps.size >= 4096) stamps.clear();
        stamps.set(key, stamp);
      }
    }
    const useFts = fts && Array.from(input.query).length >= 3;
    const match = useFts
      ? sql`bot_memory_fts MATCH ${'"' + input.query.replaceAll('"', '""') + '"'}`
      : sql`instr(lower(s.body),lower(${input.query}))>0`;
    const start = input.offset ?? 0;
    const rows = yield* sql<{
      scope: string;
      kind: string;
      ref: string;
      excerpt: string;
    }>`SELECT s.scope,s.kind,s.ref,
      substr(s.body,max(1,instr(lower(s.body),lower(${input.query}))-90),300) AS excerpt
      FROM bot_memory_sources s ${useFts ? sql`JOIN bot_memory_fts ON bot_memory_fts.rowid=s.id` : sql``}
      WHERE s.bot_id=${owner.bot_id} AND s.scope IN ${sql.in(scopes.map((id) => id ?? ""))} AND (s.scope='' OR EXISTS(SELECT 1 FROM bots b,json_each(b.project_ids) p WHERE b.id=s.bot_id AND p.value=s.scope))
      AND ${match}
      ORDER BY ${useFts ? sql`rank,` : sql``}s.id DESC LIMIT 21 OFFSET ${start}`;
    return {
      results: rows
        .slice(0, 20)
        .map((row) => ({ ...row, scope: row.scope ? ("project" as const) : ("shared" as const) })),
      nextOffset: rows.length > 20 ? start + 20 : null,
    };
  });
});

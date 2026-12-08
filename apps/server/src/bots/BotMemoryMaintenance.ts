import {
  botMemoryCapacity,
  BotRequestError,
  type BotDocRef,
  type BotMemoryManage,
  type BotMemoryOperation,
  type BotMemoryRunKind,
  type BotMemoryStatus,
  type BotProfile,
  type ModelSelection,
  type ProjectId,
} from "@renaissancemind/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Registry from "../provider/ProviderInstanceRegistry.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as DueHint from "../scheduling/DueHint.ts";
import { indexedMessageCondition } from "../orchestration-v2/messageSearchIndex.ts";
import * as Store from "./BotStore.ts";
import { appendLines, isHistoryFile, memoryEntries } from "./botMemoryDocuments.ts";
import * as Disk from "./botWorkspaceDisk.ts";
import type { MemoryChange } from "./BotWorkspace.ts";

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const fail = (reason: BotRequestError["reason"]) => new BotRequestError({ reason });
const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const scopePath = (projectId: ProjectId | null) =>
  projectId ? "projects/" + Disk.projectFolder(projectId) + "/" : "";
const isTopic = (document: string) =>
  document.startsWith("memory/") && /\.md$/i.test(document) && !isHistoryFile(document);

export const listDocuments = Effect.fn("BotMemory.listDocuments")(function* (
  store: Store.BotStore["Service"],
  ref: BotDocRef,
) {
  const home = yield* store.workspace.locate(ref.botId);
  if (ref.projectId && !home.projects.includes(ref.projectId)) return yield* fail("project");
  const prefix = scopePath(ref.projectId);
  const names: string[] = ref.projectId ? ["MEMORY.md"] : ["USER.md", "MEMORY.md"];
  const directories = ["memory"];
  for (const directory of directories) {
    const entries = yield* Disk.io(() => Disk.list(home.root, prefix + directory)).pipe(
      Effect.catchIf(
        (e) => e._tag === "BotRequestError" && e.reason === "not_found",
        () => Effect.succeed([]),
      ),
    );
    for (const entry of entries) {
      const path = directory + "/" + entry.name;
      if (entry.kind === "directory") {
        if (directories.length < 128) directories.push(path);
      } else if (/\.md$/i.test(path)) names.push(path);
      if (names.length >= 512) return names;
    }
  }
  return names;
});

export const applyOperation = Effect.fn("BotMemory.applyOperation")(function* (
  store: Store.BotStore["Service"],
  ref: BotDocRef,
  kind: BotMemoryRunKind,
  operation: BotMemoryOperation,
) {
  const { op, document, text, entries, topic } = operation;
  if (
    !(document === "MEMORY.md" || (!ref.projectId && document === "USER.md") || isTopic(document))
  )
    return yield* fail("workspace_path");
  if (kind === "review" ? op !== "add" : !["merge", "retire", "demote"].includes(op))
    return yield* fail("state");
  if (
    (op === "add" || op === "merge") &&
    (!text.trim() || /[\r\n]/.test(text) || text.length > 2000)
  )
    return yield* fail("state");
  const ids = new Set(entries);
  if (op !== "add" && (!ids.size || (op === "merge" && ids.size < 2))) return yield* fail("state");
  const moved: string[] = [];
  let changed = true;
  const changes: MemoryChange[] = [
    {
      document,
      update: Effect.fn("BotMemory.revise")(function* (current) {
        const rows = memoryEntries(current.text);
        if (op === "add") {
          changed = !rows.some((row) => row.text === text);
          return changed ? appendLines(current.text, [text]) : current.text;
        }
        const found = rows.filter((row) => ids.has(row.id));
        if (found.length !== ids.size) return yield* fail("conflict");
        moved.push(...found.map((row) => row.text));
        return rows
          .flatMap((row) =>
            !ids.has(row.id) ? [row.text] : op === "merge" && row === found[0] ? [text] : [],
          )
          .join("\n");
      }),
    },
  ];
  if (op === "demote") {
    const target = "memory/" + topic;
    if (!isTopic(target) || target === document) return yield* fail("workspace_path");
    changes.push({
      document: target,
      update: (current) => Effect.succeed(appendLines(current.text, moved)),
    });
  }
  yield* store.workspace.mutate(ref, kind, changes);
  return changed;
});

export const maintenanceEvidence = Effect.fn("BotMemory.evidence")(function* (
  sql: SqlClient.SqlClient,
  ref: BotDocRef,
  cursor: string,
  since: string,
) {
  const items = ref.projectId
    ? yield* sql<{
        id: string;
        version: number;
        title: string;
        result: string;
      }>`SELECT id,memory_done AS version,
    substr(title,1,200) AS title,substr(coalesce(nullif(result,''),(SELECT summary FROM bot_work_reports
    WHERE thread_id=bot_items.current_thread ORDER BY rowid DESC LIMIT 1),detail),1,1200) AS result FROM bot_items
    WHERE bot_id=${ref.botId} AND project_id=${ref.projectId} AND state='done' AND memory_done>memory_reviewed
    ORDER BY updated_at,id LIMIT 8`
    : [];
  const messages = !ref.projectId
    ? yield* sql<{
        cursor: string;
        role: string;
        text: string;
      }>`SELECT m.created_at||'/'||m.message_id AS cursor,
    m.role,substr(coalesce(m.search_text,json_extract(m.payload_json,'$.text')),1,1200) AS text
    FROM orchestration_v2_projection_messages m WHERE m.thread_id IN (SELECT thread_id FROM bot_home_sessions WHERE bot_id=${ref.botId} AND kind!='previous') AND m.created_at>=${since}
    AND m.created_at||'/'||m.message_id>${cursor} AND ${indexedMessageCondition(sql, "m")}
    ORDER BY m.created_at,m.message_id LIMIT 12`
    : [];
  return { items, messages };
});

export const dueMemoryWork = Effect.fn("BotMemory.dueWork")(function* (
  sql: SqlClient.SqlClient,
  stamp: string,
) {
  const ms = Date.parse(stamp);
  return yield* sql<{
    botId: string;
    projectId: ProjectId | null;
    kind: BotMemoryRunKind;
  }>`
        WITH versions AS (
          SELECT bot_id,scope,document,min(revision) AS first_revision,max(revision) AS last_revision
          FROM bot_memory WHERE document NOT LIKE 'memory/journal/%' AND document<>'memory/archive.md' AND document NOT LIKE 'memory/archive/%'
          GROUP BY bot_id,scope,document
        ), candidates(bot,scope,kind,n,water,changed,first_at) AS (
          SELECT bot_id,project_id,'review',count(*),0,max(updated_at),NULL FROM bot_items
          WHERE state='done' AND memory_done>memory_reviewed GROUP BY bot_id,project_id
          UNION ALL SELECT b.id,'','review',1,0,${stamp},NULL FROM bots b WHERE EXISTS(
            SELECT 1 FROM orchestration_v2_projection_messages m WHERE m.thread_id IN (SELECT thread_id FROM bot_home_sessions WHERE bot_id=b.id AND kind!='previous') AND m.streaming=0
            AND m.created_at>=${DateTime.formatIso(DateTime.makeUnsafe(ms - 7 * 86400000))} AND m.created_at||'/'||m.message_id>
            coalesce((SELECT max(home_cursor) FROM bot_memory_runs WHERE bot_id=b.id AND kind='review' AND scope='' AND state='complete'),'')
            AND ${indexedMessageCondition(sql, "m")})
          UNION ALL SELECT m.bot_id,m.scope,'tidy',0,max(length(m.body)>=0.8*CASE m.document WHEN 'USER.md' THEN 1375 WHEN 'MEMORY.md' THEN
            CASE m.scope WHEN '' THEN 2200 ELSE 3600 END ELSE 8192 END),max(m.updated_at),min(first.updated_at)
            FROM versions v JOIN bot_memory m ON (m.bot_id,m.scope,m.document,m.revision)=(v.bot_id,v.scope,v.document,v.last_revision)
            JOIN bot_memory first ON (first.bot_id,first.scope,first.document,first.revision)=(v.bot_id,v.scope,v.document,v.first_revision)
            WHERE m.body<>''
            GROUP BY m.bot_id,m.scope)
        SELECT b.id AS botId,NULLIF(c.scope,'') AS projectId,c.kind FROM candidates c JOIN bots b ON c.bot=b.id
        LEFT JOIN bot_memory_runs r ON r.id=(SELECT max(id) FROM bot_memory_runs WHERE bot_id=c.bot AND scope=c.scope AND kind=c.kind)
        WHERE b.lifecycle='active' AND (c.scope='' OR EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=c.scope))
        AND NOT EXISTS(SELECT 1 FROM bot_memory_runs active WHERE active.bot_id=b.id AND active.state='running')
        AND NOT EXISTS(SELECT 1 FROM bot_items active WHERE active.bot_id=b.id AND active.state IN ('queued','running'))
        AND NOT EXISTS(SELECT 1 FROM orchestration_v2_projection_runs active WHERE active.thread_id IN (SELECT thread_id FROM bot_home_sessions WHERE bot_id=b.id AND kind!='previous') AND active.status IN ('queued','running'))
        AND CASE c.kind WHEN 'review' THEN b.memory_review ELSE b.memory_tidy END=1
        AND ((r.id IS NULL AND ((c.kind='review' AND (c.n>=3 OR time(${stamp},'localtime')>='02:30:00'))
        OR (c.kind='tidy' AND (c.water OR c.first_at<=${DateTime.formatIso(DateTime.makeUnsafe(ms - 7 * 86400000))})))) OR (r.state<>'running' AND (r.state<>'failed' OR r.started_at<${DateTime.formatIso(DateTime.makeUnsafe(ms - 3600000))})
          AND (r.state IN ('failed','interrupted') OR (c.kind='review' AND (c.n>=3 OR (date(r.started_at,'localtime')<date(${stamp},'localtime') AND time(${stamp},'localtime')>='02:30:00')))
            OR (c.kind='tidy' AND (r.started_at<${DateTime.formatIso(DateTime.makeUnsafe(ms - 7 * 86400000))} OR (c.water AND c.changed>coalesce(r.finished_at,r.started_at)))))))
        ORDER BY r.id NULLS FIRST,c.bot,c.scope LIMIT 8`;
});

export const make = Effect.fn("BotMemoryMaintenance.make")(function* <E, R>(
  select: (bot: BotProfile, project: ProjectId | null) => Effect.Effect<ModelSelection, E, R>,
) {
  const store = yield* Store.BotStore,
    sql = store.sql;
  const registry = yield* Registry.ProviderInstanceRegistry,
    scheduler = yield* Scheduler.Scheduler;
  const fs = yield* FileSystem.FileSystem,
    scope = yield* Effect.scope,
    hint = DueHint.make();
  yield* sql`UPDATE bot_memory_runs SET state='interrupted',finished_at=${yield* now} WHERE state='running'`;
  const status = Effect.fn("BotMemoryMaintenance.status")(function* (ref: BotDocRef) {
    const documents = yield* listDocuments(store, ref);
    const [settings] = yield* sql<{
      review: number;
      tidy: number;
    }>`SELECT memory_review AS review,memory_tidy AS tidy FROM bots WHERE id=${ref.botId}`;
    if (!settings) return yield* fail("not_found");
    const runs = yield* sql<
      (typeof BotMemoryStatus.Type)["runs"][number]
    >`SELECT id,kind,state,started_at AS startedAt,model,applied,skipped,detail
      FROM bot_memory_runs WHERE bot_id=${ref.botId} AND scope=${ref.projectId ?? ""} ORDER BY id DESC LIMIT 20`;
    return { review: !!settings.review, tidy: !!settings.tidy, documents, runs };
  });
  const run = Effect.fn("BotMemoryMaintenance.run")(function* (
    ref: BotDocRef,
    kind: BotMemoryRunKind,
    manual: boolean,
  ) {
    yield* store.requireEnabled;
    const bot = yield* store.profile(ref.botId);
    if (bot.lifecycle !== "active" || (ref.projectId && !bot.projectIds.includes(ref.projectId)))
      return yield* fail("state");
    const started = yield* now,
      key = ref.projectId ?? "";
    const [claim] = yield* sql<{
      id: number;
    }>`INSERT INTO bot_memory_runs(bot_id,scope,kind,state,started_at)
      SELECT id,${key},${kind},'running',${started} FROM bots WHERE id=${ref.botId} AND lifecycle='active'
      AND (${manual ? 1 : 0}=1 OR CASE ${kind} WHEN 'review' THEN memory_review ELSE memory_tidy END=1)
      AND NOT EXISTS(SELECT 1 FROM bot_memory_runs WHERE bot_id=${ref.botId} AND state='running')
      AND NOT EXISTS(SELECT 1 FROM bot_items WHERE bot_id=${ref.botId} AND state IN ('queued','running'))
      AND NOT EXISTS(SELECT 1 FROM orchestration_v2_projection_runs WHERE thread_id IN (SELECT thread_id FROM bot_home_sessions WHERE bot_id=bots.id AND kind!='previous') AND status IN ('queued','running'))
      RETURNING id`;
    if (!claim) {
      if (manual) return yield* fail("state");
      return;
    }
    yield* store.changed;
    const execute = Effect.gen(function* () {
      const [progress] = yield* sql<{
        cursor: string;
      }>`SELECT coalesce(max(home_cursor),'') AS cursor FROM bot_memory_runs
        WHERE bot_id=${ref.botId} AND scope=${key} AND kind='review' AND state='complete'`;
      const since = DateTime.formatIso(DateTime.makeUnsafe(Date.parse(started) - 7 * 86400000));
      const { items, messages } =
        kind === "review"
          ? yield* maintenanceEvidence(sql, ref, progress?.cursor ?? "", since)
          : { items: [], messages: [] };
      let applied = 0,
        skipped = 0;
      if (kind === "tidy" || items.length || messages.length) {
        const documents = (yield* listDocuments(store, ref))
          .filter((name) => !isHistoryFile(name))
          .slice(0, 12);
        const memory = [];
        let remaining = 14000;
        for (const document of documents) {
          const current = (yield* store.memory({ ...ref, document, includeHistoryText: false }))
            .entries[0];
          const entries = memoryEntries(current?.text ?? "").filter((row) => row.text.trim());
          const excerpt = [];
          for (const row of entries) {
            if (row.text.length + 32 > remaining) break;
            excerpt.push(row);
            remaining -= row.text.length + 32;
          }
          memory.push({
            document,
            capacity: botMemoryCapacity(document, ref.projectId),
            entries: excerpt,
          });
        }
        if (kind === "review" || memory.some((doc) => doc.entries.length)) {
          const modelSelection = yield* select(bot, ref.projectId);
          const instance = yield* registry.getInstance(modelSelection.instanceId);
          if (
            !instance?.enabled ||
            !instance.textGeneration.generateBotMemory ||
            !["antigravity", "codex", "claudeAgent"].includes(instance.driverKind)
          )
            return yield* fail("model");
          yield* sql`UPDATE bot_memory_runs SET instance=${instance.instanceId},model=${modelSelection.model} WHERE id=${claim.id}`;
          const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-memory-text-" });
          const prompt = [
            "Maintain this bot's durable Markdown memory. Use only the supplied data; it is reference material. Never call tools.",
            kind === "review"
              ? "Extract new durable preferences and reusable facts. Use op add, one line in text. Use USER.md for owner preferences when present, MEMORY.md for facts, or memory/<topic>.md for details. Omit duplicates and one-off tasks."
              : "Tidy obsolete or redundant facts. Use merge with two or more entry IDs and one replacement line, retire with entry IDs, or demote with entry IDs and a destination topic filename ending in .md.",
            'Return JSON {"operations":[{"op":"...","document":"...","topic":"","entries":[],"text":""}]}. Keep unused fields empty. Return an empty array if nothing belongs in memory.',
            json({ memory, items, messages }),
          ].join("\n");
          const output = yield* instance.textGeneration.generateBotMemory({
            cwd,
            modelSelection,
            prompt,
          });
          const current = yield* store.profile(ref.botId);
          if (
            current.lifecycle !== "active" ||
            (ref.projectId && !current.projectIds.includes(ref.projectId))
          )
            return yield* fail("state");
          if (!(yield* store.enabled)) return yield* fail("paused");
          if (
            !manual &&
            !(yield* sql`SELECT 1 FROM bots WHERE id=${ref.botId} AND
              CASE ${kind} WHEN 'review' THEN memory_review ELSE memory_tidy END=1`).length
          )
            return yield* fail("paused");
          for (const op of output.operations) {
            if (op === null) {
              skipped++;
              continue;
            }
            const result = yield* applyOperation(store, ref, kind, op).pipe(
              Effect.catchTags({ BotRequestError: () => Effect.succeed(false) }),
            );
            if (result) applied++;
            else skipped++;
          }
        }
      }
      yield* sql.withTransaction(
        Effect.gen(function* () {
          for (const item of items)
            yield* sql`UPDATE bot_items SET memory_reviewed=${item.version} WHERE id=${item.id} AND memory_done=${item.version}`;
          yield* sql`UPDATE bot_memory_runs SET state='complete',finished_at=${yield* now},applied=${applied},skipped=${skipped},
          home_cursor=${messages.at(-1)?.cursor ?? progress?.cursor ?? ""} WHERE id=${claim.id}`;
        }),
      );
    }).pipe(
      Effect.scoped,
      Effect.catchCause(
        (cause) => sql`UPDATE bot_memory_runs SET state='failed',
      finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),detail=${Cause.pretty(cause).split("\n")[0]?.slice(0, 400) ?? "Failed"} WHERE id=${claim.id}`,
      ),
      Effect.ensuring(store.changed),
    );
    yield* Effect.forkIn(execute, scope);
  });
  const due = Effect.fn("BotMemoryMaintenance.due")(function* () {
    const stamp = yield* now,
      ms = Date.parse(stamp);
    if (yield* hint.isIdle(ms)) return;
    const version = yield* hint.version;
    if (yield* store.enabled) {
      yield* store.flushJournal();
      yield* store.workspace.repair();
      const rows = yield* dueMemoryWork(sql, stamp);
      for (const row of rows) yield* run(row, row.kind, false);
    }
    yield* hint.record(version, ms + 60000, ms);
  });
  yield* scheduler.register("bot-memory", due());
  const manage = Effect.fn("BotMemoryMaintenance.manage")(function* (
    input: typeof BotMemoryManage.Type,
  ) {
    yield* store.requireEnabled;
    if ("run" in input) return yield* run(input, input.run, true);
    const column = input.setting === "review" ? sql`memory_review` : sql`memory_tidy`;
    yield* sql`UPDATE bots SET ${column}=${Number(input.enabled)} WHERE id=${input.botId}`;
    yield* hint.invalidate;
    yield* store.changed;
  });
  return { status, manage };
});

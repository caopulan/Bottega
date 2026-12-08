import {
  ChatAttachment,
  BotRequestError,
  BotAppearance,
  archivedBotFact,
  type BotDirectoryInput,
  type BotChat,
  type BotChatsInput,
  type BotAnswerInput,
  type BotDocRef,
  type BotMemorySave,
  type BotProfile,
  type BotSaveInput,
  type BotSubmitInput,
  type BotSummary,
  type BotWorkAction,
  type BotWorkDetail,
  type BotWorkListInput,
  type BotWorkRef,
  type BotWorkState,
  type BotWorkSummary,
  ModelSelection,
  ProjectId,
  ThreadId,
  RuntimeMode,
  isRuntimeModeAbove,
} from "@renaissancemind/contracts";
import { randomUuidV4 } from "@renaissancemind/provider-core/server/randomUuid";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as SqlClient from "effect/sql/SqlClient";

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const reject = (reason: BotRequestError["reason"]) => new BotRequestError({ reason });
export const attachmentsJson = Schema.fromJsonString(Schema.Array(ChatAttachment));
const decodeFiles = Schema.decodeEffect(attachmentsJson);
const encodeFiles = Schema.encodeEffect(attachmentsJson);
const projectJson = Schema.fromJsonString(Schema.Array(ProjectId));
const skillJson = Schema.fromJsonString(Schema.Array(Schema.String));
const encodeSkills = Schema.encodeEffect(skillJson);
const decodeSkills = Schema.decodeEffect(skillJson);
const modelJson = Schema.fromJsonString(ModelSelection);
export const botContextJson = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    identity: Schema.optionalKey(Schema.String),
    topics: Schema.optional(Schema.Array(Schema.String)),
    skills: Schema.optional(Schema.Array(Schema.String)),
    purpose: Schema.String,
    modelSelection: Schema.NullOr(ModelSelection),
    runtimeMode: RuntimeMode,
    revision: Schema.Int,
    notes: Schema.Array(
      Schema.Struct({ scope: Schema.String, body: Schema.String, revision: Schema.Int }),
    ),
  }),
);
const decodeProjects = Schema.decodeUnknownSync(projectJson);
const decodeModel = Schema.decodeUnknownSync(Schema.fromJsonString(ModelSelection));
const appearanceJson = Schema.fromJsonString(BotAppearance);
const decodeAppearance = Schema.decodeUnknownSync(appearanceJson);
const botColumns = `b.appearance_json AS appearanceJson,b.id, b.name, b.lifecycle, b.pinned, b.revision, max(b.updated_at,coalesce(b.last_used_at,b.updated_at)) AS updatedAt,
    (SELECT count(*) FROM bot_items AS i WHERE i.bot_id=b.id AND i.state='needs_you') AS needsYou,
    (SELECT count(*) FROM bot_app_requests AS r WHERE r.bot_id=b.id AND r.state='pending') AS connectorNeedsYou`;
const itemColumns = `i.id, i.bot_id AS botId, i.project_id AS projectId, i.title, i.state,
    i.revision, i.updated_at AS updatedAt, CASE WHEN a.phase IN ('running','stopping','finished') THEN a.thread_id END AS threadId`;
const itemJoin = `bot_items AS i JOIN bot_attempts AS a ON a.thread_id=i.current_thread`;
type SummaryRow = Omit<BotSummary, "pinned" | "appearance"> & {
  pinned: number;
  appearanceJson: string | null;
};
type ProfileRow = SummaryRow & {
  purpose: string;
  project_ids: string;
  model_json: string | null;
  runtime_mode: BotProfile["runtimeMode"];
  home_thread_id: ThreadId | null;
  skill_names: string;
  max_active: number;
};

import * as Settings from "../serverSettings.ts";
import * as Journal from "./BotJournal.ts";
import { documentPath, appendLines, isHistoryFile } from "./botMemoryDocuments.ts";
import * as Disk from "./botWorkspaceDisk.ts";
import * as Workspace from "./BotWorkspace.ts";

const make = Effect.gen(function* () {
  const settings = yield* Settings.ServerSettingsService;
  const enabled = settings.getSettings.pipe(Effect.map((s) => s.botsEnabled));
  const requireEnabled = enabled.pipe(
    Effect.flatMap((on) => (on ? Effect.void : Effect.fail(reject("paused")))),
  );
  const sql = yield* SqlClient.SqlClient;
  const workspace = yield* Workspace.make;
  const flushJournal = yield* Journal.make(workspace);
  const revisions = yield* SubscriptionRef.make(0);
  const wake = yield* Queue.dropping<void>(1);
  const changed = SubscriptionRef.update(revisions, (n) => n + 1).pipe(
    Effect.andThen(Queue.offer(wake, undefined)),
    Effect.asVoid,
  );
  const watch = <A, E>(read: Effect.Effect<A, E>) =>
    SubscriptionRef.changes(revisions).pipe(
      Stream.mapEffect(() => read),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    );

  const readProfile = Effect.fn("BotStore.readProfile")(function* (botId: string) {
    const [row] =
      yield* sql<ProfileRow>`SELECT ${sql.literal(botColumns)}, b.purpose,b.project_ids,b.model_json,b.runtime_mode,b.home_thread_id,b.skill_names,b.max_active FROM bots AS b WHERE b.id=${botId}`;
    if (!row) return yield* reject("not_found");
    const value: BotProfile = {
      id: row.id,
      ...(row.appearanceJson ? { appearance: decodeAppearance(row.appearanceJson) } : {}),
      name: row.name,
      lifecycle: row.lifecycle,
      pinned: Boolean(row.pinned),
      revision: row.revision,
      updatedAt: row.updatedAt,
      needsYou: row.needsYou,
      connectorNeedsYou: row.connectorNeedsYou ?? 0,
      purpose: row.purpose,
      projectIds: decodeProjects(row.project_ids),
      modelSelection: row.model_json === null ? null : decodeModel(row.model_json),
      runtimeMode: row.runtime_mode,
      homeThreadId: row.home_thread_id,
      skills: yield* decodeSkills(row.skill_names),
      maxActive: row.max_active,
    };
    return value;
  });
  const profile = Effect.fn("BotStore.profile")(function* (botId: string) {
    const home = yield* workspace.locate(botId);
    if (yield* workspace.sync(botId, home, null)) yield* changed;
    return yield* readProfile(botId);
  });
  const attention = Effect.fn("BotStore.attention")(function* (threadId: ThreadId) {
    if (!(yield* enabled)) return null;
    const [row] = yield* sql<{
      botId: string;
      botName: string;
      itemId: string;
      projectId: ProjectId;
      title: string;
      state: BotWorkState;
      updatedAt: string;
    }>`SELECT b.id AS botId,b.name AS botName,i.id AS itemId,i.project_id AS projectId,i.title,i.state,i.updated_at AS updatedAt FROM bot_items i JOIN bots b ON b.id=i.bot_id WHERE i.current_thread=${threadId} AND b.lifecycle='active'`;
    return row ?? null;
  });
  const waitingThreads = Effect.gen(function* () {
    if (!(yield* enabled)) return [];
    return yield* sql<{
      threadId: ThreadId;
      version: number;
    }>`SELECT current_thread AS threadId,i.revision AS version FROM bot_items i JOIN bots b ON b.id=i.bot_id WHERE i.state='needs_you' AND b.lifecycle='active' ORDER BY current_thread`;
  });
  const homeOwner = Effect.fn("BotStore.homeOwner")(function* (
    threadId: ThreadId,
    activeOnly = false,
  ) {
    return (
      (yield* sql<{
        id: string;
      }>`SELECT h.bot_id AS id FROM bot_home_sessions h JOIN bots b ON b.id=h.bot_id
        WHERE h.thread_id=${threadId} AND ${activeOnly ? sql`h.kind!='previous' AND b.lifecycle='active'` : sql`1`}`)[0]
        ?.id ?? null
    );
  });
  const turnOwner = Effect.fn("BotStore.turnOwner")(function* (threadId: ThreadId) {
    const [owner] = yield* sql<{
      botId: string;
      projectId: ProjectId | null;
      itemId: string | null;
    }>`SELECT bot_id AS botId,NULL AS projectId,NULL AS itemId FROM bot_home_sessions WHERE thread_id=${threadId}
      UNION SELECT i.bot_id,i.project_id,i.id FROM bot_items i JOIN bot_attempts a ON a.item_id=i.id WHERE a.thread_id=${threadId}`;
    return owner ?? null;
  });
  const sessions = Effect.fn("BotStore.sessions")(function* (input: typeof BotChatsInput.Type) {
    yield* requireEnabled;
    const limit = input.limit ?? 15;
    const rows = yield* sql<Omit<BotChat, "archived"> & { archived: number }>`
      WITH owned(thread_id,kind,itemId,state) AS (
        SELECT thread_id,kind,NULL,NULL FROM bot_home_sessions WHERE bot_id=${input.botId}
        UNION ALL SELECT a.thread_id,'work',i.id,CASE WHEN a.thread_id=i.current_thread THEN i.state END FROM bot_items i JOIN bot_attempts a ON a.item_id=i.id
          JOIN bots b ON b.id=i.bot_id WHERE i.bot_id=${input.botId} AND EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=i.project_id)
      ) SELECT t.thread_id AS threadId,o.kind,substr(t.title,1,200) AS title,t.updated_at AS updatedAt,o.itemId,o.state,
        (t.archived_at IS NOT NULL) AS archived FROM owned o JOIN orchestration_v2_projection_threads t ON t.thread_id=o.thread_id
        WHERE t.deleted_at IS NULL AND ${input.threadId ? sql`t.thread_id=${input.threadId}` : sql`1`}
        ORDER BY (o.kind='home') DESC,archived,t.updated_at DESC,t.thread_id LIMIT ${limit + 1} OFFSET ${input.offset ?? 0}`;
    return {
      chats: rows.slice(0, limit).map((row) => ({ ...row, archived: !!row.archived })),
      hasMore: rows.length > limit,
    };
  });
  const directory = Effect.fn("BotStore.directory")(function* (
    input: typeof BotDirectoryInput.Type,
    onlyBotId?: string,
  ) {
    const filter = sql`(b.lifecycle='archived')=${Number(input.archived === true)} AND (${onlyBotId ?? null} IS NULL OR b.id=${onlyBotId ?? null}) AND instr(lower(b.name),lower(${input.query?.trim() ?? ""}))>0 AND (${input.projectId ?? null} IS NULL OR EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=${input.projectId ?? null}))`;
    const rows =
      yield* sql<SummaryRow>`SELECT ${sql.literal(botColumns)} FROM bots AS b WHERE ${filter}
      ORDER BY b.pinned DESC,updatedAt DESC,b.id LIMIT ${input.limit ?? 50} OFFSET ${input.offset ?? 0}`;
    const [count] = yield* sql<{ n: number }>`SELECT count(*) AS n FROM bots AS b WHERE ${filter}`;
    return {
      bots: rows.map(({ appearanceJson: stored, ...row }) => ({
        ...row,
        pinned: Boolean(row.pinned),
        ...(stored ? { appearance: decodeAppearance(stored) } : {}),
      })),
      total: count?.n ?? 0,
    };
  });
  const save = Effect.fn("BotStore.save")(function* (input: BotSaveInput) {
    yield* requireEnabled;
    if (input.expectedRevision > 0) yield* profile(input.botId);
    const at = yield* now;
    const skills =
      input.skills === undefined ? null : yield* encodeSkills([...new Set(input.skills)]);
    const appearance = input.appearance
      ? yield* Schema.encodeEffect(appearanceJson)(input.appearance)
      : null;
    const projectIds = yield* Schema.encodeEffect(projectJson)([...new Set(input.projectIds)]);
    const model =
      input.modelSelection === null
        ? null
        : yield* Schema.encodeEffect(modelJson)(input.modelSelection);
    const rows =
      input.expectedRevision === 0
        ? yield* sql`INSERT INTO bots(id,name,purpose,project_ids,model_json,runtime_mode,lifecycle,pinned,revision,updated_at,skill_names,max_active,appearance_json)
        VALUES(${input.botId},${input.name},${input.purpose},${projectIds},${model},${input.runtimeMode},${input.lifecycle},${Number(input.pinned)},1,${at},${skills ?? "[]"},${input.maxActive ?? 1},${appearance})
        ON CONFLICT(id) DO NOTHING RETURNING id`
        : yield* sql`UPDATE bots SET name=${input.name},purpose=${input.purpose},project_ids=${projectIds},model_json=${model},runtime_mode=${input.runtimeMode},
        appearance_json=COALESCE(${appearance},appearance_json),skill_names=COALESCE(${skills},skill_names),max_active=COALESCE(${input.maxActive ?? null},max_active),lifecycle=${input.lifecycle},pinned=${Number(input.pinned)},revision=revision+1,updated_at=${at}
        WHERE id=${input.botId} AND revision=${input.expectedRevision} AND NOT EXISTS (SELECT 1 FROM bot_removals WHERE bot_id=${input.botId}) RETURNING id`;
    if (!rows.length) return yield* reject("conflict");
    yield* workspace.ensure(input.botId);
    yield* changed;
    const saved = yield* readProfile(input.botId);
    if (saved.purpose !== input.purpose) return yield* reject("conflict");
    return saved;
  });
  const memory = workspace.history;
  const saveMemory = Effect.fn("BotStore.saveMemory")(function* (
    input: typeof BotMemorySave.Type,
    author: string,
  ) {
    const document = input.document ?? "MEMORY.md";
    if ("restoreLine" in input) {
      if (document !== "memory/archive.md" && !document.startsWith("memory/archive/"))
        return yield* reject("workspace_path");
      const [old] = yield* sql<{
        body: string;
      }>`SELECT body FROM bot_memory WHERE bot_id=${input.botId} AND scope=${input.projectId ?? ""}
        AND document=${document} AND revision=${input.expectedRevision}`;
      const fact = archivedBotFact(old?.body.split(/\r?\n/)[input.restoreLine] ?? "");
      if (!fact || isHistoryFile(fact.document)) return yield* reject("not_found");
      const restored = yield* workspace.mutate(input, author, [
        {
          document: fact.document,
          update: (current) =>
            Effect.succeed(
              current.text.split(/\r?\n/).includes(fact.text)
                ? current.text
                : appendLines(current.text, [fact.text]),
            ),
        },
      ]);
      yield* changed;
      return restored;
    }
    const result = yield* workspace.mutate(input, author, [
      {
        document,
        update: Effect.fn("BotMemory.update")(function* (current) {
          if (current.revision !== input.expectedRevision) return yield* reject("conflict");
          if ("text" in input) return input.text;
          const [old] = yield* sql<{
            body: string;
          }>`SELECT body FROM bot_memory WHERE bot_id=${input.botId}
        AND scope=${input.projectId ?? ""} AND document=${document} AND revision=${input.restoreRevision}`;
          if (!old) return yield* reject("not_found");
          return old.body;
        }),
      },
    ]);
    yield* changed;
    return result;
  });
  const list = Effect.fn("BotStore.list")(function* (input: typeof BotWorkListInput.Type) {
    const limit = input.limit ?? 50;
    const state = input.state === undefined ? sql`1` : sql`i.state=${input.state}`;
    const cursor =
      input.cursor === undefined
        ? sql`1`
        : sql`(i.created_at,i.id)<(${input.cursor.createdAt},${input.cursor.id})`;
    const rows = yield* sql<
      BotWorkSummary & { createdAt: string }
    >`SELECT ${sql.literal(itemColumns)},substr(i.detail,1,96) AS detail,i.created_at AS createdAt FROM ${sql.literal(itemJoin)} WHERE i.bot_id=${input.botId} AND ${state} AND ${cursor}
      ORDER BY i.created_at DESC,i.id DESC LIMIT ${limit + 1} OFFSET ${input.cursor ? 0 : (input.offset ?? 0)}`;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const items = page.map(({ createdAt: _createdAt, ...item }) => item);
    const [count] = yield* sql<{
      n: number;
    }>`SELECT count(*) AS n FROM bot_items i WHERE i.bot_id=${input.botId} AND ${state}`;
    return {
      items,
      total: count?.n ?? 0,
      ...(last && rows.length > limit
        ? { nextCursor: { createdAt: last.createdAt, id: last.id } }
        : {}),
    };
  });
  const source = Effect.fn("BotStore.source")(function* (threadId: ThreadId) {
    const items =
      yield* sql<BotWorkSummary>`SELECT ${sql.literal(itemColumns)},substr(i.detail,1,96) AS detail,substr(i.result,1,240) AS preview FROM ${sql.literal(itemJoin)} WHERE i.id IN (SELECT id FROM bot_items WHERE source_thread_id=${threadId} UNION SELECT item_id FROM bot_followups WHERE source_thread_id=${threadId}) ORDER BY i.updated_at DESC LIMIT 10`;
    return { items, total: items.length };
  });
  const detail = Effect.fn("BotStore.detail")(function* (ref: typeof BotWorkRef.Type) {
    const [row] = yield* sql<
      Omit<BotWorkDetail, "attempts" | "pending">
    >`SELECT ${sql.literal(itemColumns)},i.detail,i.instruction,i.completion,i.result,i.source_thread_id AS sourceThreadId
      FROM ${sql.literal(itemJoin)} WHERE i.bot_id=${ref.botId} AND i.id=${ref.itemId}`;
    if (!row) return yield* reject("not_found");
    const attempts = yield* sql<{
      threadId: ThreadId;
      createdAt: string;
    }>`SELECT thread_id AS threadId,created_at AS createdAt FROM bot_attempts
      WHERE item_id=${ref.itemId} AND phase IN ('running','finished','stopping') ORDER BY created_at DESC LIMIT 50`;
    const pending = yield* sql<{
      id: string;
      text: string;
      createdAt: string;
    }>`SELECT id,body AS text,created_at AS createdAt FROM bot_followups WHERE item_id=${ref.itemId} AND phase='held' ORDER BY created_at,id LIMIT 30`;
    const publish =
      (yield* sql`SELECT 1 FROM bot_github_reviews WHERE item_id=${ref.itemId} AND requires_publish=1 AND publish_state!='posted'`)
        .length > 0;
    const sourceOwner = row.sourceThreadId ? yield* turnOwner(row.sourceThreadId) : null;
    const [sourceBot] = sourceOwner
      ? yield* sql<{ name: string }>`SELECT name FROM bots WHERE id=${sourceOwner.botId}`
      : [];
    return {
      ...row,
      attempts,
      pending,
      sourceBotId: sourceOwner?.botId ?? null,
      sourceBotName: sourceBot?.name ?? null,
      requiresPublication: publish,
    };
  });
  const sourceDetail = Effect.fn("BotStore.sourceDetail")(function* (
    threadId: ThreadId,
    itemId: string,
  ) {
    const [row] = yield* sql<{
      bot_id: string;
    }>`SELECT bot_id FROM bot_items WHERE id=${itemId} AND (source_thread_id=${threadId} OR EXISTS(SELECT 1 FROM bot_followups WHERE item_id=${itemId} AND source_thread_id=${threadId}))`;
    if (!row) return yield* reject("not_found");
    return yield* detail({ botId: row.bot_id, itemId });
  });
  const addAttempt = Effect.fn("BotStore.addAttempt")(function* (
    id: string,
    threadId: ThreadId,
    b: BotProfile,
    projectId: ProjectId,
    at: string,
  ) {
    const context = yield* workspace.context(b.id, projectId);
    const current = yield* readProfile(b.id);
    const latest = yield* sql<{
      scope: string;
      body: string;
      revision: number;
    }>`SELECT m.scope,m.body,m.revision FROM bot_memory m WHERE m.bot_id=${b.id}
      AND m.document='MEMORY.md' AND m.scope IN ('',${projectId}) AND m.revision=(SELECT max(x.revision) FROM bot_memory x WHERE x.bot_id=m.bot_id AND x.scope=m.scope AND x.document=m.document)`;
    const identity = yield* workspace.read({ botId: b.id, path: "IDENTITY.md" });
    const snapshot = {
      name: b.name,
      identity: Array.from(identity.text).slice(0, 4096).join(""),
      purpose: current.purpose,
      topics: context.topics,
      skills: b.skills,
      notes: latest,
      modelSelection: b.modelSelection,
      runtimeMode: b.runtimeMode,
      revision: current.revision,
    };
    yield* sql`INSERT INTO bot_attempts(thread_id,item_id,phase,snapshot,created_at) VALUES(${threadId},${id},'queued',${yield* Schema.encodeEffect(botContextJson)(snapshot)},${at})`;
  });
  const validateHandoff = Effect.fn("BotStore.validateHandoff")(function* (input: BotSubmitInput) {
    if (!input.sourceThreadId) return yield* reject("state");
    const owner = yield* turnOwner(input.sourceThreadId);
    if (!owner || owner.botId === input.botId) return yield* reject("state");
    const source = yield* profile(owner.botId);
    if (source.lifecycle !== "active" || !source.projectIds.includes(input.projectId))
      return yield* reject("project");
    if (owner.projectId !== null && owner.projectId !== input.projectId)
      return yield* reject("project");
    const edges = yield* sql<{
      source: string;
      target: string;
    }>`SELECT DISTINCT coalesce(h.bot_id,source.bot_id) AS source,target.bot_id AS target
      FROM bot_items target
      LEFT JOIN bot_home_sessions h ON h.thread_id=target.source_thread_id
      LEFT JOIN bot_attempts attempt ON attempt.thread_id=target.source_thread_id
      LEFT JOIN bot_items source ON source.id=attempt.item_id
      WHERE target.state NOT IN ('done','cancelled','stopping')
      AND coalesce(h.bot_id,source.bot_id) IS NOT NULL
      AND coalesce(h.bot_id,source.bot_id)<>target.bot_id`;
    const reachable = new Set<string>();
    const frontier = [input.botId];
    while (frontier.length) {
      const next = frontier.pop()!;
      if (next === owner.botId) return yield* reject("state");
      if (reachable.has(next)) continue;
      reachable.add(next);
      for (const edge of edges) if (edge.source === next) frontier.push(edge.target);
    }
    let threadId: ThreadId | null = input.sourceThreadId;
    const visited = new Set<string>([input.botId]);
    // The persisted source chain survives retries and server restart.
    for (let depth = 0; threadId; depth++) {
      if (depth >= 4) return yield* reject("state");
      const ancestor: Effect.Success<ReturnType<typeof turnOwner>> = yield* turnOwner(threadId);
      if (!ancestor) break;
      if (visited.has(ancestor.botId)) return yield* reject("state");
      visited.add(ancestor.botId);
      if (!ancestor.itemId) break;
      const [row]: readonly { source: ThreadId | null; current: ThreadId; state: BotWorkState }[] =
        yield* sql<{
          source: ThreadId | null;
          current: ThreadId;
          state: BotWorkState;
        }>`SELECT source_thread_id AS source,current_thread AS current,state FROM bot_items WHERE id=${ancestor.itemId}`;
      if (!row || row.current !== threadId || row.state === "cancelled" || row.state === "stopping")
        return yield* reject("state");
      threadId = row.source;
    }
  });
  const submit = Effect.fn("BotStore.submit")(function* (
    input: BotSubmitInput,
    origin?: { external: boolean; ceiling: RuntimeMode; handoff?: boolean },
  ) {
    const id = yield* sql.withTransaction(
      Effect.gen(function* () {
        const files = yield* Schema.encodeEffect(attachmentsJson)(input.attachments ?? []);
        const [receipt] = yield* sql<{
          id: string;
          project_id: string;
          instruction: string;
          completion: string;
          isolated: number;
          source_thread_id: string | null;
          attachments: string;
        }>`SELECT id,project_id,coalesce(submitted_instruction,instruction) AS instruction,completion,isolated,source_thread_id,coalesce(submitted_files,attachments) AS attachments
        FROM bot_items WHERE bot_id=${input.botId} AND request_id=${input.requestId}`;
        const completion = input.completion ?? "";
        const isolated = Number(input.isolated ?? false);
        if (receipt) {
          if (
            receipt.project_id !== input.projectId ||
            receipt.instruction !== input.instruction ||
            receipt.completion !== completion ||
            receipt.isolated !== isolated ||
            receipt.source_thread_id !== (input.sourceThreadId ?? null) ||
            receipt.attachments !== files
          )
            return yield* reject("conflict");
          return receipt.id;
        }
        yield* requireEnabled;
        const source = input.sourceThreadId ? yield* turnOwner(input.sourceThreadId) : null;
        if (origin?.handoff || (source && source.botId !== input.botId))
          yield* validateHandoff(input);
        const b = yield* profile(input.botId);
        if (b.lifecycle !== "active") return yield* reject("paused");
        if (!b.projectIds.includes(input.projectId)) return yield* reject("project");
        const itemId = yield* randomUuidV4;
        const threadId = ThreadId.make("bot-work:" + itemId);
        const at = yield* now;
        const title = Array.from(input.instruction.split("\n")[0] ?? input.instruction)
          .slice(0, 100)
          .join("");
        yield* sql`INSERT INTO bot_items (id,bot_id,project_id,title,instruction,completion,isolated,state,detail,result,current_thread,revision,created_at,updated_at,request_id,source_thread_id,attachments,submitted_instruction,submitted_files)
        VALUES(${itemId},${b.id},${input.projectId},${title},${input.instruction},${completion},${isolated},${origin?.external ? "needs_you" : "queued"},${origin?.external ? "external_review" : ""},'',${threadId},1,${at},${at},${input.requestId},${input.sourceThreadId ?? null},${files},${input.instruction},${files})`;
        yield* addAttempt(
          itemId,
          threadId,
          origin && isRuntimeModeAbove(b.runtimeMode, origin.ceiling)
            ? { ...b, runtimeMode: origin.ceiling }
            : b,
          input.projectId,
          at,
        );
        if (origin?.external)
          yield* sql`UPDATE bot_attempts SET phase='held' WHERE thread_id=${threadId}`;
        yield* sql`UPDATE bots SET last_used_at=${at} WHERE id=${b.id}`;
        return itemId;
      }),
    );
    yield* changed;
    return yield* detail({ botId: input.botId, itemId: id });
  });
  const foldIntoFirstTurn = Effect.fn("BotStore.foldIntoFirstTurn")(function* (
    itemId: string,
    threadId: ThreadId,
    followupId: string,
  ) {
    const [row] = yield* sql<{
      instruction: string;
      attachments: string;
      body: string;
      files: string;
    }>`SELECT i.instruction,i.attachments,f.body,f.files FROM bot_items i JOIN bot_followups f ON f.item_id=i.id WHERE i.id=${itemId} AND f.id=${followupId}`;
    if (!row) return yield* reject("not_found");
    const attachments = [
      ...(yield* decodeFiles(row.attachments)),
      ...(yield* decodeFiles(row.files)),
    ];
    const unique = [...new Map(attachments.map((f) => [f.id, f])).values()];
    const payload =
      row.instruction === row.body ? row.instruction : row.instruction + "\n\n" + row.body;
    yield* sql`UPDATE bot_items SET instruction=${payload},attachments=${yield* encodeFiles(unique)} WHERE id=${itemId}`;
    yield* sql`UPDATE bot_followups SET phase='sent' WHERE id=${followupId}`;
    yield* sql`UPDATE bot_attempts SET phase='queued' WHERE thread_id=${threadId} AND phase IN ('held','unstarted')`;
  });
  const addFollowup = Effect.fn("BotStore.addFollowup")(function* (
    itemId: string,
    requestId: string,
    body: string,
    files: ReadonlyArray<ChatAttachment>,
    external: boolean,
    source?: ThreadId,
    ceiling?: RuntimeMode,
  ) {
    const [item] = yield* sql<{
      thread_id: ThreadId;
      phase: string;
      state: BotWorkState;
    }>`SELECT i.current_thread AS thread_id, a.phase,i.state FROM bot_items i JOIN bot_attempts a ON a.thread_id=i.current_thread WHERE i.id=${itemId}`;
    if (!item || item.state === "cancelled" || item.state === "stopping")
      return yield* reject("state");
    const encoded = yield* Schema.encodeEffect(attachmentsJson)(files);
    const at = yield* now;
    const id = yield* randomUuidV4;
    const inserted =
      yield* sql`INSERT INTO bot_followups(id,item_id,thread_id,request_id,source_thread_id,body,files,phase,created_at,ceiling)
      VALUES(${id},${itemId},${item.thread_id},${requestId},${source ?? null},${body},${encoded},${external ? "held" : "queued"},${at},${ceiling ?? null}) ON CONFLICT(item_id,request_id) DO NOTHING RETURNING id`;
    if (!inserted.length) {
      const [prior] = yield* sql<{
        body: string;
        files: string;
        source_thread_id: string | null;
      }>`SELECT body,files,source_thread_id FROM bot_followups WHERE item_id=${itemId} AND request_id=${requestId}`;
      if (
        prior?.body !== body ||
        prior.files !== encoded ||
        prior.source_thread_id !== (source ?? null)
      )
        return yield* reject("conflict");
      return;
    }
    if (!external && (item.phase === "held" || item.phase === "unstarted")) {
      yield* foldIntoFirstTurn(itemId, item.thread_id, id);
    }
    yield* sql`UPDATE bot_items SET state=CASE WHEN state='running' THEN state WHEN ${external ? 1 : 0}=1 THEN 'needs_you' ELSE 'queued' END,
      detail=CASE WHEN state='running' THEN detail ELSE ${external ? "external_question" : ""} END, revision=revision+1,updated_at=${at} WHERE id=${itemId}`;
  });
  const answer = Effect.fn("BotStore.answer")(function* (input: typeof BotAnswerInput.Type) {
    yield* requireEnabled;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const record = yield* detail(input);
        const bot = yield* profile(record.botId);
        if (bot.lifecycle !== "active" || !bot.projectIds.includes(record.projectId))
          return yield* reject("project");
        if (!input.followupId) {
          if (!input.text?.trim() || input.dismiss) return yield* reject("state");
          const [previous] = yield* sql<{
            body: string;
          }>`SELECT body FROM bot_followups WHERE item_id=${record.id} AND request_id=${input.requestId}`;
          if (previous) {
            if (previous.body !== input.text) return yield* reject("conflict");
            return;
          }
          if (record.revision !== input.expectedRevision) return yield* reject("conflict");
          yield* addFollowup(record.id, input.requestId, input.text, [], false);
          return;
        }
        const [pending] = yield* sql<{
          id: string;
          thread_id: ThreadId;
          phase: string;
        }>`SELECT f.id,f.thread_id,f.phase FROM bot_followups f JOIN bot_items i ON i.id=f.item_id AND i.current_thread=f.thread_id WHERE f.id=${input.followupId} AND f.item_id=${record.id}`;
        if (!pending || record.revision !== input.expectedRevision || pending.phase !== "held")
          return yield* reject("conflict");
        yield* sql`UPDATE bot_followups SET phase=${input.dismiss ? "dismissed" : "queued"} WHERE id=${pending.id}`;
        if (
          !input.dismiss &&
          (yield* sql`SELECT 1 FROM bot_attempts WHERE thread_id=${pending.thread_id} AND phase IN ('held','unstarted')`)
            .length
        )
          yield* foldIntoFirstTurn(record.id, pending.thread_id, pending.id);
        yield* sql`UPDATE bot_items SET state=CASE WHEN ${input.dismiss ? 1 : 0}=1 OR state='running' THEN state ELSE 'queued' END,revision=revision+1,updated_at=${yield* now} WHERE id=${record.id}`;
      }),
    );
    yield* changed;
    return yield* detail(input);
  });
  const replaceExternalAttempt = Effect.fn("BotStore.replaceExternalAttempt")(function* (
    itemId: string,
    botId: string,
    projectId: ProjectId,
    instruction: string,
  ) {
    const profileNow = yield* profile(botId),
      thread = ThreadId.make("bot-work:" + (yield* randomUuidV4)),
      at = yield* now;
    yield* sql`UPDATE bot_attempts SET phase=CASE WHEN phase='queued' THEN 'unstarted' ELSE 'stopping' END WHERE thread_id=(SELECT current_thread FROM bot_items WHERE id=${itemId}) AND phase IN ('queued','launching','running')`;
    yield* sql`UPDATE bot_followups SET phase='stale' WHERE item_id=${itemId} AND phase IN ('queued','held')`;
    yield* addAttempt(itemId, thread, profileNow, projectId, at);
    yield* sql`UPDATE bot_attempts SET phase='held' WHERE thread_id=${thread}`;
    yield* sql`UPDATE bot_items SET instruction=${instruction},title=${instruction.split("\n")[0]!.slice(0, 100)},current_thread=${thread},
      state='needs_you',detail='external_review',result='',revision=revision+1,updated_at=${at} WHERE id=${itemId} AND bot_id=${botId} AND project_id=${projectId}`;
  });
  const act = Effect.fn("BotStore.act")(function* (input: BotWorkAction) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const item = yield* detail(input);
        if (item.revision !== input.expectedRevision) return yield* reject("conflict");
        const at = yield* now;
        if (
          input.action !== "cancel" &&
          (yield* sql`SELECT 1 FROM bot_attempts WHERE thread_id=(SELECT current_thread FROM bot_items WHERE id=${item.id}) AND phase IN ('launching','running','stopping')`)
            .length
        )
          return yield* reject("state");
        if (input.action === "retry" || input.action === "reopen") {
          yield* requireEnabled;
          if (item.state === "running" || item.state === "queued") return yield* reject("state");
          const b = yield* profile(input.botId);
          if (b.lifecycle !== "active") return yield* reject("paused");
          if (!b.projectIds.includes(item.projectId)) return yield* reject("project");
          const [current] = yield* sql<{
            phase: string;
            current_thread: ThreadId;
          }>`SELECT a.phase,i.current_thread FROM bot_items i JOIN bot_attempts a ON a.thread_id=i.current_thread WHERE i.id=${item.id}`;
          if (current?.phase === "held" || current?.phase === "unstarted") {
            yield* sql`UPDATE bot_attempts SET phase='queued' WHERE thread_id=${current.current_thread}`;
            yield* sql`UPDATE bot_items SET state='queued',detail='',revision=revision+1,updated_at=${at} WHERE id=${item.id}`;
            return;
          }
          if (
            item.state !== "cancelled" &&
            current?.phase === "finished" &&
            (yield* sql`SELECT 1 FROM bot_github_reviews WHERE item_id=${item.id} AND closed=0`)
              .length
          ) {
            yield* addFollowup(
              item.id,
              "retry:" + input.expectedRevision,
              input.reason ?? item.instruction,
              [],
              false,
            );
            return;
          }
          const threadId = ThreadId.make("bot-work:" + (yield* randomUuidV4));
          yield* addAttempt(item.id, threadId, b, item.projectId, at);
          yield* sql`UPDATE bot_items SET current_thread=${threadId},state='queued',result='',detail='',revision=revision+1,updated_at=${at} WHERE id=${item.id}`;
          return;
        }
        if (item.state === "done" || item.state === "cancelled") return yield* reject("state");
        let state: BotWorkState = (
          { cancel: "cancelled", complete: "done", wait: "waiting", ask: "needs_you" } as const
        )[input.action];
        if (
          input.action === "complete" &&
          (yield* sql`SELECT 1 FROM bot_github_reviews WHERE item_id=${item.id} AND requires_publish=1 AND publish_state!='posted'`)
            .length
        )
          return yield* reject("state");
        if (state === "cancelled") {
          yield* sql`UPDATE bot_followups SET phase='dismissed' WHERE item_id=${item.id} AND phase IN ('queued','held')`;
          yield* sql`UPDATE bot_attempts SET phase=CASE WHEN phase='queued' THEN 'unstarted' ELSE 'stopping' END
          WHERE thread_id=(SELECT current_thread FROM bot_items WHERE id=${item.id}) AND phase IN ('queued','launching','running')`;
          if (
            (yield* sql`SELECT 1 FROM bot_attempts WHERE thread_id=(SELECT current_thread FROM bot_items WHERE id=${item.id}) AND phase='stopping'`)
              .length
          )
            state = "stopping";
        } else if (item.state === "queued" || item.state === "running")
          return yield* reject("state");
        yield* sql`UPDATE bot_items SET state=${state},detail=${input.reason ?? ""},revision=revision+1,updated_at=${at} WHERE id=${item.id}`;
      }),
    );
    if (input.action === "complete") yield* flushJournal(input.itemId);
    yield* changed;
    return yield* detail(input);
  });
  const updates = SubscriptionRef.changes(revisions).pipe(Stream.drop(1));
  const workspaceUpdates = (id: string) =>
    watch(
      sql<{
        revision: number;
        home: string | null;
      }>`SELECT revision, home_thread_id AS home FROM bots WHERE id=${id}`,
    ).pipe(Stream.drop(1));
  return {
    enabled,
    requireEnabled,
    workspace,
    workspaceUpdates,
    watchProfile: (id: string) => workspace.observe(id, "", profile(id), "SOUL.md", updates),
    watchMemory: (input: BotDocRef) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const path = yield* Disk.io(async () => documentPath(input));
          yield* memory(input);
          return workspace.observe(
            input.botId,
            Workspace.fileParent(path),
            memory(input),
            path.split("/").at(-1),
            updates,
          );
        }),
      ),
    flushJournal,
    sql,
    attention,
    waitingThreads,
    replaceExternalAttempt,
    addFollowup,
    answer,
    source,
    sourceDetail,
    profile,
    homeOwner,
    turnOwner,
    validateHandoff,
    directory,
    sessions,
    save,
    memory,
    saveMemory,
    list,
    detail,
    submit,
    act,
    changed,
    wake,
    watch,
  };
});
export class BotStore extends Context.Service<BotStore, Effect.Success<typeof make>>()(
  "bottega/bots/BotStore",
) {}
export const layer = Layer.effect(BotStore, make);

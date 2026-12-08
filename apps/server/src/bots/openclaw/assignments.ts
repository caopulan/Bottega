import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import * as Schema from "effect/Schema";
import * as Clock from "effect/Clock";
import {
  openClawSourceMessage,
  OpenClawError,
  OpenClawInputAttachments,
  type OpenClawAssign,
  type OpenClawAssignments,
  type OpenClawChat,
  type OpenClawChatInput,
  type OpenClawChatMessage,
  type OpenClawMessageOrigin,
  type OpenClawDirectoryAgent,
  type OpenClawProjectSession,
  type OpenClawReceipt,
  type OpenClawSource,
} from "@renaissancemind/contracts";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import { makeProjectSessionSidebar } from "./projectSessionSidebar.ts";
import {
  isLoopbackGateway,
  isOpenClawError,
  mapGatewayError,
  type OpenClawGateway,
} from "./gateway.ts";
import { claimOpenClawAttachments } from "./attachmentInputs.ts";
import { openClawSessionKey, type makeOpenClawOperations } from "./operations.ts";

type Operations = ReturnType<typeof makeOpenClawOperations>;
type Assignment = typeof OpenClawAssign.Type;
type AssignmentOrigin = Extract<OpenClawMessageOrigin, { kind: "t3-session" }>["via"];
type Card = (typeof OpenClawAssignments.Type.items)[number];
type Row = {
  id: string;
  binding_id: string;
  agent_id: string;
  session_key: string;
  source_thread_id: Assignment["sourceThreadId"];
  project_id: Assignment["projectId"];
  request_id: string;
  instruction: string;
  message: string;
  input_attachments: string | null;
  session_id: string | null;
  run_id: string | null;
  phase: Card["status"] | "sending";
  result: string;
  created_at: number;
  origin: AssignmentOrigin;
};
export type ActiveGateway = { gateway: OpenClawGateway; operations: Operations };
const assignmentIdentity = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
const assignmentFiles = Schema.fromJsonString(
  Schema.Struct({
    original: OpenClawInputAttachments,
    claimed: OpenClawInputAttachments,
  }),
);
const decodeFiles = Schema.decodeUnknownSync(assignmentFiles);
const titleFor = (row: Pick<Row, "instruction" | "input_attachments">) =>
  row.instruction.trim() ||
  (row.input_attachments ? (decodeFiles(row.input_attachments).original[0]?.name ?? "") : "");
const encodeFiles = Schema.encodeSync(assignmentFiles);
const conversationLock = (bindingId: string, threadId: string, agentId: string) =>
  assignmentIdentity([bindingId, threadId, agentId]);
const terminal = (state: Row["phase"]) =>
  state === "done" || state === "failed" || state === "stopped";
const remote = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({ try: call, catch: mapGatewayError });
const receipt = (row: Row): typeof OpenClawReceipt.Type => ({
  sessionKey: row.session_key,
  sessionId: row.session_id,
  runId: row.run_id,
});

export const makeAssignments = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;
  const threads = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const identity = yield* ServerEnvironment.ServerEnvironmentIdentity;
  const environmentId = yield* identity.getEnvironmentId;
  const locks = yield* KeyedLock.make<string>();
  const sidebar = yield* makeProjectSessionSidebar;
  const attachmentContext =
    yield* Effect.context<Effect.Services<ReturnType<typeof claimOpenClawAttachments>>>();
  const dispatch = Effect.fn("OpenClawAssignments.dispatch")(function* (
    active: ActiveGateway,
    row: Row,
  ) {
    if (active.gateway.binding.id !== row.binding_id)
      return yield* new OpenClawError({ reason: "conflict" });
    if (row.run_id) return receipt(row);
    if (terminal(row.phase)) return yield* new OpenClawError({ reason: "conflict" });
    const thread = yield* threads.getThreadShell(row.source_thread_id);
    const project = yield* projects.get(row.project_id);
    if (
      !thread ||
      thread.deletedAt ||
      thread.projectId !== row.project_id ||
      Option.isNone(project)
    )
      return yield* new OpenClawError({ reason: "missing" });
    let sessionId = row.session_id;
    if (!sessionId) {
      const created = yield* remote(() =>
        active.operations.ensureSession({
          agentId: row.agent_id,
          requestId: row.id,
          sessionKey: row.session_key,
          prefix: "project",
          displayName: titleFor(row).replace(/\s+/g, " ").slice(0, 96),
          ...(isLoopbackGateway(active.gateway.binding.url)
            ? { cwd: thread.worktreePath ?? project.value.workspaceRoot }
            : {}),
        }),
      );
      if (created.sessionKey !== row.session_key || !created.sessionId)
        return yield* new OpenClawError({ reason: "conflict" });
      sessionId = created.sessionId;
      yield* sql`UPDATE openclaw_project_assignments SET session_id=${sessionId} WHERE id=${row.id}`;
    }
    yield* sql`UPDATE openclaw_project_assignments SET phase='sending' WHERE id=${row.id}`;
    const result = yield* remote(() =>
      active.operations.operate(
        {
          kind: "send",
          bindingId: row.binding_id,
          agentId: row.agent_id,
          sessionKey: row.session_key,
          sessionId,
          requestId: row.id,
          text: row.message,
          ...(row.input_attachments && { attachments: decodeFiles(row.input_attachments).claimed }),
        },
        row.source_thread_id,
      ),
    );
    if (!result.runId) return yield* new OpenClawError({ reason: "unknown_delivery" });
    yield* sql`UPDATE openclaw_project_assignments SET phase='running',run_id=${result.runId} WHERE id=${row.id}`;
    return result;
  });
  const deliver = (a: ActiveGateway, row: Row) =>
    dispatch(a, row).pipe(
      Effect.tapError((error) => {
        if (
          !isOpenClawError(error) ||
          !["missing", "forbidden", "invalid", "conflict", "unsupported"].includes(error.reason)
        )
          return Effect.void;
        return sql`UPDATE openclaw_project_assignments SET phase='failed',result=${error.message} WHERE id=${row.id} AND run_id IS NULL`;
      }),
    );
  const assign = Effect.fn("OpenClawAssignments.assign")(function* (
    a: ActiveGateway,
    input: Assignment,
    origin: Exclude<AssignmentOrigin, "unknown"> = "user",
  ) {
    if (!input.instruction.trim() && !input.attachments?.length)
      return yield* new OpenClawError({ reason: "invalid" });
    const material = assignmentIdentity([input.bindingId, input.sourceThreadId, input.requestId]);
    const id = Hex.encode(yield* digest.digest(Digest.sha256, new TextEncoder().encode(material)));
    return yield* locks.withLock(
      conversationLock(input.bindingId, input.sourceThreadId, input.agentId),
      Effect.gen(function* () {
        const thread = yield* threads.getThreadShell(input.sourceThreadId);
        const project = yield* projects.get(input.projectId);
        if (
          !thread ||
          thread.deletedAt ||
          thread.projectId !== input.projectId ||
          Option.isNone(project)
        )
          return yield* new OpenClawError({ reason: "missing" });
        const [prior] = yield* sql<Row>`SELECT * FROM openclaw_project_assignments WHERE id=${id}`;
        const original = input.attachments ?? [];
        const encoded = prior
          ? prior.input_attachments
          : original.length
            ? encodeFiles({
                original,
                claimed: yield* claimOpenClawAttachments(input.sourceThreadId, id, original).pipe(
                  Effect.provideContext(attachmentContext),
                ),
              })
            : null;
        const [existing] = input.reuseSession
          ? yield* sql<Row>`SELECT * FROM openclaw_project_assignments
            WHERE binding_id=${input.bindingId} AND agent_id=${input.agentId}
            AND source_thread_id=${input.sourceThreadId} AND project_id=${input.projectId}
            AND (session_id IS NOT NULL OR phase IN ('pending','sending'))
            ORDER BY created_at DESC,rowid DESC LIMIT 1`
          : [];
        const sessionKey =
          existing?.session_key ?? openClawSessionKey(input.agentId, id, "project");
        const message = openClawSourceMessage({
          text: input.instruction,
          projectName: project.value.title,
          threadId: input.sourceThreadId,
          environmentId,
        });
        yield* sql`INSERT INTO openclaw_project_assignments(id,binding_id,agent_id,session_key,source_thread_id,project_id,request_id,instruction,message,session_id,phase,created_at,origin,input_attachments)
        VALUES(${id},${input.bindingId},${input.agentId},${sessionKey},${input.sourceThreadId},${input.projectId},${input.requestId},${input.instruction},${message},${existing?.session_id ?? null},'pending',${yield* Clock.currentTimeMillis},${origin},${encoded})
        ON CONFLICT(binding_id,source_thread_id,request_id) DO NOTHING`;
        const [row] = yield* sql<Row>`SELECT * FROM openclaw_project_assignments WHERE id=${id}`;
        if (
          !row ||
          row.agent_id !== input.agentId ||
          row.instruction !== input.instruction ||
          !Schema.toEquivalence(OpenClawInputAttachments)(
            row.input_attachments ? decodeFiles(row.input_attachments).original : [],
            original,
          ) ||
          row.project_id !== input.projectId ||
          (row.origin !== "unknown" && row.origin !== origin)
        )
          return yield* new OpenClawError({ reason: "conflict" });
        yield* sidebar.recordSend(
          { ...input, sessionKey: row.session_key },
          `assignment:${row.id}`,
          row.created_at,
        );
        return yield* deliver(a, row);
      }),
    );
  });
  const presentChat = Effect.fn("OpenClawAssignments.presentChat")(function* (
    input: typeof OpenClawChatInput.Type,
    chat: typeof OpenClawChat.Type,
  ) {
    if (!chat.sessionId || !chat.sessionKey.includes(":t3-project-")) return chat;
    const bodies = new Map<string, string>();
    const counts = new Map<string, number>();
    for (const message of chat.messages) {
      if (message.role !== "user" || message.origin || message.source) continue;
      // The transcript's display text includes file labels. The Gateway sends the original text in separate content parts.
      const parts =
        message.presentation?.kind === "content" ? message.presentation.parts : undefined;
      const body = parts?.some((part) => part.type !== "text")
        ? parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
        : message.text;
      bodies.set(message.id, body);
      counts.set(body, (counts.get(body) ?? 0) + 1);
    }
    if (!bodies.size) return chat;
    const rows = yield* sql<
      Pick<Row, "source_thread_id" | "origin" | "instruction" | "message" | "run_id">
    >`
      SELECT source_thread_id,origin,instruction,message,run_id
      FROM openclaw_project_assignments WHERE binding_id=${input.bindingId}
      AND agent_id=${input.agentId} AND session_key=${chat.sessionKey} AND session_id=${chat.sessionId}
      AND run_id IS NOT NULL AND message IN ${sql.in([...counts.keys()])}`;
    if (!rows.length) return chat;
    const titles = new Map<Assignment["sourceThreadId"], string | null>();
    for (const row of rows) {
      if (titles.has(row.source_thread_id)) continue;
      const thread = yield* threads.getThreadShell(row.source_thread_id);
      titles.set(row.source_thread_id, thread && !thread.deletedAt ? thread.title : null);
    }
    const messages = chat.messages.map((message): OpenClawChatMessage => {
      const body = bodies.get(message.id);
      if (body === undefined) return message;
      const matches = rows.filter((row) => row.message === body);
      const exactRun = message.runId
        ? matches.find((row) => row.run_id === message.runId)
        : undefined;
      const row =
        exactRun ??
        (!message.runId && matches.length === 1 && counts.get(body) === 1 ? matches[0] : undefined);
      if (!row) return message;
      const origin = {
        kind: "t3-session" as const,
        via: row.origin,
        thread: {
          environmentId,
          threadId: row.source_thread_id,
          title: titles.get(row.source_thread_id) ?? null,
        },
      };
      return {
        ...message,
        origin,
        text: row.instruction,
        presentation: {
          kind: "content",
          parts: [
            ...(row.instruction ? [{ type: "text" as const, text: row.instruction }] : []),
            ...(message.presentation?.kind === "content"
              ? message.presentation.parts.filter((part) => part.type !== "text")
              : []),
          ],
        },
      };
    });
    return { ...chat, messages };
  });
  const refresh = Effect.fn("OpenClawAssignments.refresh")(function* (a: ActiveGateway, row: Row) {
    if (!row.run_id || terminal(row.phase) || a.gateway.binding.id !== row.binding_id) return row;
    const runId = row.run_id;
    const result = yield* remote(() =>
      a.operations.runResult({
        agentId: row.agent_id,
        sessionKey: row.session_key,
        sessionId: row.session_id,
        runId,
      }),
    );
    if (result.status === "unavailable") return row;
    const preview = result.preview.slice(0, 4_000);
    if (row.phase !== result.status || row.result !== preview)
      yield* sql`UPDATE openclaw_project_assignments SET phase=${result.status},result=${preview}
        WHERE id=${row.id} AND run_id=${runId} AND phase NOT IN ('done','failed','stopped')`;
    return { ...row, phase: result.status, result: preview };
  });
  const present = Effect.fn("OpenClawAssignments.present")(function* (
    a: ActiveGateway | null,
    row: Row,
  ) {
    const online =
      a !== null && a.gateway.binding.id === row.binding_id && a.gateway.status().state === "ready";
    const live = online ? yield* refresh(a, row).pipe(Effect.orElseSucceed(() => row)) : row;
    const status: Card["status"] = live.phase === "sending" ? "pending" : live.phase;
    return {
      id: row.id,
      bindingId: row.binding_id,
      agentId: row.agent_id,
      sessionKey: row.session_key,
      title: titleFor(row).slice(0, 160),
      status: online || terminal(status) ? status : ("unavailable" as const),
      preview: live.result,
      runId: live.run_id,
    };
  });
  const source = Effect.fn("OpenClawAssignments.source")(function* (
    a: ActiveGateway | null,
    input: typeof OpenClawSource.Type,
  ) {
    const sourceThread = yield* threads.getThreadShell(input.threadId);
    if (!sourceThread || sourceThread.deletedAt) return { items: [] };
    const rows =
      yield* sql<Row>`SELECT * FROM openclaw_project_assignments WHERE source_thread_id=${input.threadId} AND project_id=${sourceThread.projectId}
      ORDER BY created_at DESC LIMIT 20`;
    return { items: yield* Effect.forEach(rows, (row) => present(a, row), { concurrency: 3 }) };
  });
  const linkedSessions = Effect.fn("OpenClawAssignments.linkedSessions")(function* (
    onlineBindingId: string | null,
    sessionActivity: (agentId: string, sessionKey: string) => OpenClawDirectoryAgent["mainStatus"],
    sessionTimes?: (
      agentId: string,
      sessionKey: string,
    ) => { readonly updatedAt: number; readonly lastInteractionAt: number } | undefined,
  ) {
    const rows = yield* sql<
      Row & {
        first_id: string;
        first_instruction: string;
        first_created_at: number;
        sidebar_title: string | null;
        settled_at: number | null;
        unsettled_at: number | null;
        latest_user_message_at: number | null;
      }
    >`
      SELECT assignments.*, sidebar.title AS sidebar_title, sidebar.settled_at, sidebar.unsettled_at, sidebar.latest_user_message_at FROM (
        SELECT *, ROW_NUMBER() OVER latest AS position,
          FIRST_VALUE(id) OVER oldest AS first_id,
          FIRST_VALUE(COALESCE(NULLIF(TRIM(instruction),''), json_extract(input_attachments,'$.original[0].name'),'')) OVER oldest AS first_instruction,
          FIRST_VALUE(created_at) OVER oldest AS first_created_at
        FROM openclaw_project_assignments
        WINDOW latest AS (PARTITION BY binding_id,agent_id,session_key ORDER BY created_at DESC,rowid DESC),
          oldest AS (PARTITION BY binding_id,agent_id,session_key ORDER BY created_at,rowid)
      ) assignments LEFT JOIN openclaw_project_session_sidebar sidebar USING (binding_id, agent_id, session_key)
      WHERE position=1 ORDER BY assignments.created_at DESC`;
    return rows.map((row): OpenClawProjectSession => {
      const online = row.binding_id === onlineBindingId;
      const activity = online ? sessionActivity(row.agent_id, row.session_key) : undefined;
      const times = online ? sessionTimes?.(row.agent_id, row.session_key) : undefined;
      const latestUserMessageAt = Math.max(
        row.created_at,
        row.latest_user_message_at ?? 0,
        times?.lastInteractionAt ?? 0,
      );
      const status = !online
        ? "unavailable"
        : activity === "running" || activity === "needs_you" || activity === "failed"
          ? activity
          : !row.run_id && (row.phase === "pending" || row.phase === "sending")
            ? "pending"
            : row.phase === "failed" && !row.session_id
              ? "failed"
              : "done";
      return {
        id: row.first_id,
        bindingId: row.binding_id,
        agentId: row.agent_id,
        sessionKey: row.session_key,
        sessionId: row.session_id,
        projectId: row.project_id,
        sourceThreadId: row.source_thread_id,
        title: (row.sidebar_title?.trim() || row.first_instruction).slice(0, 160),
        status,
        ...(activity ? { activity } : {}),
        preview: "",
        runId: row.run_id,
        createdAt: row.first_created_at,
        sidebar: {
          updatedAt: Math.max(latestUserMessageAt, times?.updatedAt ?? 0),
          latestUserMessageAt,
          settledAt: row.settled_at,
          unsettledAt: row.unsettled_at,
        },
      };
    });
  });
  const recover = Effect.fn("OpenClawAssignments.recover")(function* (a: ActiveGateway) {
    const rows =
      yield* sql<Row>`SELECT * FROM openclaw_project_assignments WHERE binding_id=${a.gateway.binding.id} AND phase IN ('pending','sending') ORDER BY created_at`;
    yield* Effect.forEach(
      rows,
      (row) =>
        locks
          .withLock(
            conversationLock(row.binding_id, row.source_thread_id, row.agent_id),
            Effect.gen(function* () {
              const [current] =
                yield* sql<Row>`SELECT * FROM openclaw_project_assignments WHERE id=${row.id}`;
              if (current && !current.run_id) yield* deliver(a, current);
            }),
          )
          .pipe(Effect.ignore),
      { concurrency: 2, discard: true },
    );
  });
  return { assign, source, linkedSessions, presentChat, recover, sidebar };
});

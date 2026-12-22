// @effect-diagnostics nodeBuiltinImport:off -- Fallback request ids use Web/Node crypto UUIDs.
import * as NodeCrypto from "node:crypto";
import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import {
  EnvironmentId,
  OpenClawError,
  OpenClawNotificationStatus,
  isOpenClawCollaborationGroupKey,
  isOpenClawIndependentChatKey,
  isOpenClawProjectSessionKey,
  type OpenClawBotOrigin,
  type OpenClawChat,
  type OpenClawChatInput,
  type OpenClawChatMessage,
  type OpenClawStoredThreadOrigin,
  type ThreadId,
} from "@renaissancemind/contracts";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import { formatThreadLink } from "@renaissancemind/shared/threadLinks";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import type { ActiveGateway } from "./assignments.ts";
import { mapGatewayError } from "./gateway.ts";
import { read, scopedKey, text } from "./wire.ts";

const notificationIdentity = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
const decodeStatus = Schema.decodeUnknownOption(OpenClawNotificationStatus);
const Describe = Schema.Struct({
  session: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        key: Schema.String,
        agentId: text,
        sessionId: text,
      }),
    ),
  ),
});

const statusLabels: Record<OpenClawNotificationStatus, string> = {
  completed: "已完成",
  blocked: "受阻",
  failed: "失败",
  needs_user: "需要用户处理",
  update: "重要进展",
  test: "连通性测试",
};

type OriginRow = {
  thread_id: ThreadId;
  environment_id: string | null;
  agent_id: string;
  session_key: string;
  updated_at: number;
};

type NotificationRow = {
  id: string;
  binding_id: string;
  agent_id: string;
  session_key: string;
  source_environment_id: string | null;
  source_thread_id: ThreadId;
  source_thread_title: string | null;
  request_id: string;
  status: OpenClawNotificationStatus;
  body: string;
  message: string;
  session_id: string | null;
  run_id: string | null;
  created_at: number;
};

export interface ThreadNotificationInput {
  readonly sourceThreadId: ThreadId;
  readonly sourceEnvironmentId?: EnvironmentId | undefined;
  readonly sourceThreadTitle?: string | null | undefined;
  readonly message: string;
  readonly status: OpenClawNotificationStatus;
  readonly agentId?: string | undefined;
  readonly sessionKey?: string | undefined;
  readonly requestId?: string | undefined;
}

export interface CollaborationRoomNotificationBridge {
  readonly notifyRoom: (input: {
    readonly roomId: string;
    readonly bindingId: string;
    readonly agentId: string;
    readonly sessionKey: string;
    readonly sourceThreadId: ThreadId;
    readonly sourceEnvironmentId: EnvironmentId;
    readonly sourceThreadTitle: string | null;
    readonly status: OpenClawNotificationStatus;
    readonly message: string;
    readonly requestId: string;
  }) => Effect.Effect<{ readonly runId: string } | null, OpenClawError>;
}

export function openClawCollaborationRoomId(sessionKey: string): string | null {
  return /^agent:[^:]+:t3:group:([a-f0-9]{64})$/.exec(sessionKey)?.[1] ?? null;
}

const remote = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({ try: call, catch: mapGatewayError });

export function isVisibleOpenClawSessionKey(
  agent: { readonly id: string; readonly mainSessionKey: string },
  sessionKey: string,
): boolean {
  if (sessionKey === agent.mainSessionKey) return true;
  if (!sessionKey.startsWith(`agent:${agent.id}:`)) return false;
  return (
    isOpenClawIndependentChatKey(sessionKey) ||
    isOpenClawProjectSessionKey(sessionKey) ||
    openClawCollaborationRoomId(sessionKey) !== null
  );
}

function isRecordableBotOrigin(origin: OpenClawBotOrigin): boolean {
  const agentId = origin.agentId.trim();
  const sessionKey = origin.sessionKey.trim();
  if (!agentId || !sessionKey) return false;
  if (
    isOpenClawCollaborationGroupKey(sessionKey) &&
    openClawCollaborationRoomId(sessionKey) === null
  )
    return false;
  if (sessionKey.includes(":t3-skills-") || /:(?:cron|subagent|hook):/i.test(sessionKey))
    return false;
  if (sessionKey.startsWith("agent:") && sessionKey.split(":", 3)[1] !== agentId) return false;
  return true;
}

function formatThreadNotificationMessage(input: {
  readonly message: string;
  readonly status: OpenClawNotificationStatus;
  readonly threadTitle: string | null;
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
}) {
  const from = input.threadTitle ? `Bottega / ${input.threadTitle}` : `Bottega / ${input.threadId}`;
  const link = formatThreadLink(
    { environmentId: input.environmentId, threadId: input.threadId },
    input.threadTitle ?? input.threadId,
  );
  return [
    "收到来自 Bottega 会话的回报：",
    "",
    input.message.trim(),
    "",
    `状态：${statusLabels[input.status]}（${input.status}）`,
    `来自：${from}`,
    `线程 ID：${input.threadId}`,
    `线程链接：${link}`,
  ].join("\n");
}

function inferredAgentId(sessionKey: string): string | undefined {
  return /^agent:([^:]+):/.exec(sessionKey)?.[1];
}

export const makeThreadNotifications = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;
  const threads = yield* ProjectionStore.ProjectionStoreV2;
  const identity = yield* ServerEnvironment.ServerEnvironmentIdentity;
  const environmentId = yield* identity.getEnvironmentId;
  const locks = yield* KeyedLock.make<string>();

  const recordOrigin = Effect.fn("OpenClawThreadNotifications.recordOrigin")(function* (
    threadId: ThreadId,
    origin: OpenClawStoredThreadOrigin,
  ) {
    if (!isRecordableBotOrigin(origin)) return false;
    const now = yield* Clock.currentTimeMillis;
    const originEnvironmentId =
      origin.environmentId && origin.environmentId !== environmentId ? origin.environmentId : null;
    yield* sql`INSERT INTO openclaw_thread_origins(thread_id,environment_id,agent_id,session_key,updated_at)
      VALUES(${threadId},${originEnvironmentId},${origin.agentId.trim()},${origin.sessionKey.trim()},${now})
      ON CONFLICT(thread_id) DO UPDATE SET
        environment_id=excluded.environment_id,
        agent_id=excluded.agent_id,
        session_key=excluded.session_key,
        updated_at=excluded.updated_at`;
    return true;
  });

  const getOrigin = Effect.fn("OpenClawThreadNotifications.getOrigin")(function* (
    threadId: ThreadId,
  ): Effect.fn.Return<OpenClawStoredThreadOrigin | null, never, never> {
    const [row] = yield* sql<OriginRow>`
      SELECT thread_id,environment_id,agent_id,session_key,updated_at
      FROM openclaw_thread_origins
      WHERE thread_id=${threadId}`.pipe(Effect.orElseSucceed(() => [] as OriginRow[]));
    if (!row) return null;
    const candidate = { agentId: row.agent_id, sessionKey: row.session_key };
    if (!isRecordableBotOrigin(candidate)) return null;
    return row.environment_id && row.environment_id !== environmentId
      ? { ...candidate, environmentId: EnvironmentId.make(row.environment_id) }
      : candidate;
  });

  const hasNotificationSince = Effect.fn("OpenClawThreadNotifications.hasNotificationSince")(
    function* (threadId: ThreadId, sinceMs: number) {
      const [row] = yield* sql<{ count: number }>`
        SELECT COUNT(*) AS count
        FROM openclaw_thread_notifications
        WHERE source_thread_id=${threadId}
          AND source_environment_id IS NULL
          AND created_at>=${sinceMs}`.pipe(
        Effect.orElseSucceed(() => [] as Array<{ count: number }>),
      );
      return (row?.count ?? 0) > 0;
    },
  );

  const notify = Effect.fn("OpenClawThreadNotifications.notify")(function* (
    active: ActiveGateway,
    input: ThreadNotificationInput,
    roomBridge?: CollaborationRoomNotificationBridge | null,
  ) {
    const body = input.message.trim();
    if (!body) return yield* new OpenClawError({ reason: "invalid" });
    const sourceEnvironmentId = input.sourceEnvironmentId ?? environmentId;
    const isRemoteSource = sourceEnvironmentId !== environmentId;
    let threadTitle: string | null = input.sourceThreadTitle?.trim() || null;
    if (!isRemoteSource) {
      const thread = yield* threads
        .getThreadShell(input.sourceThreadId)
        .pipe(Effect.mapError(() => new OpenClawError({ reason: "unavailable" })));
      if (!thread || thread.deletedAt) return yield* new OpenClawError({ reason: "missing" });
      threadTitle = thread.title;
    }
    const explicitSessionKey = input.sessionKey?.trim() || undefined;
    if (
      explicitSessionKey &&
      isOpenClawCollaborationGroupKey(explicitSessionKey) &&
      openClawCollaborationRoomId(explicitSessionKey) === null
    )
      return yield* new OpenClawError({ reason: "invalid" });

    const roster = yield* remote(() => active.operations.agents());
    let targetAgentId = input.agentId?.trim() || undefined;
    let targetSessionKey = explicitSessionKey;
    if (!targetAgentId && !targetSessionKey) {
      const origin = isRemoteSource ? null : yield* getOrigin(input.sourceThreadId);
      if (origin && (!origin.environmentId || origin.environmentId === environmentId)) {
        targetAgentId = origin.agentId;
        targetSessionKey = origin.sessionKey;
      } else {
        const defaultAgent = roster.find((entry) => entry.id === "main") ?? roster[0];
        if (!defaultAgent) return yield* new OpenClawError({ reason: "missing" });
        targetAgentId = defaultAgent.id;
        targetSessionKey = defaultAgent.mainSessionKey;
      }
    } else if (!targetAgentId && targetSessionKey) {
      targetAgentId = inferredAgentId(targetSessionKey);
      if (!targetAgentId && !isRemoteSource) {
        const origin = yield* getOrigin(input.sourceThreadId);
        if (origin?.sessionKey === targetSessionKey) targetAgentId = origin.agentId;
      }
      if (!targetAgentId) return yield* new OpenClawError({ reason: "invalid" });
    }
    const agent = roster.find((entry) => entry.id === targetAgentId);
    if (!agent) return yield* new OpenClawError({ reason: "missing" });
    const sessionKey = targetSessionKey ?? agent.mainSessionKey;
    yield* Effect.try({ try: () => scopedKey(agent.id, sessionKey), catch: mapGatewayError });
    if (!isVisibleOpenClawSessionKey(agent, sessionKey))
      return yield* new OpenClawError({ reason: "invalid" });

    const bindingId = active.gateway.binding.id;
    const rawRequestId = input.requestId?.trim() || NodeCrypto.randomUUID();
    const storedRequestId = isRemoteSource
      ? `${sourceEnvironmentId}:${rawRequestId}`
      : rawRequestId;
    const material = isRemoteSource
      ? notificationIdentity([bindingId, sourceEnvironmentId, input.sourceThreadId, rawRequestId])
      : notificationIdentity([bindingId, input.sourceThreadId, rawRequestId]);
    const id = Hex.encode(yield* digest.digest(Digest.sha256, new TextEncoder().encode(material)));

    return yield* locks.withLock(
      notificationIdentity([bindingId, agent.id, sessionKey]),
      Effect.gen(function* () {
        const [prior] = yield* sql<NotificationRow>`
          SELECT * FROM openclaw_thread_notifications WHERE id=${id}`;
        if (prior) {
          const priorSourceEnv = prior.source_environment_id ?? environmentId;
          if (
            priorSourceEnv !== sourceEnvironmentId ||
            prior.agent_id !== agent.id ||
            prior.session_key !== sessionKey ||
            prior.body !== body ||
            prior.status !== input.status
          )
            return yield* new OpenClawError({ reason: "conflict" });
          if (prior.run_id)
            return {
              bindingId,
              agentId: prior.agent_id,
              sessionKey: prior.session_key,
              runId: prior.run_id,
              status: prior.status,
            };
        }

        const targetRoomId = openClawCollaborationRoomId(sessionKey);
        if (targetRoomId !== null && roomBridge) {
          const roomDelivered = yield* roomBridge.notifyRoom({
            roomId: targetRoomId,
            bindingId,
            agentId: agent.id,
            sessionKey,
            sourceThreadId: input.sourceThreadId,
            sourceEnvironmentId,
            sourceThreadTitle: threadTitle,
            status: input.status,
            message: body,
            requestId: rawRequestId,
          });
          if (roomDelivered !== null) {
            const formattedMessage =
              prior?.message ??
              formatThreadNotificationMessage({
                message: body,
                status: input.status,
                threadTitle,
                threadId: input.sourceThreadId,
                environmentId: sourceEnvironmentId,
              });
            const now = yield* Clock.currentTimeMillis;
            const storedSourceEnv = isRemoteSource ? sourceEnvironmentId : null;
            yield* sql`INSERT INTO openclaw_thread_notifications(id,binding_id,agent_id,session_key,source_environment_id,source_thread_id,source_thread_title,request_id,status,body,message,session_id,run_id,created_at)
              VALUES(${id},${bindingId},${agent.id},${sessionKey},${storedSourceEnv},${input.sourceThreadId},${threadTitle},${storedRequestId},${input.status},${body},${formattedMessage},NULL,${roomDelivered.runId},${now})
              ON CONFLICT(binding_id,source_thread_id,request_id) DO UPDATE SET run_id=excluded.run_id`;
            return {
              bindingId,
              agentId: agent.id,
              sessionKey,
              runId: roomDelivered.runId,
              status: input.status,
            };
          }
        }

        const described = yield* remote(async () =>
          read(
            Describe,
            await active.gateway.request("sessions.describe", {
              key: sessionKey,
              agentId: agent.id,
            }),
          ),
        );
        let sessionId = described.session?.sessionId ?? null;
        if (described.session) {
          if (
            described.session.key !== sessionKey ||
            (described.session.agentId && described.session.agentId !== agent.id)
          )
            return yield* new OpenClawError({ reason: "conflict" });
        } else if (sessionKey === agent.mainSessionKey) {
          const ensured = yield* remote(() =>
            active.operations.ensureSession({
              agentId: agent.id,
              sessionKey,
              requestId: sessionKey,
            }),
          );
          if (ensured.sessionKey !== sessionKey)
            return yield* new OpenClawError({ reason: "conflict" });
          sessionId = ensured.sessionId;
        } else {
          return yield* new OpenClawError({ reason: "missing" });
        }

        const formattedMessage =
          prior?.message ??
          formatThreadNotificationMessage({
            message: body,
            status: input.status,
            threadTitle,
            threadId: input.sourceThreadId,
            environmentId: sourceEnvironmentId,
          });
        const now = yield* Clock.currentTimeMillis;
        const storedSourceEnv = isRemoteSource ? sourceEnvironmentId : null;
        yield* sql`INSERT INTO openclaw_thread_notifications(id,binding_id,agent_id,session_key,source_environment_id,source_thread_id,source_thread_title,request_id,status,body,message,session_id,run_id,created_at)
          VALUES(${id},${bindingId},${agent.id},${sessionKey},${storedSourceEnv},${input.sourceThreadId},${threadTitle},${storedRequestId},${input.status},${body},${formattedMessage},${sessionId},NULL,${now})
          ON CONFLICT(binding_id,source_thread_id,request_id) DO NOTHING`;

        const sent = yield* remote(() =>
          active.operations.operate(
            {
              kind: "send",
              bindingId,
              agentId: agent.id,
              sessionKey,
              ...(sessionId ? { sessionId } : {}),
              requestId: id,
              text: formattedMessage,
              queueMode: "followup",
            },
            input.sourceThreadId,
          ),
        );
        if (!sent.runId) return yield* new OpenClawError({ reason: "unknown_delivery" });
        yield* sql`UPDATE openclaw_thread_notifications
          SET run_id=${sent.runId}, session_id=${sent.sessionId ?? sessionId}
          WHERE id=${id}`;
        return {
          bindingId,
          agentId: agent.id,
          sessionKey,
          runId: sent.runId,
          status: input.status,
        };
      }),
    );
  });

  const presentChat = Effect.fn("OpenClawThreadNotifications.presentChat")(function* (
    input: Pick<typeof OpenClawChatInput.Type, "bindingId" | "agentId" | "sessionKey">,
    chat: typeof OpenClawChat.Type,
  ) {
    const bodies = new Map<string, string>();
    const counts = new Map<string, number>();
    for (const message of chat.messages) {
      if (message.role !== "user" || message.origin || message.source) continue;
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
      Pick<
        NotificationRow,
        | "source_environment_id"
        | "source_thread_id"
        | "source_thread_title"
        | "status"
        | "body"
        | "message"
        | "run_id"
        | "session_id"
      >
    >`
      SELECT source_environment_id,source_thread_id,source_thread_title,status,body,message,run_id,session_id
      FROM openclaw_thread_notifications
      WHERE binding_id=${input.bindingId}
        AND agent_id=${input.agentId}
        AND session_key=${chat.sessionKey}
        AND run_id IS NOT NULL
        AND message IN ${sql.in([...counts.keys()])}`;
    const scopedRows = chat.sessionId
      ? rows.filter((row) => !row.session_id || row.session_id === chat.sessionId)
      : rows;
    if (!scopedRows.length) return chat;
    const localTitles = new Map<ThreadId, string | null>();
    for (const row of scopedRows) {
      if (row.source_environment_id && row.source_environment_id !== environmentId) continue;
      if (localTitles.has(row.source_thread_id)) continue;
      const thread = yield* threads.getThreadShell(row.source_thread_id);
      localTitles.set(
        row.source_thread_id,
        thread && !thread.deletedAt ? thread.title : (row.source_thread_title ?? null),
      );
    }
    const messages = chat.messages.map((message): OpenClawChatMessage => {
      const body = bodies.get(message.id);
      if (body === undefined) return message;
      const matches = scopedRows.filter((row) => row.message === body);
      const exactRun = message.runId
        ? matches.find((row) => row.run_id === message.runId)
        : undefined;
      const row =
        exactRun ??
        (!message.runId && matches.length === 1 && counts.get(body) === 1 ? matches[0] : undefined);
      if (!row) return message;
      const status = decodeStatus(row.status);
      if (status._tag === "None") return message;
      const sourceEnv =
        row.source_environment_id && row.source_environment_id !== environmentId
          ? EnvironmentId.make(row.source_environment_id)
          : environmentId;
      const title =
        sourceEnv === environmentId
          ? (localTitles.get(row.source_thread_id) ?? row.source_thread_title ?? null)
          : (row.source_thread_title ?? null);
      const sender = title || row.source_thread_id;
      return {
        ...message,
        role: "system",
        senderLabel: sender,
        origin: {
          kind: "t3-notification",
          status: status.value,
          sender,
          thread: {
            environmentId: sourceEnv,
            threadId: row.source_thread_id,
            title,
          },
        },
        text: row.body,
        presentation: {
          kind: "content",
          parts: [
            ...(row.body ? [{ type: "text" as const, text: row.body }] : []),
            ...(message.presentation?.kind === "content"
              ? message.presentation.parts.filter((part) => part.type !== "text")
              : []),
          ],
        },
      };
    });
    return { ...chat, messages };
  });

  return { recordOrigin, getOrigin, hasNotificationSince, notify, presentChat };
});

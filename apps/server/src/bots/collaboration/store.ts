import {
  ChatAttachment,
  CollaborationSettings,
  defaultCollaborationSettings,
  CollaborationAuthor,
  CollaborationWorkStep,
  OpenClawMediaPart,
  type CollaborationLiveReply,
  type CollaborationRoomUpdate,
  CollaborationError,
  type CollaborationAgentRef,
  type CollaborationMember,
  type CollaborationMemberMode,
  type CollaborationMessage,
  type CollaborationProposal,
  type CollaborationRoom,
  type CollaborationRoomInput,
  type CollaborationRoomSnapshot,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as SqlClient from "effect/sql/SqlClient";

import { makeCollaborationId } from "./identity.ts";
import { RoomDeliveryInput } from "./gatewayProtocol.ts";

export const collaborationFailure = (reason: CollaborationError["reason"], message: string) =>
  new CollaborationError({ reason, message });
const isCollaborationError = Schema.is(CollaborationError);
export const toCollaborationError = (error: unknown): CollaborationError => {
  if (isCollaborationError(error)) return error;
  return collaborationFailure("unavailable", "Collaboration is unavailable.");
};

type RoomRow = Omit<CollaborationRoom, "members" | "archived" | "sidebar" | "settings"> & {
  archived: number;
  settingsJson: string | null;
  settledAt: number | null;
  unsettledAt: number | null;
  latestUserMessageAt: number | null;
};
type MemberRow = Omit<CollaborationMember, "agent"> & CollaborationAgentRef & { roomId: string };
type MessageRow = Omit<
  CollaborationMessage,
  "author" | "mentions" | "attachments" | "uploads" | "replyToId" | "activity"
> & {
  author: string;
  mentions: string;
  attachments: string | null;
  uploads: string | null;
  replyToId: string | null;
  activity: string | null;
};
export type DeliveryRow = {
  id: string;
  messageId: string;
  memberId: string;
  roomId: string;
  state: "pending" | "sending";
  inputJson: string | null;
};
const decodeAuthor = Schema.decodeUnknownSync(Schema.fromJsonString(CollaborationAuthor));
const decodeMentions = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Schema.String)));
const encodeAuthor = Schema.encodeSync(Schema.fromJsonString(CollaborationAuthor));
const encodeMentions = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
const attachmentsJson = Schema.fromJsonString(Schema.Array(OpenClawMediaPart));
const decodeAttachments = Schema.decodeUnknownSync(attachmentsJson);
const encodeAttachments = Schema.encodeSync(attachmentsJson);
const settingsJson = Schema.fromJsonString(CollaborationSettings);
const decodeSettings = Schema.decodeUnknownSync(settingsJson);
const encodeSettings = Schema.encodeSync(settingsJson);
const uploadsJson = Schema.fromJsonString(Schema.Array(ChatAttachment));
const decodeUploads = Schema.decodeUnknownSync(uploadsJson);
const encodeUploads = Schema.encodeSync(uploadsJson);
const activityJson = Schema.fromJsonString(Schema.Array(CollaborationWorkStep));
const decodeActivity = Schema.decodeUnknownSync(activityJson);
const encodeActivity = Schema.encodeSync(activityJson);
const encodeDiscussion = Schema.encodeSync(Schema.fromJsonString(RoomDeliveryInput));
const member = ({
  roomId: _,
  environmentId,
  bindingId,
  agentId,
  ...value
}: MemberRow): CollaborationMember => ({
  ...value,
  agent: { environmentId, bindingId, agentId },
});
const message = ({
  attachments,
  uploads,
  replyToId,
  activity,
  ...value
}: MessageRow): CollaborationMessage => ({
  ...value,
  author: decodeAuthor(value.author),
  mentions: decodeMentions(value.mentions),
  ...(attachments && { attachments: decodeAttachments(attachments) }),
  ...(uploads && { uploads: decodeUploads(uploads) }),
  ...(replyToId && { replyToId }),
  ...(activity && { activity: decodeActivity(activity) }),
});
const roomWithMembers = (
  { settledAt, unsettledAt, latestUserMessageAt, settingsJson: settings, ...row }: RoomRow,
  members: readonly CollaborationMember[],
): CollaborationRoom => ({
  ...row,
  archived: row.archived !== 0,
  members,
  ...(row.settingsVersion !== undefined && {
    settings: settings ? decodeSettings(settings) : defaultCollaborationSettings,
  }),
  ...(row.projectId !== null && row.workerThreadId === null
    ? {
        sidebar: {
          updatedAt: row.updatedAt,
          latestUserMessageAt: latestUserMessageAt ?? row.createdAt,
          settledAt,
          unsettledAt,
        },
      }
    : {}),
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const collaborationId = yield* makeCollaborationId;
  const revision = yield* SubscriptionRef.make({ persisted: 0, progress: 0 });
  const changed = SubscriptionRef.update(revision, (v) => ({ ...v, persisted: v.persisted + 1 }));
  const live = new Map<string, { roomId: string; reply: CollaborationLiveReply }>();
  const liveForRoom = (room: CollaborationRoom) =>
    room.archived
      ? []
      : [...live.values()]
          .filter(
            (item) =>
              item.roomId === room.id &&
              room.members.some(
                (member) =>
                  member.id === item.reply.author.memberId &&
                  member.mode !== "paused" &&
                  member.state === "running",
              ),
          )
          .map((item) => item.reply);
  const sameWorkActivity = (
    left: ReadonlyArray<CollaborationWorkStep> | undefined,
    right: ReadonlyArray<CollaborationWorkStep> | undefined,
  ): boolean => {
    const a = left ?? [];
    const b = right ?? [];
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i]!;
      const y = b[i]!;
      if (
        x.id !== y.id ||
        x.at !== y.at ||
        x.kind !== y.kind ||
        x.text !== y.text ||
        x.title !== y.title ||
        x.status !== y.status ||
        x.command !== y.command ||
        x.filePath !== y.filePath ||
        x.exitCode !== y.exitCode ||
        x.childSessionKey !== y.childSessionKey
      ) {
        return false;
      }
    }
    return true;
  };
  const sameAttentionItems = <
    T extends {
      readonly id: string;
      readonly runId?: string | undefined;
      readonly expiresAtMs?: number | undefined;
    },
  >(
    left: ReadonlyArray<T> | undefined,
    right: ReadonlyArray<T> | undefined,
  ): boolean => {
    const a = left ?? [];
    const b = right ?? [];
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i]!;
      const y = b[i]!;
      if (x.id !== y.id || x.runId !== y.runId || x.expiresAtMs !== y.expiresAtMs) {
        return false;
      }
    }
    return true;
  };
  const setProgress = Effect.fn("CollaborationStore.setProgress")(function* (
    deliveryId: string,
    roomId: string,
    reply: CollaborationLiveReply,
  ) {
    const previous = live.get(deliveryId)?.reply;
    if (
      previous &&
      previous.text === reply.text &&
      previous.sessionId === reply.sessionId &&
      previous.startedAt === reply.startedAt &&
      previous.activityAt === reply.activityAt &&
      previous.tool === reply.tool &&
      previous.thinking === reply.thinking &&
      previous.thinkingEndedAt === reply.thinkingEndedAt &&
      sameWorkActivity(previous.activity, reply.activity) &&
      sameAttentionItems(previous.questions, reply.questions) &&
      sameAttentionItems(previous.approvals, reply.approvals)
    )
      return;
    if (!(yield* deliveryIsSending(deliveryId))) return;
    live.set(deliveryId, { roomId, reply });
    yield* SubscriptionRef.update(revision, (v) => ({ ...v, progress: v.progress + 1 }));
  });
  const clearProgress = (deliveryId: string) =>
    Effect.sync(() => {
      live.delete(deliveryId);
    });
  const watch = <A, E, R>(read: Effect.Effect<A, E, R>) =>
    SubscriptionRef.changes(revision).pipe(
      Stream.map((v) => v.persisted),
      Stream.changes,
      Stream.mapEffect(() => read),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    );

  const roomRows = (
    roomId?: string,
  ) => sql<RoomRow>`SELECT id,title,project_id AS projectId,worker_thread_id AS workerThreadId, archived,
      created_at AS createdAt,updated_at AS updatedAt,
      ${roomId === undefined ? sql`NULL AS settingsJson` : sql`settings_json AS settingsJson,settings_version AS settingsVersion`},
      settled_at AS settledAt,unsettled_at AS unsettledAt,latest_user_message_at AS latestUserMessageAt,
      (SELECT substr(text,1,160) FROM collaboration_messages WHERE room_id=collaboration_rooms.id ORDER BY ordinal DESC LIMIT 1) AS lastMessage
    FROM collaboration_rooms WHERE ${roomId === undefined ? sql`1` : sql`id=${roomId}`} ORDER BY archived,updated_at DESC,id`;
  const memberRows = (
    roomId?: string,
  ) => sql<MemberRow>`SELECT id,room_id AS roomId,environment_id AS environmentId,binding_id AS bindingId,agent_id AS agentId,
    name,mode,session_key AS sessionKey,session_id AS sessionId,
    CASE WHEN mode!='paused' AND state!='offline' AND EXISTS (
      SELECT 1 FROM collaboration_deliveries d WHERE d.member_id=collaboration_members.id AND d.state IN ('pending','sending')
    ) THEN 'running' ELSE state END AS state
    FROM collaboration_members WHERE removed_at IS NULL AND
    ${roomId === undefined ? sql`1` : sql`room_id=${roomId}`} ORDER BY rowid`;
  const rooms = Effect.fn("CollaborationStore.rooms")(function* () {
    const [rows, members] = yield* Effect.all([roomRows(), memberRows()]);
    const byRoom = new Map<string, CollaborationMember[]>();
    for (const row of members) {
      const list = byRoom.get(row.roomId) ?? [];
      list.push(member(row));
      byRoom.set(row.roomId, list);
    }
    return rows.map((row) => roomWithMembers(row, byRoom.get(row.id) ?? []));
  });
  const readRoom = Effect.fn("CollaborationStore.readRoom")(function* (roomId: string) {
    const [rows, members] = yield* Effect.all([roomRows(roomId), memberRows(roomId)]);
    const row = rows[0];
    if (!row) return yield* collaborationFailure("missing", "Chat no longer exists.");
    return roomWithMembers(row, members.map(member));
  });
  const proposals = (
    roomId: string,
  ) => sql<CollaborationProposal>`SELECT id,room_id AS roomId,worker_thread_id AS workerThreadId,member_id AS memberId,
      member_name AS memberName,instruction,state,created_at AS createdAt,resolved_at AS resolvedAt,run_id AS runId,dispatched_instruction AS dispatchedInstruction,detail
      FROM collaboration_proposals WHERE room_id=${roomId} ORDER BY (state='pending') DESC,created_at DESC,id LIMIT 200`;
  const snapshot = Effect.fn("CollaborationStore.snapshot")(function* (
    input: typeof CollaborationRoomInput.Type,
  ) {
    const room = yield* readRoom(input.roomId);
    const limit = input.limit ?? 100;
    const rows =
      yield* sql<MessageRow>`SELECT id,room_id AS roomId,ordinal,created_at AS at,author_json AS author,kind,text,mentions_json AS mentions,attachments_json AS attachments,uploads_json AS uploads,reply_to_id AS replyToId,activity_json AS activity
      FROM collaboration_messages WHERE room_id=${room.id} AND ${input.before === undefined ? sql`1` : sql`ordinal<${input.before}`}
      ORDER BY ordinal DESC LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit).reverse().map(message);
    return {
      room,
      messages: page,
      proposals: yield* proposals(room.id),
      earlier: rows.length > limit ? (page[0]?.ordinal ?? null) : null,
      ...(input.live && input.before === undefined && { liveReplies: liveForRoom(room) }),
    } satisfies CollaborationRoomSnapshot;
  });
  // Only durable changes read SQLite or resend history; active replies use the room's narrow feed.
  const watchRoom = (input: typeof CollaborationRoomInput.Type) => {
    if (!input.live || input.before !== undefined) return watch(snapshot(input));
    return Stream.suspend(() => {
      let previous: CollaborationRoomSnapshot | null = null;
      let persisted = -1;
      return SubscriptionRef.changes(revision).pipe(
        Stream.mapEffect(
          Effect.fnUntraced(function* (version) {
            if (!previous || version.persisted !== persisted) {
              persisted = version.persisted;
              previous = yield* snapshot(input);
              return previous satisfies CollaborationRoomUpdate;
            }
            return {
              kind: "progress",
              liveReplies: liveForRoom(previous.room),
            } satisfies CollaborationRoomUpdate;
          }),
        ),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      );
    });
  };
  const ensureRequest = Effect.fn("CollaborationStore.ensureRequest")(function* (
    requestId: string,
    signature: string,
  ) {
    const [previous] = yield* sql<{
      signature: string;
      roomId: string;
    }>`SELECT signature,room_id AS roomId FROM collaboration_requests WHERE request_id=${requestId}`;
    if (previous && previous.signature !== signature)
      return yield* collaborationFailure(
        "conflict",
        "Request id was already used with different content.",
      );
    return previous?.roomId ?? null;
  });
  const recordRequest = (requestId: string, signature: string, roomId: string) =>
    sql`INSERT INTO collaboration_requests(request_id,signature,room_id) VALUES(${requestId},${signature},${roomId})`;
  const createRoom = Effect.fn("CollaborationStore.createRoom")(function* (input: {
    id: string;
    title: string;
    projectId: ProjectId | null;
    workerThreadId: ThreadId | null;
    titleSource?: "manual" | "auto" | null;
  }) {
    const now = yield* Clock.currentTimeMillis;
    const titleSource = input.titleSource === undefined ? null : input.titleSource;
    const inserted =
      yield* sql`INSERT INTO collaboration_rooms(id,title,title_source,project_id,worker_thread_id,created_at,updated_at)
      VALUES(${input.id},${input.title},${titleSource},${input.projectId},${input.workerThreadId},${now},${now}) ON CONFLICT(id) DO NOTHING RETURNING id`;
    return { room: yield* readRoom(input.id), created: inserted.length > 0 };
  });
  const findWorkerRoomId = Effect.fn("CollaborationStore.findWorkerRoomId")(function* (
    threadId: ThreadId,
  ) {
    const [row] = yield* sql<{ id: string }>`SELECT id FROM collaboration_rooms
      WHERE worker_thread_id=${threadId} ORDER BY archived ASC, updated_at DESC, id LIMIT 1`;
    return row?.id ?? null;
  });
  const roomExists = Effect.fn("CollaborationStore.roomExists")(function* (roomId: string) {
    const [row] = yield* sql<{ id: string }>`SELECT id FROM collaboration_rooms WHERE id=${roomId}`;
    return row !== undefined;
  });
  const titleEligible = Effect.fn("CollaborationStore.titleEligible")(function* (roomId: string) {
    const [row] = yield* sql<{
      titleSource: string | null;
    }>`SELECT title_source AS titleSource FROM collaboration_rooms WHERE id=${roomId}`;
    return row !== undefined && row.titleSource === null;
  });
  const renameRoom = Effect.fn("CollaborationStore.renameRoom")(function* (
    roomId: string,
    title: string,
    source: "manual" | "auto",
    onlyIfAutoEligible = false,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const rows = onlyIfAutoEligible
      ? yield* sql`UPDATE collaboration_rooms SET title=${title},title_source=${source}
          WHERE id=${roomId} AND title_source IS NULL RETURNING id`
      : yield* sql`UPDATE collaboration_rooms SET title=${title},title_source=${source},updated_at=${now}
          WHERE id=${roomId} RETURNING id`;
    return rows.length > 0;
  });
  const promoteRoom = Effect.fn("CollaborationStore.promoteRoom")(function* (roomId: string) {
    const now = yield* Clock.currentTimeMillis;
    yield* sql`UPDATE collaboration_rooms SET worker_thread_id=NULL,updated_at=${now} WHERE id=${roomId}`;
    yield* sql`UPDATE collaboration_proposals SET state='cancelled',resolved_at=${now} WHERE room_id=${roomId} AND state='pending'`;
  });
  const upsertMember = Effect.fn("CollaborationStore.upsertMember")(function* (
    roomId: string,
    agent: CollaborationAgentRef,
    name: string,
    mode: CollaborationMemberMode,
  ) {
    const id = yield* collaborationId(
      "member",
      roomId,
      agent.environmentId,
      agent.bindingId,
      agent.agentId,
    );
    yield* sql`INSERT INTO collaboration_members(id,room_id,environment_id,binding_id,agent_id,name,mode,state)
      VALUES(${id},${roomId},${agent.environmentId},${agent.bindingId},${agent.agentId},${name},${mode},'ready')
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, removed_at=NULL, mode=CASE WHEN collaboration_members.removed_at IS NULL THEN collaboration_members.mode ELSE excluded.mode END`;
    return id;
  });
  const touchRoom = Effect.fn("CollaborationStore.touchRoom")(function* (roomId: string) {
    yield* sql`UPDATE collaboration_rooms SET updated_at=${yield* Clock.currentTimeMillis} WHERE id=${roomId}`;
  });
  const configure = Effect.fn("CollaborationStore.configure")(function* (
    roomId: string,
    settings: CollaborationSettings,
    expectedVersion: number,
  ) {
    const affected =
      yield* sql`UPDATE collaboration_rooms SET settings_json=${encodeSettings(settings)},
      settings_version=settings_version+1,updated_at=${yield* Clock.currentTimeMillis}
      WHERE id=${roomId} AND settings_version=${expectedVersion} RETURNING id`;
    if (!affected.length)
      return yield* collaborationFailure(
        "conflict",
        "Room settings changed. Reopen settings to review the latest changes.",
      );
    if (!settings.autoDispatch)
      yield* sql`UPDATE collaboration_proposals SET automatic=0 WHERE room_id=${roomId} AND state='pending'`;
  });
  const resetInactiveMembers = (roomId: string) =>
    sql`UPDATE collaboration_members SET state='ready' WHERE room_id=${roomId} AND state='running'
      AND NOT EXISTS (SELECT 1 FROM collaboration_deliveries WHERE member_id=collaboration_members.id AND state='sending')`;
  const updateMemberMode = Effect.fn("CollaborationStore.updateMemberMode")(function* (
    roomId: string,
    memberId: string,
    mode: CollaborationMemberMode,
  ) {
    yield* sql`UPDATE collaboration_members SET mode=${mode} WHERE id=${memberId} AND room_id=${roomId} AND removed_at IS NULL`;
    if (mode === "paused") {
      yield* sql`UPDATE collaboration_deliveries SET state='cancelled' WHERE member_id=${memberId} AND state IN ('pending','sending')`;
      yield* sql`UPDATE collaboration_members SET state='ready' WHERE id=${memberId} AND state='running'`;
    }
    yield* touchRoom(roomId);
  });
  const removeMember = Effect.fn("CollaborationStore.removeMember")(function* (
    roomId: string,
    memberId: string,
  ) {
    const now = yield* Clock.currentTimeMillis;
    yield* sql`UPDATE collaboration_members SET removed_at=${now} WHERE id=${memberId} AND room_id=${roomId} AND removed_at IS NULL`;
    yield* sql`UPDATE collaboration_deliveries SET state='cancelled' WHERE member_id=${memberId} AND state IN ('pending','sending')`;
    yield* sql`UPDATE collaboration_proposals SET state='cancelled',resolved_at=${now},detail='Member removed' WHERE member_id=${memberId} AND state='pending'`;
    yield* touchRoom(roomId);
  });
  const setArchived = Effect.fn("CollaborationStore.setArchived")(function* (
    roomId: string,
    archived: boolean,
  ) {
    yield* sql`UPDATE collaboration_rooms SET archived=${Number(archived)},updated_at=${yield* Clock.currentTimeMillis} WHERE id=${roomId}`;
    if (archived) {
      yield* sql`UPDATE collaboration_deliveries SET state='cancelled' WHERE member_id IN (SELECT id FROM collaboration_members WHERE room_id=${roomId}) AND state IN ('pending','sending')`;
      yield* sql`UPDATE collaboration_proposals SET state='cancelled',resolved_at=${yield* Clock.currentTimeMillis},detail='Chat archived' WHERE room_id=${roomId} AND state='pending'`;
      yield* resetInactiveMembers(roomId);
    }
  });
  const addMessage = Effect.fn("CollaborationStore.addMessage")(function* (
    input: Omit<CollaborationMessage, "ordinal" | "at">,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const added = yield* sql<{
      id: string;
    }>`INSERT INTO collaboration_messages(id,room_id,created_at,author_json,kind,text,mentions_json,attachments_json,uploads_json,reply_to_id,activity_json)
        VALUES(${input.id},${input.roomId},${now},${encodeAuthor(input.author)},${input.kind},${input.text},${encodeMentions(input.mentions)},${input.attachments?.length ? encodeAttachments(input.attachments) : null},${input.uploads?.length ? encodeUploads(input.uploads) : null},${input.replyToId ?? null},${input.activity?.length ? encodeActivity(input.activity) : null})
        ON CONFLICT(id) DO NOTHING RETURNING id`;
    if (added.length) {
      if (input.author.kind === "user") {
        yield* sql`UPDATE collaboration_rooms SET updated_at=${now},
          latest_user_message_at=${now},
          unsettled_at=CASE WHEN settled_at IS NULL THEN unsettled_at ELSE NULL END,
          settled_at=NULL WHERE id=${input.roomId}`;
      } else yield* touchRoom(input.roomId);
    }
    return added.length > 0;
  });
  const setSettled = Effect.fn("CollaborationStore.setSettled")(function* (
    roomId: string,
    settled: boolean,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const changed = yield* sql`UPDATE collaboration_rooms SET
      settled_at=CASE WHEN ${settled} THEN COALESCE(settled_at,${now}) ELSE NULL END,
      unsettled_at=CASE WHEN ${settled} THEN NULL ELSE COALESCE(unsettled_at,${now}) END
      WHERE id=${roomId} AND project_id IS NOT NULL AND worker_thread_id IS NULL AND archived=0
      RETURNING id`;
    if (changed.length === 0)
      return yield* collaborationFailure(
        "conflict",
        "Only independent project Bot chats can be settled.",
      );
  });
  const enqueue = Effect.fn("CollaborationStore.enqueue")(function* (
    messageId: string,
    recipients: readonly string[],
  ) {
    const now = yield* Clock.currentTimeMillis;
    for (const memberId of recipients) {
      yield* sql`INSERT INTO collaboration_deliveries(id,message_id,member_id,state,created_at)
        VALUES(${yield* collaborationId("delivery", messageId, memberId)},${messageId},${memberId},'pending',${now}) ON CONFLICT(id) DO NOTHING`;
    }
  });
  const nextDelivery = Effect.fn("CollaborationStore.nextDelivery")(function* (
    skipEnvironment?: EnvironmentId,
    busyRooms: readonly string[] = [],
    busyMembers: readonly string[] = [],
  ) {
    const [row] =
      yield* sql<DeliveryRow>`SELECT d.id,d.message_id AS messageId,d.member_id AS memberId,m.room_id AS roomId,d.state,d.input_json AS inputJson
      FROM collaboration_deliveries d JOIN collaboration_members m ON m.id=d.member_id JOIN collaboration_rooms r ON r.id=m.room_id
      WHERE d.state IN ('pending','sending') AND m.removed_at IS NULL AND m.mode!='paused' AND r.archived=0
      AND ${skipEnvironment === undefined ? sql`1` : sql`m.environment_id!=${skipEnvironment}`}
      AND ${busyRooms.length === 0 ? sql`1` : sql`r.id NOT IN ${sql.in(busyRooms)}`}
      AND ${busyMembers.length === 0 ? sql`1` : sql`m.id NOT IN ${sql.in(busyMembers)}`}
      ORDER BY d.created_at,d.rowid LIMIT 1`;
    return row ?? null;
  });
  const getMessage = Effect.fn("CollaborationStore.getMessage")(function* (id: string) {
    const [row] =
      yield* sql<MessageRow>`SELECT id,room_id AS roomId,ordinal,created_at AS at,author_json AS author,kind,text,mentions_json AS mentions,attachments_json AS attachments,uploads_json AS uploads,reply_to_id AS replyToId,activity_json AS activity
      FROM collaboration_messages WHERE id=${id}`;
    if (!row) return yield* collaborationFailure("missing", "Message no longer exists.");
    return message(row);
  });
  const botHandoffBudget = Effect.fn("CollaborationStore.botHandoffBudget")(function* (
    roomId: string,
  ) {
    const [root] = yield* sql<{ ordinal: number }>`
      SELECT ordinal FROM collaboration_messages
      WHERE room_id=${roomId} AND json_extract(author_json,'$.kind')='user' AND mentions_json!='[]'
      ORDER BY ordinal DESC LIMIT 1`;
    const ordinal = root?.ordinal ?? 0;
    const [count] = yield* sql<{ replies: number }>`
      SELECT COUNT(*) AS replies FROM (
        SELECT ordinal FROM collaboration_messages
        WHERE room_id=${roomId} AND ordinal>${ordinal} AND json_extract(author_json,'$.kind')='bot'
        LIMIT 32
      )`;
    const handoff = { rootOrdinal: ordinal, canContinue: (count?.replies ?? 0) < 32 };
    return handoff;
  });
  const memberSeenOrdinal = Effect.fn("CollaborationStore.memberSeenOrdinal")(function* (
    roomId: string,
    memberId: string,
  ) {
    const [row] = yield* sql<{ seen: number }>`
      SELECT COALESCE(MAX(seen), 0) AS seen FROM (
        SELECT MAX(m.ordinal) AS seen
          FROM collaboration_deliveries d
          JOIN collaboration_messages m ON m.id = d.message_id
         WHERE d.member_id = ${memberId} AND m.room_id = ${roomId} AND d.state = 'done'
        UNION ALL
        SELECT MAX(m.ordinal) AS seen
          FROM collaboration_messages m
         WHERE m.room_id = ${roomId}
           AND json_extract(m.author_json, '$.kind') = 'bot'
           AND json_extract(m.author_json, '$.memberId') = ${memberId}
      )`;
    return row?.seen ?? 0;
  });
  const workerSupervisionBudget = Effect.fn("CollaborationStore.workerSupervisionBudget")(
    function* (roomId: string) {
      const [root] = yield* sql<{ ordinal: number }>`
        SELECT ordinal FROM collaboration_messages
        WHERE room_id=${roomId} AND json_extract(author_json,'$.kind')='user'
        ORDER BY ordinal DESC LIMIT 1`;
      const ordinal = root?.ordinal ?? 0;
      const [count] = yield* sql<{ rounds: number }>`
        SELECT COUNT(*) AS rounds FROM (
          SELECT ordinal FROM collaboration_messages
          WHERE room_id=${roomId} AND ordinal>${ordinal} AND kind='worker-result'
          LIMIT 9
        )`;
      const handoff = yield* botHandoffBudget(roomId);
      return {
        rootOrdinal: ordinal,
        canContinue: (count?.rounds ?? 0) <= 8 && handoff.canContinue,
      };
    },
  );
  const proposalAuthorForRun = Effect.fn("CollaborationStore.proposalAuthorForRun")(function* (
    roomId: string,
    runId: string,
  ) {
    const [row] = yield* sql<{ memberId: string }>`
      SELECT member_id AS memberId FROM collaboration_proposals
      WHERE room_id=${roomId} AND run_id=${runId}
      ORDER BY resolved_at DESC, created_at DESC LIMIT 1`;
    return row?.memberId ?? null;
  });
  const hasRecentWorkerReport = Effect.fn("CollaborationStore.hasRecentWorkerReport")(function* (
    roomId: string,
    threadId: ThreadId,
    sinceMs: number,
    excludeMessageId?: string,
  ) {
    const [row] = yield* sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM collaboration_messages
      WHERE room_id=${roomId}
        AND kind='worker-result'
        AND json_extract(author_json,'$.kind')='worker'
        AND json_extract(author_json,'$.threadId')=${threadId}
        AND created_at>=${sinceMs}
        AND ${excludeMessageId === undefined ? sql`1` : sql`id!=${excludeMessageId}`}`;
    return (row?.count ?? 0) > 0;
  });
  const setDelivery = (id: string, state: "sending" | "done" | "failed" | "cancelled") =>
    sql`UPDATE collaboration_deliveries SET state=${state} WHERE id=${id} AND state IN ('pending','sending')`;
  const setDeliveryInput = (id: string, input: RoomDeliveryInput) =>
    sql`UPDATE collaboration_deliveries SET input_json=${encodeDiscussion(input)} WHERE id=${id} AND input_json IS NULL AND state IN ('pending','sending')`;
  const deliveryIsSending = Effect.fn("CollaborationStore.deliveryIsSending")(function* (
    id: string,
  ) {
    const [row] = yield* sql<{
      active: number;
    }>`SELECT COUNT(*) AS active FROM collaboration_deliveries WHERE id=${id} AND state='sending'`;
    return row?.active === 1;
  });
  const captureStop = Effect.fn("CollaborationStore.captureStop")(function* (
    requestId: string,
    roomId: string,
    memberId: string | undefined,
  ) {
    yield* sql`INSERT INTO collaboration_stops(request_id,delivery_id)
      SELECT ${requestId},d.id FROM collaboration_deliveries d JOIN collaboration_members m ON m.id=d.member_id
      WHERE m.room_id=${roomId} AND ${memberId ? sql`m.id=${memberId}` : sql`1`} AND d.state IN ('pending','sending')`;
    const cancelled = yield* sql`UPDATE collaboration_deliveries SET state='cancelled'
      WHERE state='pending' AND id IN (SELECT delivery_id FROM collaboration_stops WHERE request_id=${requestId}) RETURNING id`;
    yield* resetInactiveMembers(roomId);
    return cancelled.length;
  });
  const activeStopTargets = (requestId: string) => sql<{
    id: string;
    memberId: string;
    name: string;
    environmentId: EnvironmentId;
    bindingId: string;
    agentId: string;
  }>`
    SELECT d.id,m.id AS memberId,m.name,m.environment_id AS environmentId,m.binding_id AS bindingId,m.agent_id AS agentId
    FROM collaboration_stops s JOIN collaboration_deliveries d ON d.id=s.delivery_id JOIN collaboration_members m ON m.id=d.member_id
    WHERE s.request_id=${requestId} AND d.state='sending'`;
  const finishStopped = Effect.fn("CollaborationStore.finishStopped")(function* (entry: {
    id: string;
    roomId: string;
    memberId: string;
    name: string;
    agent: CollaborationAgentRef;
    text?: string | undefined;
    activity?: ReadonlyArray<CollaborationWorkStep> | undefined;
  }) {
    yield* setDelivery(entry.id, "cancelled");
    yield* resetInactiveMembers(entry.roomId);
    if (entry.text?.trim() || entry.activity?.length)
      yield* addMessage({
        id: yield* collaborationId("bot-reply", entry.id),
        roomId: entry.roomId,
        author: { kind: "bot", memberId: entry.memberId, name: entry.name, agent: entry.agent },
        kind: "chat",
        text: entry.text ?? "",
        mentions: [],
        ...(entry.activity?.length && { activity: [...entry.activity] }),
      });
    yield* addMessage({
      id: yield* collaborationId("stopped", entry.id),
      roomId: entry.roomId,
      author: { kind: "system", name: entry.name },
      kind: "notice",
      text: "Stopped",
      mentions: [],
    });
  });
  const cancelWorkerDeliveries = Effect.fn("CollaborationStore.cancelWorkerDeliveries")(function* (
    roomId: string,
  ) {
    yield* sql`UPDATE collaboration_deliveries SET state='cancelled'
      WHERE state IN ('pending','sending') AND message_id IN (SELECT id FROM collaboration_messages WHERE room_id=${roomId} AND kind='worker-result')`;
    yield* resetInactiveMembers(roomId);
  });
  const recordSession = (memberId: string, sessionKey: string, sessionId: string | null) =>
    sql`UPDATE collaboration_members SET session_key=${sessionKey},session_id=${sessionId},state='ready' WHERE id=${memberId} AND removed_at IS NULL`;
  const setMemberState = (memberId: string, state: CollaborationMember["state"]) =>
    sql`UPDATE collaboration_members SET state=${state} WHERE id=${memberId} AND removed_at IS NULL`;
  const addProposal = Effect.fn("CollaborationStore.addProposal")(function* (input: {
    id: string;
    roomId: string;
    workerThreadId: ThreadId;
    memberId: string;
    memberName: string;
    instruction: string;
    automatic?: boolean;
  }) {
    yield* sql`INSERT INTO collaboration_proposals(id,room_id,worker_thread_id,member_id,member_name,instruction,state,created_at,automatic)
      VALUES(${input.id},${input.roomId},${input.workerThreadId},${input.memberId},${input.memberName},${input.instruction},'pending',${yield* Clock.currentTimeMillis},${Number(input.automatic ?? true)})
      ON CONFLICT(id) DO NOTHING`;
  });
  const automaticProposals = Effect.fn("CollaborationStore.automaticProposals")(function* () {
    return yield* sql<
      CollaborationProposal & { requestId: string | null }
    >`SELECT request_id AS requestId,id,room_id AS roomId,worker_thread_id AS workerThreadId,member_id AS memberId,
      member_name AS memberName,instruction,state,created_at AS createdAt,resolved_at AS resolvedAt,run_id AS runId,dispatched_instruction AS dispatchedInstruction,detail
      FROM collaboration_proposals WHERE (state='pending' AND automatic=1) OR (state='approved' AND run_id IS NULL AND request_id IS NOT NULL)
      ORDER BY created_at,id`;
  });
  const getProposal = Effect.fn("CollaborationStore.getProposal")(function* (
    roomId: string,
    proposalId: string,
  ) {
    const [row] = yield* sql<
      CollaborationProposal & { requestId: string | null; automatic: number }
    >`SELECT id,room_id AS roomId,worker_thread_id AS workerThreadId,member_id AS memberId,
      member_name AS memberName,instruction,state,created_at AS createdAt,resolved_at AS resolvedAt,run_id AS runId,dispatched_instruction AS dispatchedInstruction,detail,automatic,request_id AS requestId
      FROM collaboration_proposals WHERE room_id=${roomId} AND id=${proposalId}`;
    if (!row) return yield* collaborationFailure("missing", "Suggestion no longer exists.");
    return row;
  });
  const decide = (
    id: string,
    requestId: string,
    state: "approved" | "rejected",
    now: number,
    instruction?: string,
  ) =>
    sql`UPDATE collaboration_proposals SET state=${state},resolved_at=${now},request_id=${requestId},dispatched_instruction=${instruction ?? null} WHERE id=${id} AND state='pending'`;
  const recordDecisionResult = (id: string, runId: string | null, detail: string | null) =>
    sql`UPDATE collaboration_proposals SET state=${runId ? "approved" : "failed"},run_id=${runId},detail=${detail} WHERE id=${id} AND state='approved'`;
  const failProposal = Effect.fn("CollaborationStore.failProposal")(function* (
    id: string,
    detail: string,
  ) {
    yield* sql`UPDATE collaboration_proposals SET state='failed',resolved_at=${yield* Clock.currentTimeMillis},detail=${detail} WHERE id=${id} AND state='pending'`;
  });
  const linkedRooms = Effect.fn("CollaborationStore.linkedRooms")(function* (threadId?: ThreadId) {
    return yield* sql<{
      roomId: string;
      threadId: ThreadId;
    }>`SELECT id AS roomId,worker_thread_id AS threadId FROM collaboration_rooms WHERE archived=0 AND worker_thread_id IS NOT NULL AND ${threadId === undefined ? sql`1` : sql`worker_thread_id=${threadId}`}`;
  });
  return {
    sql,
    identity: collaborationId,
    changed,
    watch,
    watchRoom,
    setProgress,
    clearProgress,
    rooms,
    readRoom,
    snapshot,
    ensureRequest,
    recordRequest,
    createRoom,
    findWorkerRoomId,
    roomExists,
    titleEligible,
    renameRoom,
    promoteRoom,
    configure,
    upsertMember,
    touchRoom,
    updateMemberMode,
    removeMember,
    setArchived,
    setSettled,
    addMessage,
    enqueue,
    nextDelivery,
    getMessage,
    botHandoffBudget,
    memberSeenOrdinal,
    workerSupervisionBudget,
    proposalAuthorForRun,
    hasRecentWorkerReport,
    setDelivery,
    setDeliveryInput,
    deliveryIsSending,
    cancelWorkerDeliveries,
    captureStop,
    finishStopped,
    activeStopTargets,
    resetInactiveMembers,
    recordSession,
    setMemberState,
    addProposal,
    automaticProposals,
    getProposal,
    decide,
    recordDecisionResult,
    failProposal,
    linkedRooms,
  };
});

export class CollaborationStore extends Context.Service<
  CollaborationStore,
  Effect.Success<typeof make>
>()("bottega/bots/collaboration/store/CollaborationStore") {}
export const layer = Layer.effect(CollaborationStore, make);

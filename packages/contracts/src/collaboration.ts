import * as Schema from "effect/Schema";
import { EnvironmentId, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { OpenClawAgentRef, OpenClawMediaPart, ProjectBotSessionSidebar } from "./openClaw.ts";

const Id = TrimmedNonEmptyString.check(Schema.isMaxLength(256));
const Text = TrimmedNonEmptyString.check(Schema.isMaxLength(32_000));
const Title = TrimmedNonEmptyString.check(Schema.isMaxLength(200));
const Optional = Schema.optionalKey;
const NullableString = Schema.NullOr(Schema.String);
const At = Schema.Number;

export const CollaborationAgentRef = Schema.Struct({
  environmentId: EnvironmentId,
  ...OpenClawAgentRef.fields,
});
export type CollaborationAgentRef = typeof CollaborationAgentRef.Type;

export const CollaborationMemberMode = Schema.Literals(["mention", "follow", "silent", "paused"]);
export type CollaborationMemberMode = typeof CollaborationMemberMode.Type;

export const CollaborationMember = Schema.Struct({
  id: Id,
  agent: CollaborationAgentRef,
  name: Schema.String,
  mode: CollaborationMemberMode,
  sessionKey: NullableString,
  sessionId: NullableString,
  state: Schema.Literals(["ready", "offline", "unavailable", "running"]),
});
export type CollaborationMember = typeof CollaborationMember.Type;

export const CollaborationRoom = Schema.Struct({
  id: Id,
  title: Schema.String,
  projectId: Schema.NullOr(ProjectId),
  workerThreadId: Schema.NullOr(ThreadId),
  archived: Schema.Boolean,
  createdAt: At,
  updatedAt: At,
  members: Schema.Array(CollaborationMember),
  lastMessage: NullableString,
  sidebar: Optional(ProjectBotSessionSidebar),
});
export type CollaborationRoom = typeof CollaborationRoom.Type;

const CollaborationBotAuthor = Schema.Struct({
  kind: Schema.Literal("bot"),
  memberId: Id,
  agent: CollaborationAgentRef,
  name: Schema.String,
});
export const CollaborationAuthor = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("user"), name: Schema.String }),
  CollaborationBotAuthor,
  Schema.Struct({ kind: Schema.Literal("worker"), threadId: ThreadId, name: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("system"),
    name: Schema.String,
    severity: Optional(Schema.Literal("error")),
  }),
]);
export const CollaborationMessage = Schema.Struct({
  id: Id,
  roomId: Id,
  ordinal: Schema.Int,
  at: At,
  author: CollaborationAuthor,
  kind: Schema.Literals(["chat", "worker-result", "notice"]),
  text: Schema.String,
  mentions: Schema.Array(Id),
  attachments: Optional(Schema.Array(OpenClawMediaPart)),
});
export type CollaborationMessage = typeof CollaborationMessage.Type;

export const CollaborationProposal = Schema.Struct({
  id: Id,
  roomId: Id,
  workerThreadId: ThreadId,
  memberId: Id,
  memberName: Schema.String,
  instruction: Schema.String,
  state: Schema.Literals(["pending", "approved", "rejected", "failed", "cancelled"]),
  createdAt: At,
  resolvedAt: Schema.NullOr(At),
  runId: NullableString,
  detail: NullableString,
});
export type CollaborationProposal = typeof CollaborationProposal.Type;

export const CollaborationDirectory = Schema.Struct({
  rooms: Schema.Array(CollaborationRoom),
  linkedEnvironmentIds: Optional(Schema.Array(EnvironmentId)),
  channel: Schema.Struct({
    state: Schema.Literals(["ready", "missing", "offline", "unsupported"]),
    detail: NullableString,
  }),
});
export type CollaborationDirectory = typeof CollaborationDirectory.Type;

export const CollaborationRoomInput = Schema.Struct({
  roomId: Id,
  before: Optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  limit: Optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
  live: Optional(Schema.Boolean),
});
export const CollaborationLiveReply = Schema.Struct({
  id: Id,
  author: CollaborationBotAuthor,
  text: Schema.String,
});
export type CollaborationLiveReply = typeof CollaborationLiveReply.Type;
export const CollaborationRoomSnapshot = Schema.Struct({
  room: CollaborationRoom,
  messages: Schema.Array(CollaborationMessage),
  proposals: Schema.Array(CollaborationProposal),
  earlier: Schema.NullOr(Schema.Int),
  liveReplies: Optional(Schema.Array(CollaborationLiveReply)),
});
export type CollaborationRoomSnapshot = typeof CollaborationRoomSnapshot.Type;
export const CollaborationRoomUpdate = Schema.Union([
  CollaborationRoomSnapshot,
  Schema.Struct({
    kind: Schema.Literal("progress"),
    liveReplies: Schema.Array(CollaborationLiveReply),
  }),
]);
export type CollaborationRoomUpdate = typeof CollaborationRoomUpdate.Type;

const Members = Schema.Array(CollaborationAgentRef).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(16),
);
const Request = { requestId: Id };
const RoomTarget = { roomId: Id };

export const CollaborationCommand = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("create"),
    ...Request,
    title: Title,
    projectId: Schema.NullOr(ProjectId),
    agents: Members,
  }),
  Schema.Struct({
    kind: Schema.Literal("attach"),
    ...Request,
    threadId: ThreadId,
    agents: Members,
    text: Optional(Text),
  }),
  Schema.Struct({
    kind: Schema.Literal("add"),
    ...RoomTarget,
    ...Request,
    agents: Members,
  }),
  Schema.Struct({
    kind: Schema.Literal("remove"),
    ...RoomTarget,
    memberId: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("mode"),
    ...RoomTarget,
    memberId: Id,
    mode: CollaborationMemberMode,
  }),
  Schema.Struct({ kind: Schema.Literal("rename"), ...RoomTarget, title: Title }),
  Schema.Struct({ kind: Schema.Literal("archive"), ...RoomTarget, archived: Schema.Boolean }),
  Schema.Struct({ kind: Schema.Literal("settle"), ...RoomTarget, settled: Schema.Boolean }),
  Schema.Struct({
    kind: Schema.Literal("send"),
    ...RoomTarget,
    ...Request,
    text: Text,
    mentions: Schema.Array(Id).check(Schema.isMaxLength(16)),
  }),
]);
export type CollaborationCommand = typeof CollaborationCommand.Type;

export const CollaborationReceipt = Schema.Struct({ roomId: Id });
export const CollaborationWorkerPost = Schema.Struct({
  ...Request,
  text: Text,
  mentions: Schema.Array(Id).check(Schema.isMaxLength(16)),
});
export type CollaborationWorkerPost = typeof CollaborationWorkerPost.Type;

// This command is an explicit interactive-client decision over one immutable proposal.
// It is deliberately not part of the agent/MCP messaging surface.
export const CollaborationDecision = Schema.Struct({
  ...RoomTarget,
  ...Request,
  proposalId: Id,
  workerThreadId: ThreadId,
  instruction: Text,
  decision: Schema.Literals(["approve", "reject"]),
});
export type CollaborationDecision = typeof CollaborationDecision.Type;

export const CollaborationDecisionReceipt = Schema.Struct({
  proposal: CollaborationProposal,
});

export class CollaborationError extends Schema.TaggedError<CollaborationError>()(
  "CollaborationError",
  {
    reason: Schema.Literals(["invalid", "missing", "forbidden", "conflict", "unavailable"]),
    message: Schema.String,
  },
) {}

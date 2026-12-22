import * as Schema from "effect/Schema";
import { EnvironmentId, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import {
  OpenClawApproval,
  OpenClawInputAttachments,
  OpenClawAgentRef,
  OpenClawMediaPart,
  OpenClawQuestion,
  ProjectBotSessionSidebar,
} from "./openClaw.ts";
import { ChatAttachment } from "./chatAttachment.ts";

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

export const CollaborationReplies = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["all", "mentions"]) }),
  Schema.Struct({ kind: Schema.Literal("lead"), agent: CollaborationAgentRef }),
]);
export type CollaborationReplies = typeof CollaborationReplies.Type;
export const CollaborationSettings = Schema.Struct({
  purpose: Schema.String.check(Schema.isMaxLength(500)),
  context: Schema.String.check(Schema.isMaxLength(2400)),
  replies: CollaborationReplies,
  autoDispatch: Schema.Boolean,
});
export type CollaborationSettings = typeof CollaborationSettings.Type;
export const defaultCollaborationSettings: CollaborationSettings = {
  purpose: "",
  context: "",
  replies: { kind: "mentions" },
  autoDispatch: true,
};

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
  settings: Optional(CollaborationSettings),
  settingsVersion: Optional(Schema.Int),
});
export type CollaborationRoom = typeof CollaborationRoom.Type;

export function collaborationRecipients(
  room: Pick<CollaborationRoom, "members" | "settings">,
  mentions: readonly string[],
  useRoomDefault = true,
  authorId?: string,
) {
  const targets = new Set(mentions);
  const replies = room.settings?.replies;
  const active = room.members.filter(
    (member) => member.mode !== "paused" && member.id !== authorId,
  );
  if (!useRoomDefault) {
    return active.filter((member) => targets.has(member.id)).map((member) => member.id);
  }
  const primary = active.filter((member) => {
    if (targets.size > 0) return targets.has(member.id);
    if (member.mode === "silent") return false;
    if (replies?.kind === "all") return true;
    if (replies?.kind === "lead") {
      return (
        member.agent.environmentId === replies.agent.environmentId &&
        member.agent.bindingId === replies.agent.bindingId &&
        member.agent.agentId === replies.agent.agentId
      );
    }
    return false;
  });
  const primarySet = new Set(primary.map((member) => member.id));
  const followers = active.filter(
    (member) => member.mode === "follow" && !primarySet.has(member.id),
  );
  return [...primary, ...followers].map((member) => member.id);
}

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
export const CollaborationWorkStep = Schema.Struct({
  id: Id,
  at: Optional(At),
  kind: Schema.Literals(["reasoning", "commentary", "tool"]),
  text: Schema.String.check(Schema.isMaxLength(8192)),
  title: Optional(Schema.String.check(Schema.isMaxLength(512))),
  status: Optional(Schema.Literals(["running", "completed", "failed", "blocked", "skipped"])),
  command: Optional(Schema.String.check(Schema.isMaxLength(4096))),
  filePath: Optional(Schema.String.check(Schema.isMaxLength(1024))),
  exitCode: Optional(Schema.Int),
  childSessionKey: Optional(Schema.String.check(Schema.isMaxLength(1024))),
});
export type CollaborationWorkStep = typeof CollaborationWorkStep.Type;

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
  uploads: Optional(Schema.Array(ChatAttachment)),
  replyToId: Optional(Id),
  activity: Optional(Schema.Array(CollaborationWorkStep).check(Schema.isMaxLength(128))),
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
  dispatchedInstruction: Optional(NullableString),
});
export type CollaborationProposal = typeof CollaborationProposal.Type;

export const CollaborationDirectory = Schema.Struct({
  rooms: Schema.Array(CollaborationRoom),
  roomControls: Optional(Schema.Boolean),
  linkedEnvironmentIds: Optional(Schema.Array(EnvironmentId)),
  channel: Schema.Struct({
    state: Schema.Literals(["ready", "missing", "offline", "unsupported"]),
    agentTools: Optional(Schema.Boolean),
    uploads: Optional(Schema.Boolean),
    stop: Optional(Schema.Boolean),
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
  sessionId: Optional(NullableString),
  startedAt: Optional(Schema.Number),
  activityAt: Optional(Schema.Number),
  tool: Optional(Schema.String),
  thinking: Optional(Schema.String.check(Schema.isMaxLength(4096))),
  thinkingEndedAt: Optional(Schema.Number),
  activity: Optional(Schema.Array(CollaborationWorkStep).check(Schema.isMaxLength(128))),
  questions: Optional(Schema.Array(OpenClawQuestion)),
  approvals: Optional(Schema.Array(OpenClawApproval)),
  canStop: Optional(Schema.Boolean),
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
    autoTitle: Optional(Schema.Boolean),
    projectId: Schema.NullOr(ProjectId),
    agents: Members,
    settings: Optional(CollaborationSettings),
  }),
  Schema.Struct({
    kind: Schema.Literal("attach"),
    ...Request,
    threadId: ThreadId,
    agents: Members,
    text: Optional(Text),
    attachments: Optional(OpenClawInputAttachments),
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
  Schema.Struct({ kind: Schema.Literal("regenerateTitle"), ...RoomTarget }),
  Schema.Struct({ kind: Schema.Literal("promote"), ...RoomTarget }),
  Schema.Struct({
    kind: Schema.Literal("configure"),
    ...RoomTarget,
    ...Request,
    settings: CollaborationSettings,
    expectedVersion: Schema.Int,
  }),
  Schema.Struct({
    kind: Schema.Literal("stop"),
    ...RoomTarget,
    ...Request,
    memberId: Optional(Id),
  }),
  Schema.Struct({ kind: Schema.Literal("archive"), ...RoomTarget, archived: Schema.Boolean }),
  Schema.Struct({ kind: Schema.Literal("settle"), ...RoomTarget, settled: Schema.Boolean }),
  Schema.Struct({
    kind: Schema.Literal("send"),
    ...RoomTarget,
    ...Request,
    text: Schema.String.check(Schema.isMaxLength(32_000)),
    attachments: Optional(OpenClawInputAttachments),
    replyToId: Optional(Id),
    expectedSettingsVersion: Optional(Schema.Int),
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
  editedInstruction: Optional(Text),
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

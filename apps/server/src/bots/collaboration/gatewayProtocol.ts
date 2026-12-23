import {
  CollaborationWorkStep,
  OpenClawApproval,
  OpenClawMediaPart,
  OpenClawQuestion,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";

// OpenClaw accepts 25 MiB frames. Leave space for the room prompt and file metadata alongside base64.
export const ROOM_UPLOAD_CONTENT_LIMIT = 25 * 1024 * 1024 - 512 * 1024;
export const DiscussionCapability = Schema.Struct({
  version: Schema.Literal(1),
  policy: Schema.Literal("text-only"),
  agentTools: Schema.optionalKey(Schema.Literal(true)),
  uploads: Schema.optionalKey(Schema.Literal(true)),
  stop: Schema.optionalKey(Schema.Literal(true)),
});
export const DiscussionInput = Schema.Struct({
  deliveryId: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  roomId: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  agentId: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,63}$/)),
  title: Schema.String.check(Schema.isMaxLength(200)),
  text: Schema.String.check(Schema.isMaxLength(48_000)),
  workerLinked: Schema.Boolean,
  attachments: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        type: Schema.Literals(["image", "file"]),
        mimeType: Schema.String.check(Schema.isMaxLength(100)),
        fileName: Schema.String.check(Schema.isMaxLength(255)),
        content: Schema.String.check(Schema.isMaxLength(ROOM_UPLOAD_CONTENT_LIMIT)),
      }),
    ).check(Schema.isMaxLength(PROVIDER_SEND_TURN_MAX_ATTACHMENTS)),
  ),
});
export type DiscussionInput = typeof DiscussionInput.Type;
const ToolDiscussion = Schema.Struct({
  ...DiscussionInput.fields,
  policy: Schema.Literal("agent-tools"),
});
export const AgentRoomInput = Schema.Struct({
  ...ToolDiscussion.fields,
  cwd: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4096))),
});
export type AgentRoomInput = typeof AgentRoomInput.Type;
// A delivery already admitted by an older server must retain its text-only policy on retry.
const TextDiscussion = Schema.Struct({
  ...DiscussionInput.fields,
  policy: Schema.optionalKey(Schema.Literal("text-only")),
});
export const RoomDeliveryInput = Schema.Union([AgentRoomInput, TextDiscussion]);
export type RoomDeliveryInput = typeof RoomDeliveryInput.Type;
export const DiscussionResult = Schema.Struct({
  stopped: Schema.optionalKey(Schema.Boolean),
  silent: Schema.optionalKey(Schema.Boolean),
  policy: Schema.Literal("text-only"),
  agentId: Schema.String,
  sessionKey: Schema.String,
  sessionId: Schema.NullOr(Schema.String),
  text: Schema.String.check(Schema.isMaxLength(32_000)),
  proposal: Schema.NullOr(Schema.String.check(Schema.isMaxLength(16_000))),
  error: Schema.NullOr(Schema.String.check(Schema.isMaxLength(1000))),
  attachments: Schema.optionalKey(Schema.Array(OpenClawMediaPart).check(Schema.isMaxLength(32))),
});
export type DiscussionResult = typeof DiscussionResult.Type;
export const RoomDeliveryResult = Schema.Union([
  DiscussionResult,
  Schema.Struct({
    ...DiscussionResult.fields,
    policy: Schema.Literal("agent-tools"),
    activity: Schema.optionalKey(
      Schema.Array(CollaborationWorkStep).check(Schema.isMaxLength(128)),
    ),
  }),
]);
export type RoomDeliveryResult = typeof RoomDeliveryResult.Type;
export const DiscussionPeerRoster = Schema.Struct({
  agentTools: Schema.optionalKey(Schema.Boolean),
  uploads: Schema.optionalKey(Schema.Boolean),
  stop: Schema.optionalKey(Schema.Boolean),
  bindingId: Schema.String,
  agents: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
});
export const DiscussionPeerInput = Schema.Struct({
  bindingId: Schema.String,
  discussion: Schema.Union([ToolDiscussion, TextDiscussion]),
});

export const DiscussionProgressTarget = Schema.Struct({
  deliveryId: DiscussionInput.fields.deliveryId,
  roomId: DiscussionInput.fields.roomId,
  agentId: DiscussionInput.fields.agentId,
});
export type DiscussionProgressTarget = typeof DiscussionProgressTarget.Type;
export const DiscussionProgress = Schema.NullOr(
  Schema.Struct({
    ...DiscussionProgressTarget.fields,
    text: Schema.String.check(Schema.isMaxLength(32_000)),
    sessionId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    startedAt: Schema.optionalKey(Schema.Number),
    activityAt: Schema.optionalKey(Schema.Number),
    tool: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128))),
    thinking: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4096))),
    thinkingEndedAt: Schema.optionalKey(Schema.Number),
    activity: Schema.optionalKey(
      Schema.Array(CollaborationWorkStep).check(Schema.isMaxLength(128)),
    ),
    questions: Schema.optionalKey(Schema.Array(OpenClawQuestion)),
    approvals: Schema.optionalKey(Schema.Array(OpenClawApproval)),
    canStop: Schema.optionalKey(Schema.Boolean),
  }),
);
export type DiscussionProgress = typeof DiscussionProgress.Type;
export const DiscussionPeerProgress = Schema.Struct({
  bindingId: Schema.String,
  target: DiscussionProgressTarget,
});
export const DiscussionPeerProgressResult = Schema.Struct({ progress: DiscussionProgress });

export const DiscussionStopReceipt = Schema.Struct({
  stopped: Schema.Boolean,
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(32000))),
});

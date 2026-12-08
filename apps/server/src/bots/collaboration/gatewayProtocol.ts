import { OpenClawMediaPart } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export const DiscussionCapability = Schema.Struct({
  version: Schema.Literal(1),
  policy: Schema.Literal("text-only"),
  agentTools: Schema.optionalKey(Schema.Literal(true)),
});
export const DiscussionInput = Schema.Struct({
  deliveryId: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  roomId: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  agentId: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,63}$/)),
  title: Schema.String.check(Schema.isMaxLength(200)),
  text: Schema.String.check(Schema.isMaxLength(48_000)),
  workerLinked: Schema.Boolean,
});
export type DiscussionInput = typeof DiscussionInput.Type;
export const AgentRoomInput = Schema.Struct({
  ...DiscussionInput.fields,
  workerLinked: Schema.Literal(false),
  policy: Schema.Literal("agent-tools"),
});
export type AgentRoomInput = typeof AgentRoomInput.Type;
// A delivery already admitted by an older server must retain its text-only policy on retry.
export const RoomDeliveryInput = Schema.Union([
  AgentRoomInput,
  Schema.Struct({
    ...DiscussionInput.fields,
    policy: Schema.optionalKey(Schema.Literal("text-only")),
  }),
]);
export type RoomDeliveryInput = typeof RoomDeliveryInput.Type;
export const DiscussionResult = Schema.Struct({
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
    proposal: Schema.Null,
  }),
]);
export type RoomDeliveryResult = typeof RoomDeliveryResult.Type;
export const DiscussionPeerRoster = Schema.Struct({
  bindingId: Schema.String,
  agents: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
});
export const DiscussionPeerInput = Schema.Struct({
  bindingId: Schema.String,
  discussion: DiscussionInput,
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
  }),
);
export type DiscussionProgress = typeof DiscussionProgress.Type;
export const DiscussionPeerProgress = Schema.Struct({
  bindingId: Schema.String,
  target: DiscussionProgressTarget,
});
export const DiscussionPeerProgressResult = Schema.Struct({ progress: DiscussionProgress });

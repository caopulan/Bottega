import * as Schema from "effect/Schema";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import {
  EnvironmentId,
  OpenClawAgent,
  OpenClawAgentRef,
  OpenClawAssign,
  OpenClawBotOrigin,
  OpenClawInstruction,
  OpenClawAssignments,
  OpenClawNotificationStatus,
  OpenClawNotifyReceipt,
  OpenClawPeerAssistants,
  type OpenClawPeerNotifyInput,
  OpenClawPeerNotifyInput as OpenClawPeerNotifyInputSchema,
  type OpenClawPeerSessionsInput,
  OpenClawPeerSessionsInput as OpenClawPeerSessionsInputSchema,
  OpenClawPeerSessionsResult,
  OpenClawReceipt,
  OpenClawSessionRef,
  OpenClawVisibleSession,
  CollaborationRoomSnapshot,
  CollaborationWorkerPost,
  CollaborationReceipt,
  type OrchestrationV2LinkedSender,
  OrchestratorMcpFailure,
} from "@renaissancemind/contracts";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import type { OpenClawBots } from "../../../bots/openclaw/service.ts";
import type { CollaborationService } from "../../../bots/collaboration/service.ts";
import {
  DiscussionPeerInput,
  DiscussionPeerProgress,
  DiscussionPeerProgressResult,
  DiscussionStopReceipt,
  DiscussionPeerRoster,
  RoomDeliveryResult,
} from "../../../bots/collaboration/gatewayProtocol.ts";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
export type ProjectOpenClaw = Pick<
  OpenClawBots["Service"],
  | "directory"
  | "assign"
  | "source"
  | "notifySession"
  | "visibleSessions"
  | "recordThreadOrigin"
  | "getThreadOrigin"
>;
export class OpenClawRuntime extends Context.Reference<ProjectOpenClaw | null>(
  "bottega/mcp/OpenClawRuntime",
  { defaultValue: () => null },
) {}
export interface OpenClawPeerGatewayService {
  readonly listFullAccessPeers: Effect.Effect<ReadonlyArray<EnvironmentId>, OrchestratorMcpFailure>;
  readonly assistants: (
    environmentId: EnvironmentId,
  ) => Effect.Effect<OpenClawPeerAssistants, OrchestratorMcpFailure>;
  readonly sessions: (
    environmentId: EnvironmentId,
    input: OpenClawPeerSessionsInput,
  ) => Effect.Effect<OpenClawPeerSessionsResult, OrchestratorMcpFailure>;
  readonly notify: (
    environmentId: EnvironmentId,
    sender: OrchestrationV2LinkedSender,
    input: OpenClawPeerNotifyInput,
  ) => Effect.Effect<OpenClawNotifyReceipt, OrchestratorMcpFailure>;
}
export class OpenClawPeerGateway extends Context.Reference<OpenClawPeerGatewayService | null>(
  "bottega/mcp/OpenClawPeerGateway",
  { defaultValue: () => null },
) {}
export class CollaborationRuntime extends Context.Reference<Pick<
  CollaborationService["Service"],
  "readForWorker" | "postFromWorker" | "deliverThreadReport"
> | null>("bottega/mcp/CollaborationRuntime", { defaultValue: () => null }) {}
export class CollaborationPeerRuntime extends Context.Reference<Pick<
  OpenClawBots["Service"],
  | "directory"
  | "discuss"
  | "chatInRoom"
  | "discussionProgress"
  | "stopDiscussion"
  | "collaborationStatus"
> | null>("bottega/mcp/CollaborationPeerRuntime", { defaultValue: () => null }) {}
const peerCollaborationDependencies = [
  McpInvocationContext.McpInvocationContext,
  Threads.ThreadManagementService,
  CollaborationPeerRuntime,
];
const CollaborationPeerRosterTool = Tool.make("bottega_collaboration_peer_roster", {
  description:
    "Return the native OpenClaw Agent roster for an authenticated linked environment's collaboration chat.",
  parameters: Schema.Struct({ query: Schema.optionalKey(Schema.String) }),
  success: DiscussionPeerRoster,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerCollaborationDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);
const CollaborationPeerDiscussTool = Tool.make("bottega_collaboration_peer_discuss", {
  description:
    "Deliver a tool-disabled discussion message from an authenticated linked Bottega environment. Returns native discussion text and an optional unapproved suggestion; cannot execute Worker instructions.",
  parameters: DiscussionPeerInput,
  success: RoomDeliveryResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerCollaborationDependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);
const CollaborationPeerStopTool = Tool.make("bottega_collaboration_peer_stop", {
  description: "Stop the originating linked environment’s exact active OpenClaw room delivery.",
  parameters: DiscussionPeerProgress,
  success: DiscussionStopReceipt,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerCollaborationDependencies,
}).annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);
const CollaborationPeerProgressTool = Tool.make("bottega_collaboration_peer_progress", {
  description:
    "Read the provisional reply of a discussion delivery admitted by this linked environment.",
  parameters: DiscussionPeerProgress,
  success: DiscussionPeerProgressResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerCollaborationDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);
const collaborationDependencies = [
  McpInvocationContext.McpInvocationContext,
  Threads.ThreadManagementService,
  CollaborationRuntime,
];
const CollaborationReadTool = Tool.make("bottega_collaboration_read", {
  description:
    "Read the collaboration chat attached to this Worker, including participants, recent messages and proposed instructions. The chat is null if none is attached. Starts no work.",
  parameters: Schema.Struct({
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  }),
  success: Schema.Struct({
    chat: Schema.NullOr(CollaborationRoomSnapshot),
    link: Schema.NullOr(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: collaborationDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const CollaborationPostTool = Tool.make("bottega_collaboration_post", {
  description:
    "Post a message to this Worker's existing collaboration chat. Mention participant IDs from bottega_collaboration_read for tool-disabled discussion. This does not start or approve a Worker turn.",
  parameters: CollaborationWorkerPost,
  success: Schema.Struct({ ...CollaborationReceipt.fields, link: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: collaborationDependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const openClawDependencies = [
  McpInvocationContext.McpInvocationContext,
  Threads.ThreadManagementService,
  OpenClawRuntime,
  OpenClawPeerGateway,
  CollaborationRuntime,
];

const peerOpenClawDependencies = [
  McpInvocationContext.McpInvocationContext,
  Threads.ThreadManagementService,
  OpenClawRuntime,
];

const OpenClawPeerAssistantsTool = Tool.make("bottega_openclaw_peer_assistants", {
  description:
    "Return the connected OpenClaw Gateway assistant roster for an authenticated full-access linked environment.",
  parameters: Schema.Struct({ query: Schema.optionalKey(Schema.String) }),
  success: OpenClawPeerAssistants,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerOpenClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);

const OpenClawPeerSessionsTool = Tool.make("bottega_openclaw_peer_sessions", {
  description:
    "List visible OpenClaw sessions on this Gateway for an authenticated full-access linked environment.",
  parameters: OpenClawPeerSessionsInputSchema,
  success: OpenClawPeerSessionsResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerOpenClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);

const OpenClawPeerNotifyTool = Tool.make("bottega_openclaw_peer_notify", {
  description:
    "Deliver a thread notification from an authenticated full-access linked environment to an OpenClaw bot session on this Gateway.",
  parameters: OpenClawPeerNotifyInputSchema,
  success: OpenClawNotifyReceipt,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerOpenClawDependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);

const openClawSourceFields = OpenClawAssignments.fields.items.value.fields;
const OpenClawAssistantsTool = Tool.make("bottega_openclaw_assistants", {
  description:
    "List the assistants on this project's connected OpenClaw Gateway before an explicit assignment. Filter by name or id with query.",
  parameters: Schema.Struct({
    query: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
  }),
  success: Schema.Struct({
    environmentId: EnvironmentId,
    bindingId: OpenClawAgentRef.fields.bindingId,
    agents: Schema.Array(Schema.Struct({ ...OpenClawAgent.fields, link: Schema.String })),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const OpenClawAssignTool = Tool.make("bottega_openclaw_assign", {
  description:
    "Assign explicitly requested work to a listed OpenClaw assistant from this project thread. Reuse the same bindingId and requestId when retrying.",
  parameters: Schema.Struct({
    ...OpenClawAgentRef.fields,
    instruction: OpenClawInstruction,
    requestId: OpenClawAssign.fields.requestId,
  }),
  success: Schema.Struct({ runId: OpenClawReceipt.fields.runId, link: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const OpenClawResultsTool = Tool.make("bottega_openclaw_results", {
  description:
    "Read this project thread's recent OpenClaw assignments, status and result previews. Pass an assignment id for a longer preview.",
  parameters: Schema.Struct({ id: Schema.optionalKey(openClawSourceFields.id) }),
  success: Schema.Struct({
    items: Schema.Array(
      Schema.Struct({
        id: openClawSourceFields.id,
        agentId: openClawSourceFields.agentId,
        title: openClawSourceFields.title,
        status: openClawSourceFields.status,
        preview: openClawSourceFields.preview,
        runId: openClawSourceFields.runId,
        link: Schema.String,
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const OpenClawSessionsTool = Tool.make("bottega_openclaw_sessions", {
  description:
    "List visible OpenClaw sessions (main, chats, project sessions and rooms) and this thread's origin. Use before bottega_openclaw_notify when targeting a specific session. In replies use the returned link verbatim, including for another machine.",
  parameters: Schema.Struct({
    agentId: Schema.optionalKey(OpenClawAgentRef.fields.agentId).annotate({
      description:
        "OpenClaw assistant id from bottega_openclaw_assistants. Omit to list the originating assistant's sessions or all assistants' visible sessions.",
    }),
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 }))),
  }),
  success: Schema.Struct({
    environmentId: EnvironmentId,
    bindingId: OpenClawAgentRef.fields.bindingId,
    origin: Schema.NullOr(Schema.Struct({ ...OpenClawBotOrigin.fields, link: Schema.String })),
    sessions: Schema.Array(
      Schema.Struct({ ...OpenClawVisibleSession.fields, link: Schema.String }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const OpenClawNotifyTool = Tool.make("bottega_openclaw_notify", {
  description:
    "Send a status or completion report from this project thread to OpenClaw. Omit agentId and sessionKey to reply to the session that started or messaged this thread (or the default bot's main session); pass agentId (and optional sessionKey from bottega_openclaw_sessions) to target another session. Reuse requestId on retry. Refer to the destination by its returned link verbatim.",
  parameters: Schema.Struct({
    message: OpenClawInstruction.annotate({
      description: "Clear report of the result, blocker, or action needed.",
    }),
    status: OpenClawNotificationStatus.annotate({
      description: "completed, blocked, failed, needs_user, update, or test.",
    }),
    agentId: Schema.optionalKey(OpenClawAgentRef.fields.agentId).annotate({
      description:
        "Target OpenClaw assistant id. Omit with sessionKey to use this thread's originating session or the default bot.",
    }),
    sessionKey: Schema.optionalKey(OpenClawSessionRef.fields.sessionKey).annotate({
      description:
        "Target OpenClaw sessionKey (from bottega_openclaw_sessions). Omit for this thread's originating session or the assistant's main session.",
    }),
    requestId: Schema.optionalKey(OpenClawAssign.fields.requestId).annotate({
      description: "Optional idempotency key to reuse when retrying.",
    }),
  }),
  success: Schema.Struct({
    ...OpenClawNotifyReceipt.fields,
    environmentId: EnvironmentId,
    link: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const BotToolkit = Toolkit.make(
  OpenClawAssistantsTool,
  OpenClawAssignTool,
  OpenClawResultsTool,
  OpenClawSessionsTool,
  OpenClawNotifyTool,
  OpenClawPeerAssistantsTool,
  OpenClawPeerSessionsTool,
  OpenClawPeerNotifyTool,
  CollaborationReadTool,
  CollaborationPostTool,
  CollaborationPeerRosterTool,
  CollaborationPeerDiscussTool,
  CollaborationPeerProgressTool,
  CollaborationPeerStopTool,
);

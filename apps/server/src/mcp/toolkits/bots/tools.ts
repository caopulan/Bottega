import * as Schema from "effect/Schema";
import * as Context from "effect/Context";
import {
  OpenClawAgent,
  OpenClawAgentRef,
  OpenClawAssign,
  OpenClawInstruction,
  OpenClawAssignments,
  OpenClawReceipt,
  CollaborationRoomSnapshot,
  CollaborationWorkerPost,
  CollaborationReceipt,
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
  DiscussionResult,
} from "../../../bots/collaboration/gatewayProtocol.ts";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
export type ProjectOpenClaw = Pick<OpenClawBots["Service"], "directory" | "assign" | "source">;
export class OpenClawRuntime extends Context.Reference<ProjectOpenClaw | null>(
  "bottega/mcp/OpenClawRuntime",
  { defaultValue: () => null },
) {}
export class CollaborationRuntime extends Context.Reference<Pick<
  CollaborationService["Service"],
  "readForWorker" | "postFromWorker"
> | null>("bottega/mcp/CollaborationRuntime", { defaultValue: () => null }) {}
export class CollaborationPeerRuntime extends Context.Reference<Pick<
  OpenClawBots["Service"],
  "directory" | "discuss" | "discussionProgress" | "stopDiscussion" | "collaborationStatus"
> | null>("bottega/mcp/CollaborationPeerRuntime", { defaultValue: () => null }) {}
const peerCollaborationDependencies = [
  McpInvocationContext.McpInvocationContext,
  Threads.ThreadManagementService,
  CollaborationPeerRuntime,
];
const CollaborationPeerRosterTool = Tool.make("t3_collaboration_peer_roster", {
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
const CollaborationPeerDiscussTool = Tool.make("t3_collaboration_peer_discuss", {
  description:
    "Deliver a tool-disabled discussion message from an authenticated linked Bottega environment. Returns native discussion text and an optional unapproved suggestion; cannot execute Worker instructions.",
  parameters: DiscussionPeerInput,
  success: DiscussionResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerCollaborationDependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);
const CollaborationPeerStopTool = Tool.make("t3_collaboration_peer_stop", {
  description: "Stop the originating linked environment’s exact active OpenClaw room delivery.",
  parameters: DiscussionPeerProgress,
  success: DiscussionStopReceipt,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: peerCollaborationDependencies,
}).annotate(McpSchema.EnabledWhen, McpInvocationContext.linkedCallersOnly);
const CollaborationPeerProgressTool = Tool.make("t3_collaboration_peer_progress", {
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
const CollaborationReadTool = Tool.make("t3_collaboration_read", {
  description:
    "Read the collaboration chat attached to this Worker, including participants, recent messages and proposed instructions. The chat is null if none is attached. Starts no work.",
  parameters: Schema.Struct({
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  }),
  success: Schema.Struct({ chat: Schema.NullOr(CollaborationRoomSnapshot) }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: collaborationDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const CollaborationPostTool = Tool.make("t3_collaboration_post", {
  description:
    "Post a message to this Worker's existing collaboration chat. Mention participant IDs from t3_collaboration_read for tool-disabled discussion. This does not start or approve a Worker turn.",
  parameters: CollaborationWorkerPost,
  success: CollaborationReceipt,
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
];

const openClawSourceFields = OpenClawAssignments.fields.items.value.fields;
const OpenClawAssistantsTool = Tool.make("t3_openclaw_assistants", {
  description:
    "List the assistants on this project's connected OpenClaw Gateway before an explicit assignment. Filter by name or id with query.",
  parameters: Schema.Struct({
    query: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
  }),
  success: Schema.Struct({
    bindingId: OpenClawAgentRef.fields.bindingId,
    agents: Schema.Array(OpenClawAgent),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const OpenClawAssignTool = Tool.make("t3_openclaw_assign", {
  description:
    "Assign explicitly requested work to a listed OpenClaw assistant from this project thread. Reuse the same bindingId and requestId when retrying.",
  parameters: Schema.Struct({
    ...OpenClawAgentRef.fields,
    instruction: OpenClawInstruction,
    requestId: OpenClawAssign.fields.requestId,
  }),
  success: Schema.Struct({ runId: OpenClawReceipt.fields.runId }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const OpenClawResultsTool = Tool.make("t3_openclaw_results", {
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
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: openClawDependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
export const BotToolkit = Toolkit.make(
  OpenClawAssistantsTool,
  OpenClawAssignTool,
  OpenClawResultsTool,
  CollaborationReadTool,
  CollaborationPostTool,
  CollaborationPeerRosterTool,
  CollaborationPeerDiscussTool,
  CollaborationPeerProgressTool,
  CollaborationPeerStopTool,
);

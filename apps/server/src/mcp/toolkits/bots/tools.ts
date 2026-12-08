import * as Schema from "effect/Schema";
import * as Context from "effect/Context";
import {
  BotReportInput,
  BotEditMemoryInput,
  BotSearchMemoryInput,
  BotSearchMemoryResult,
  BotReadTopicInput,
  BotReadTopicResult,
  BotSuggestMemoryInput,
  BotDirectoryInput,
  BotDirectory,
  BotSubmitInput,
  BotWorkSummary,
  BotWorkList,
  BotAppList,
  BotAppCall,
  BotAppCallResult,
  BotAppId,
  ChatFileAttachment,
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
import type { BotService } from "../../../bots/BotService.ts";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
export class BotRuntime extends Context.Reference<BotService["Service"] | null>(
  "bottega/mcp/BotRuntime",
  { defaultValue: () => null },
) {}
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
  parameters: Schema.Struct({ query: BotDirectoryInput.fields.query }),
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
const dependencies = [
  McpInvocationContext.McpInvocationContext,
  Threads.ThreadManagementService,
  BotRuntime,
];
const BotListTool = Tool.make("t3_bot_list", {
  description: "List bots available for this project. Use a returned id to assign work.",
  parameters: BotDirectoryInput,
  success: BotDirectory,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
}).annotate(Tool.Readonly, true);
const BotSubmitTool = Tool.make("t3_bot_submit", {
  description:
    "Assign work to a bot in this project. From its home chat, choose one of that bot's bound projects. Reuse requestId on retry. Only the instruction and selected attachments reach the bot.",
  parameters: Schema.Struct({
    botId: BotSubmitInput.fields.botId,
    projectId: BotSubmitInput.fields.projectId,
    requestId: BotSubmitInput.fields.requestId,
    instruction: BotSubmitInput.fields.instruction,
    completion: BotSubmitInput.fields.completion,
    isolated: BotSubmitInput.fields.isolated,
    attachments: Schema.optional(
      Schema.Array(
        Schema.Struct({
          type: Schema.Literals(["image", "file"]),
          id: ChatFileAttachment.fields.id,
          name: ChatFileAttachment.fields.name,
          mimeType: ChatFileAttachment.fields.mimeType,
          sizeBytes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
        }),
      ).check(Schema.isMaxLength(30)),
    ),
  }),
  success: Schema.Struct({
    id: BotWorkSummary.fields.id,
    botId: BotWorkSummary.fields.botId,
    projectId: BotWorkSummary.fields.projectId,
    state: BotWorkSummary.fields.state,
    threadId: BotWorkSummary.fields.threadId,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const Handoff = Tool.make("t3_bot_handoff", {
  description:
    "Explicitly hand a task from this bot to a different bot bound to the same project. Pass only the task and context needed for it. Use a stable requestId. Mentioning a bot does not hand off work.",
  parameters: Schema.Struct({
    botId: BotSubmitInput.fields.botId,
    projectId: BotSubmitInput.fields.projectId,
    requestId: BotSubmitInput.fields.requestId,
    instruction: BotSubmitInput.fields.instruction,
    completion: BotSubmitInput.fields.completion,
    isolated: BotSubmitInput.fields.isolated,
  }),
  success: BotWorkSummary,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const HandoffStatus = Tool.make("t3_bot_handoff_status", {
  description:
    "Read the current thread's outgoing work receipts, progress and result previews. No new run is started.",
  parameters: Schema.Struct({ itemId: Schema.optionalKey(BotWorkSummary.fields.id) }),
  success: BotWorkList,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const Report = Tool.make("t3_bot_report", {
  description:
    "Record the result or waiting reason for your current bot work item. Supply a stable requestId. The service checks which item owns your thread.",
  parameters: BotReportInput,
  success: Schema.Void,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const SuggestMemory = Tool.make("t3_bot_suggest_memory", {
  description:
    "Save replacement Markdown directly to the current project notes or shared notes in Home chat. Reuse requestId on retry.",
  parameters: BotSuggestMemoryInput,
  success: Schema.String,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const EditMemory = Tool.make("t3_bot_edit_memory", {
  description:
    "Save a durable fact directly. Use user for owner preferences in Home, memory for current-scope facts, or topic with a Markdown filename. Add one line, or use a line ID from read_memory entries to patch, remove or forget it.",
  parameters: BotEditMemoryInput,
  success: Schema.Int,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
}).annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const SearchMemory = Tool.make("t3_bot_search_memory", {
  description:
    "Search this bot’s shared memory and current project for past facts, topics, journal entries, archives, work items and thread summaries. Results include sources. Use a short literal query or continue with offset.",
  parameters: BotSearchMemoryInput,
  success: BotSearchMemoryResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const ReadMemory = Tool.make("t3_bot_read_memory", {
  description:
    "Read shared or current-project bot memory. Select user, memory, journal (optionally month), archive, history, identity, soul or recent_activity. Set entries to browse lines with IDs for editing. Omit document and topic to list topics, or pass topic to read one.",
  parameters: BotReadTopicInput,
  success: BotReadTopicResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const AppTools = Tool.make("t3_bot_app_tools", {
  description:
    "List the current bot's bound external apps and their discovered tools. Read-only scope denies changes.",
  parameters: Schema.Struct({ appId: Schema.optionalKey(BotAppId) }),
  success: BotAppList,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const AppCall = Tool.make("t3_bot_app_call", {
  description:
    "Call a discovered tool of this bot's bound app. Use a stable requestId. Non-read-only tools require a write binding and explicit user approval in the bot's Connectors panel. A pending result has not performed the action; check its status instead of retrying with a new ID.",
  parameters: BotAppCall,
  success: BotAppCallResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const AppStatus = Tool.make("t3_bot_app_status", {
  description: "Read the status and result of this thread's prior external app request by ID.",
  parameters: Schema.Struct({ id: Schema.String }),
  success: BotAppCallResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
export const BotToolkit = Toolkit.make(
  BotListTool,
  OpenClawAssistantsTool,
  OpenClawAssignTool,
  OpenClawResultsTool,
  CollaborationReadTool,
  CollaborationPostTool,
  CollaborationPeerRosterTool,
  CollaborationPeerDiscussTool,
  CollaborationPeerProgressTool,
  CollaborationPeerStopTool,
  BotSubmitTool,
  Handoff,
  HandoffStatus,
  AppTools,
  AppCall,
  AppStatus,
  Report,
  SuggestMemory,
  EditMemory,
  SearchMemory,
  ReadMemory,
);

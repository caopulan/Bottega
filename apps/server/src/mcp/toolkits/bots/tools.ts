import * as Schema from "effect/Schema";
import * as Context from "effect/Context";
import {
  BotReportInput,
  BotReadTopicInput,
  BotReadTopicResult,
  BotSuggestMemoryInput,
  BotDirectoryInput,
  BotDirectory,
  BotSubmitInput,
  BotWorkSummary,
  ChatFileAttachment,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import type { BotService } from "../../../bots/BotService.ts";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
export class BotRuntime extends Context.Reference<BotService["Service"] | null>(
  "t3/mcp/BotRuntime",
  { defaultValue: () => null },
) {}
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
    "Suggest replacement Markdown for the current bot's project notes. Home chat suggests shared notes. A person reviews the change before it takes effect.",
  parameters: BotSuggestMemoryInput,
  success: Schema.String,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const ReadMemory = Tool.make("t3_bot_read_memory", {
  description:
    "Read this bot's shared or current-project Markdown memory. Omit topic to list names. Supply a topic path to read its text; continue with after or offset when returned.",
  parameters: BotReadTopicInput,
  success: BotReadTopicResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Readonly, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
export const BotToolkit = Toolkit.make(
  BotListTool,
  BotSubmitTool,
  Report,
  SuggestMemory,
  ReadMemory,
);

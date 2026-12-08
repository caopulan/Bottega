import {
  OrchestratorMcpFailure,
  ThreadId,
  TrimmedNonEmptyString,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as PrivatePushService from "../../../privatePush/PrivatePushService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const SendNotificationTool = Tool.make("send_notification", {
  description:
    "Send a private iOS push notification. Do NOT call this tool by default. Only call it when the user explicitly asks to be notified or alerted (for example, 'notify me when done' or 'send me a notification if the build fails'). Routine progress, normal completions and approvals are handled automatically.",
  parameters: Schema.Struct({
    title: TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
    body: TrimmedNonEmptyString.check(Schema.isMaxLength(300)),
    threadId: Schema.optionalKey(ThreadId),
  }),
  success: Schema.Struct({
    queued: Schema.Number,
    status: Schema.Literals([
      "queued",
      "disabled",
      "not_configured",
      "no_devices",
      "rate_limited",
      "thread_not_found",
    ]),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    PrivatePushService.AgentNotificationSender,
    ThreadManagementService.ThreadManagementService,
  ],
})
  .annotate(Tool.Title, "Send a notification")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const NotificationToolkit = Toolkit.make(SendNotificationTool);

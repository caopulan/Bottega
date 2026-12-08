import { OrchestratorMcpFailure } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";

import * as PrivatePushService from "../../../privatePush/PrivatePushService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readCaller, unavailable } from "../../threadAccess.ts";
import { NotificationToolkit } from "./notificationTools.ts";

const handlers = {
  send_notification: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope } = yield* readCaller();
      if (!scope.thread) return yield* unavailable();
      const push = yield* PrivatePushService.AgentNotificationSender;
      return yield* push
        .sendNotification({ ...input, callerThreadId: scope.thread.threadId })
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message }),
          ),
        );
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof NotificationToolkit.tools>;

export const layer = McpToolAccess.toLayer(NotificationToolkit, handlers);

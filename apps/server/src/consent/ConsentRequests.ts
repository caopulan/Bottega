import {
  CommandId,
  type ConsentRequestAnswerInput,
  ConsentRequestError,
  type OrchestrationV2TurnItem,
  type ProjectId,
  type ServerSettings,
} from "@renaissancemind/contracts";
import { resolveProjectSettings } from "@renaissancemind/shared/projectSettings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";

type ConsentRequestItem = Extract<OrchestrationV2TurnItem, { readonly type: "consent_request" }>;

/** Thread override wins when explicitly set; otherwise inherit from project/environment settings. */
export function resolveEffectiveAutoApproveConsent(input: {
  readonly settings: ServerSettings | null;
  readonly projectId: ProjectId;
  readonly threadAutoApproveConsent: boolean | null | undefined;
}): boolean {
  if (typeof input.threadAutoApproveConsent === "boolean") {
    return input.threadAutoApproveConsent;
  }
  if (input.settings === null) return false;
  return resolveProjectSettings(input.settings, input.projectId).settings.autoApproveConsent;
}

export class ConsentRequests extends Context.Service<
  ConsentRequests,
  {
    readonly answer: (input: ConsentRequestAnswerInput) => Effect.Effect<void, ConsentRequestError>;
  }
>()("bottega/consent/ConsentRequests") {}

const make = Effect.gen(function* () {
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const answerLock = yield* Semaphore.make(1);

  const answer: ConsentRequests["Service"]["answer"] = Effect.fn("ConsentRequests.answer")(
    function* (input) {
      const records = yield* threadManagement
        .getThreadRecords(input.threadId, ["runs", "turnItems"], {
          turnItemTypes: ["consent_request"],
          messageRoles: [],
        })
        .pipe(
          Effect.mapError((cause) => new ConsentRequestError({ reason: "load_failed", cause })),
        );
      const item = records.turnItems.find(
        (candidate): candidate is ConsentRequestItem =>
          candidate.id === input.turnItemId && candidate.type === "consent_request",
      );
      if (item === undefined || item.runId === null || item.nodeId === null) {
        return yield* new ConsentRequestError({ reason: "not_found" });
      }
      if (item.consentStatus !== "pending") {
        return yield* new ConsentRequestError({ reason: "already_answered" });
      }
      const run = records.runs.find((candidate) => candidate.id === item.runId);
      if (run === undefined || ThreadManagementService.isTerminalRunStatus(run.status)) {
        return yield* new ConsentRequestError({ reason: "agent_stopped" });
      }

      if (input.answer === "approve_thread") {
        yield* threadManagement
          .dispatch({
            type: "thread.metadata.update",
            commandId: CommandId.make(`consent-request:${item.id}:auto-approve-thread`),
            threadId: input.threadId,
            autoApproveConsent: true,
          })
          .pipe(
            Effect.mapError((cause) => new ConsentRequestError({ reason: "record_failed", cause })),
          );
      }

      const consentStatus = input.answer === "decline" ? "declined" : "approved";
      yield* threadManagement
        .dispatch({
          type: "consent_request.record",
          commandId: CommandId.make(`consent-request:${item.id}:${consentStatus}`),
          threadId: input.threadId,
          runId: item.runId,
          nodeId: item.nodeId,
          turnItemId: item.id,
          label: item.label,
          reason: item.reason,
          ...(item.details === undefined ? {} : { details: item.details }),
          consentStatus,
          ...(input.answer === "decline" && input.note !== undefined ? { note: input.note } : {}),
        })
        .pipe(
          Effect.mapError((cause) => new ConsentRequestError({ reason: "record_failed", cause })),
        );

      const recorded = yield* threadManagement
        .getThreadRecords(input.threadId, ["turnItems"], {
          turnItemTypes: ["consent_request"],
          messageRoles: [],
        })
        .pipe(
          Effect.mapError((cause) => new ConsentRequestError({ reason: "record_failed", cause })),
        );
      const card = recorded.turnItems.find((candidate) => candidate.id === item.id);
      if (card?.type === "consent_request" && card.consentStatus !== consentStatus) {
        return yield* new ConsentRequestError({ reason: "agent_stopped" });
      }
    },
    answerLock.withPermits(1),
  );

  return ConsentRequests.of({ answer });
});

export const layer = Layer.effect(ConsentRequests, make);

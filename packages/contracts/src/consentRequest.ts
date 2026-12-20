import * as Schema from "effect/Schema";

import { ThreadId, TrimmedNonEmptyString, TurnItemId } from "./baseSchemas.ts";

export const ConsentRequestStatus = Schema.Literals([
  "pending",
  "approved",
  "auto_approved",
  "declined",
  "cancelled",
]);
export type ConsentRequestStatus = typeof ConsentRequestStatus.Type;

export const ConsentRequestAnswerInput = Schema.Struct({
  threadId: ThreadId,
  turnItemId: TurnItemId,
  answer: Schema.Literals(["approve", "approve_thread", "decline"]),
  note: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ConsentRequestAnswerInput = typeof ConsentRequestAnswerInput.Type;

/** What the agent reads when a consent request ends without approval. */
export const CONSENT_REQUEST_UNAPPROVED_NOTE = {
  declined:
    "The user declined this request. Do not proceed with the action or ask again in chat unless the user asks you to.",
  cancelled:
    "The consent card closed with the run. Ask again with a new clientRequestId only if authorization is still needed.",
  timed_out:
    "No answer in time. Ask again with a new clientRequestId only if authorization is still needed.",
} as const;

const CONSENT_REQUEST_FAILURE_MESSAGES = {
  load_failed: "Could not load the authorization request.",
  not_found: "This authorization request no longer exists.",
  already_answered: "This authorization request was already answered.",
  agent_stopped: "The agent that asked has stopped, so this authorization can't be used.",
  record_failed: "Could not record your decision.",
} as const;

export const ConsentRequestFailureReason = Schema.Literals(
  Object.keys(CONSENT_REQUEST_FAILURE_MESSAGES) as Array<
    keyof typeof CONSENT_REQUEST_FAILURE_MESSAGES
  >,
);
export type ConsentRequestFailureReason = typeof ConsentRequestFailureReason.Type;

export class ConsentRequestError extends Schema.TaggedError<ConsentRequestError>()(
  "ConsentRequestError",
  {
    reason: ConsentRequestFailureReason,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    return CONSENT_REQUEST_FAILURE_MESSAGES[this.reason];
  }
}

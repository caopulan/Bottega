import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import type { OrchestrationV2TurnItem } from "@renaissancemind/contracts";

export type ConsentRequestItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "consent_request" }
>;

export type ConsentRequestDisplay =
  | { readonly kind: "pending" }
  /** Inherited by a fork: only the thread that asked can answer it. */
  | { readonly kind: "pending-elsewhere"; readonly label: string }
  | {
      readonly kind: "answered";
      readonly outcome: "approved" | "auto-approved" | "not-approved";
      readonly label: string;
    };

export function consentRequestDisplay(
  item: Pick<ConsentRequestItem, "consentStatus">,
  visibility: "local" | "inherited" | "synthetic",
  resolve: MFunctionType = mFallback,
): ConsentRequestDisplay {
  switch (item.consentStatus) {
    case "pending":
      return visibility === "local"
        ? { kind: "pending" }
        : { kind: "pending-elsewhere", label: resolve(msg("Waiting in the original thread")) };
    case "approved":
      return { kind: "answered", outcome: "approved", label: resolve(msg("Approved")) };
    case "auto_approved":
      return {
        kind: "answered",
        outcome: "auto-approved",
        label: resolve(msg("Auto-approved")),
      };
    case "declined":
      return { kind: "answered", outcome: "not-approved", label: resolve(msg("Declined")) };
    case "cancelled":
      return {
        kind: "answered",
        outcome: "not-approved",
        label: resolve(msg("Closed without answering")),
      };
  }
}

export function consentRequestFailureMessage(
  failure: unknown,
  resolve: MFunctionType = mFallback,
): string {
  return typeof failure === "object" &&
    failure !== null &&
    "_tag" in failure &&
    failure._tag === "ConsentRequestError" &&
    "message" in failure &&
    typeof failure.message === "string"
    ? failure.message
    : resolve(msg("Could not record your decision. Try again."));
}

/** Resolves effective auto-approve state for a thread from its override and project/environment default. */
export function resolveThreadAutoApproveConsent(input: {
  readonly threadOverride: boolean | null | undefined;
  readonly inheritedDefault: boolean;
}): {
  readonly effective: boolean;
  readonly source: "thread" | "inherited";
} {
  if (typeof input.threadOverride === "boolean") {
    return { effective: input.threadOverride, source: "thread" };
  }
  return { effective: input.inheritedDefault, source: "inherited" };
}

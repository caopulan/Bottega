import * as Schema from "effect/Schema";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { SecretReference } from "./secretReference.ts";
import { BotRef, BotWorkRef } from "./bots.ts";

export const BotGitHubBinding = Schema.Struct({
  id: Schema.String,
  botId: Schema.String,
  projectId: ProjectId,
  repository: Schema.String,
  appSlug: Schema.String,
  installationId: Schema.String,
  enabled: Schema.Boolean,
  autoPublish: Schema.Boolean,
  textReviewModel: Schema.NullOr(Schema.String),
  revision: Schema.Int,
  lastSync: Schema.NullOr(Schema.String),
  issue: Schema.NullOr(Schema.String),
});
export type BotGitHubBinding = typeof BotGitHubBinding.Type;
export const BotGitHubBindings = Schema.Struct({ bindings: Schema.Array(BotGitHubBinding) });
const digits = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,19}$/));
export const BotGitHubConnect = Schema.Struct({
  ...BotRef.fields,
  projectId: ProjectId,
  repository: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/)),
  appId: digits,
  installationId: digits,
  privateKey: Schema.Union([
    Schema.RedactedFromValue(TrimmedNonEmptyString.check(Schema.isMaxLength(16_384))),
    SecretReference,
  ]),
});
export type BotGitHubConnect = typeof BotGitHubConnect.Type;
export const BotGitHubConnectionRef = Schema.Struct({ ...BotRef.fields, bindingId: Schema.String });
export const BotGitHubReviewMode = Schema.Struct({
  ...BotGitHubConnectionRef.fields,
  expectedRevision: Schema.Int,
  key: Schema.NullOr(
    Schema.RedactedFromValue(TrimmedNonEmptyString.check(Schema.isMaxLength(4096))),
  ),
});
export const BotGitHubChange = Schema.Struct({
  ...BotGitHubConnectionRef.fields,
  expectedRevision: Schema.Int,
  action: Schema.Literals([
    "sync",
    "pause",
    "resume",
    "enable_auto_publish",
    "disable_auto_publish",
    "disconnect",
  ]),
});
export const BotGitHubWebhook = Schema.Struct({
  path: Schema.String,
  url: Schema.NullOr(Schema.String),
  secret: Schema.RedactedFromValue(Schema.String),
});
export const BotGitHubReview = Schema.Struct({
  unconfirmed: Schema.Boolean,
  history: Schema.Array(
    Schema.Struct({
      baseSha: Schema.String,
      headSha: Schema.String,
      draft: Schema.String,
      commentUrl: Schema.NullOr(Schema.String),
      at: Schema.String,
    }),
  ),
  ...BotWorkRef.fields,
  publisher: Schema.NullOr(Schema.String),
  repository: Schema.String,
  number: Schema.Int,
  baseSha: Schema.String,
  headSha: Schema.String,
  draft: Schema.String,
  draftRevision: Schema.Int,
  checks: Schema.String,
  publishState: Schema.Literals(["draft", "sending", "unknown", "posted"]),
  commentUrl: Schema.NullOr(Schema.String),
  closed: Schema.Boolean,
});
export type BotGitHubReview = typeof BotGitHubReview.Type;
export const BotGitHubReviewResult = Schema.Struct({ review: Schema.NullOr(BotGitHubReview) });
export const BotGitHubRevision = Schema.Struct({
  ...BotWorkRef.fields,
  baseSha: Schema.String,
  headSha: Schema.String,
  draftRevision: Schema.Int,
});
export const BotGitHubDraft = Schema.Struct({
  ...BotGitHubRevision.fields,
  text: TrimmedNonEmptyString.check(Schema.isMaxLength(32_000)),
});
export class BotGitHubError extends Schema.TaggedError<BotGitHubError>()("BotGitHubError", {
  reason: Schema.Literals([
    "text_review",
    "invalid_payload",
    "binding",
    "credential",
    "remote",
    "denied",
    "stale",
    "pending",
    "unavailable",
    "unknown",
  ]),
  status: Schema.optional(Schema.Int),
  retryAt: Schema.optional(Schema.Number),
}) {
  override get message(): string {
    switch (this.reason) {
      case "text_review":
        return "Text-only review needs a supported model and an API key authorized for this binding.";
      case "invalid_payload":
        return "The GitHub webhook payload is incomplete.";
      case "binding":
        return "Choose the GitHub repository belonging to this project and bot.";
      case "credential":
        return "Check the GitHub App identity and its installation key.";
      case "remote":
        return (
          "GitHub could not complete the request" +
          (this.status ? " (HTTP " + this.status + ")." : ".")
        );
      case "denied":
        return "The installation does not have access to this work.";
      case "stale":
        return "The pull request or draft changed. Review the current version.";
      case "pending":
        return "This pull request is closed or its checks are not ready.";
      case "unknown":
        return "The comment may already exist. Reconcile its receipt before publishing.";
      case "unavailable":
        return "The environment could not complete the GitHub operation.";
    }
  }
}

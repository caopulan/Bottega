import { AgentFeedbackKind, AgentFeedbackTrace } from "@renaissancemind/contracts";
import { resolveT3McpToolId } from "@renaissancemind/shared/t3McpToolPresentation";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Code points, as the scrubber caps them, so a valid input stays a valid report after redaction.
const FeedbackText = Schema.String.check(Schema.isMaxCodePoints(300));

/** Turns the outline of a requested report covers at least. */
export const FEEDBACK_TRACE_TURNS = 5;

const reportFields = {
  kind: AgentFeedbackKind,
  subject: Schema.String.annotate({
    description: "Bottega tool name, `bottega` command, or `general`.",
  }),
  expected: FeedbackText,
  actual: FeedbackText,
  workaround: FeedbackText.annotate({ description: "What you did instead, or empty." }),
  // Annotate before the default: an annotation after it never reaches the JSON schema.
  userRequested: Schema.Boolean.annotate({ description: "The user asked for this report." }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
};

export const FeedbackInput = Schema.Struct({
  ...reportFields,
  turns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
    .annotate({
      description: "How many recent turns, counting this one, the problem spans.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
});

export const FeedbackTrace = AgentFeedbackTrace;
export type FeedbackTrace = AgentFeedbackTrace;

const storedFields = {
  id: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  source: Schema.Literals(["mcp", "cli"]),
  sent: Schema.Boolean,
};

export const FeedbackReport = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace),
});

/** What `bottega_feedback` answers: the report, with only the size of what its trace attached. */
export const FeedbackSubmitResult = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace.mapFields(Struct.omit(["entries"]))),
});

export const FEEDBACK_AWAITING_APPROVAL_NOTE =
  "The user sees this report in a card and chooses there whether to send it and whether to include the conversation. Nothing is sent until they do, and you will not learn their choice. Do not wait for it or send it another way. Call again only if the user asks to change it; that shows a new card.";

/** What `bottega_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE =
  "Agent feedback is off. Turn it on in Bottega under Settings > Labs, then try again.";

export class FeedbackOffError extends Schema.TaggedError<FeedbackOffError>()(
  "FeedbackOffError",
  {},
) {
  override get message() {
    return FEEDBACK_OFF_MESSAGE;
  }
}

export type FeedbackSource = "mcp" | "cli";

// Requested reports count when their card is shown, unprompted ones when stored.
export const MAX_REPORTS_PER_TURN = 3;
// Reports from no turn, such as `bottega feedback`, have no turn to count in.
export const MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR = 10;

export class FeedbackLimitError extends Schema.TaggedError<FeedbackLimitError>()(
  "FeedbackLimitError",
  { scope: Schema.Literals(["turn", "hour", "cards"]) },
) {
  override get message() {
    switch (this.scope) {
      case "turn":
        return `This turn already sent ${MAX_REPORTS_PER_TURN} agent feedback reports; nothing was sent.`;
      case "cards":
        return `This turn already showed the user ${MAX_REPORTS_PER_TURN} agent feedback reports to approve; nothing was shown.`;
      case "hour":
        return `This machine already sent ${MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR} agent feedback reports outside a turn in the last hour; nothing was sent.`;
    }
  }
}

export class FeedbackNotRequestedError extends Schema.TaggedError<FeedbackNotRequestedError>()(
  "FeedbackNotRequestedError",
  { source: Schema.Literals(["mcp", "cli"]) },
) {
  override get message() {
    return this.source === "cli"
      ? "Agent feedback is set to When I ask: ask your agent in a thread to send it, so you can approve what is sent."
      : "Agent feedback is set to When I ask: send a report only when the user asks for one.";
  }
}

export class FeedbackStorageError extends Schema.TaggedError<FeedbackStorageError>()(
  "FeedbackStorageError",
  { cause: Schema.Defect() },
) {
  override get message() {
    return "Could not save agent feedback.";
  }
}

/** The stable MCP client label `bottega feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "t3 feedback cli";

/** Listed `bottega` command paths a report may name. A CLI test keeps this in step with binCli. */
export const BOTTEGA_CLI_COMMANDS: ReadonlyArray<string> = [
  "bottega",
  "bottega help",
  "bottega serve",
  "bottega app",
  "bottega pair",
  "bottega auth",
  "bottega auth connect-device",
  "bottega auth connect-device approve",
  "bottega auth connect-device list",
  "bottega auth connect-device revoke",
  "bottega auth pairing",
  "bottega auth pairing create",
  "bottega auth pairing list",
  "bottega auth pairing revoke",
  "bottega auth session",
  "bottega auth session issue",
  "bottega auth session list",
  "bottega auth session revoke",
  "bottega environment",
  "bottega environment link",
  "bottega environment list",
  "bottega environment unlink",
  "bottega browser",
  "bottega browser open",
  "bottega browser setup",
  "bottega project",
  "bottega project add",
  "bottega project remove",
  "bottega project rename",
  "bottega thread",
  "bottega thread list",
  "bottega thread start",
  "bottega thread send",
  "bottega thread show",
  "bottega usage",
  "bottega usage limits",
  "bottega usage tokens",
  "bottega usage cost",
  "bottega workflow",
  "bottega workflow start",
  "bottega workflow list",
  "bottega workflow show",
  "bottega workflow resume",
  "bottega workflow cancel",
  "bottega workflow signal",
  "bottega workflow withdraw",
  "bottega workflow questions",
  "bottega workflow hooks",
  "bottega workflow store",
  "bottega workflow store list",
  "bottega workflow store set",
  "bottega workflow store delete",
  "bottega up",
  "bottega status",
  "bottega service",
  "bottega service install",
  "bottega service restart",
  "bottega service uninstall",
  "bottega service status",
  "bottega service protect",
  "bottega update",
  "bottega install",
  "bottega uninstall",
  "bottega theme",
  "bottega theme set",
  "bottega theme clear",
  "bottega theme show",
  "bottega trace",
  "bottega trace summary",
  "bottega doctor",
  "bottega policy",
  "bottega policy show",
  "bottega policy check",
  "bottega policy templates",
  "bottega policy settings",
  "bottega triage",
  "bottega connect",
  "bottega connect link",
  "bottega connect login",
  "bottega connect logout",
  "bottega connect publish",
  "bottega connect status",
  "bottega connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

export const FEEDBACK_SUBJECT_MESSAGE =
  "Set subject to the exact Bottega tool name, the bottega command, or `general`.";

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `bottega-direct` for tools it keeps out of Code Mode.
const BOTTEGA_PREFIX = /^(?:(?:mcp__)?(?:bottega|t3[-_]?code)(?:[-_]direct)?(?:__|[.:/]))/iu;

/** The bare name of a registered Bottega tool however a provider prefixed it, else undefined. */
export const resolveT3ToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolveT3McpToolId(name) ?? name.replace(BOTTEGA_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `bottega-<thread>_`, underscores and all: the longest name wins.
  if (!/^bottega-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/** The stored subject, or undefined when the value names no Bottega tool, `t3` command, or `general`. */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (subject === "general" || BOTTEGA_CLI_COMMANDS.includes(subject)) return subject;
  return resolveT3ToolName(subject, toolNames);
};

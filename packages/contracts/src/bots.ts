import type { ServerConfig } from "./server.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ChatAttachment } from "./chatAttachment.ts";
import { ModelSelection } from "./modelSelection.ts";
import { RuntimeMode } from "./providerPolicy.ts";

/** Display IDs allocated by the bot launcher. Authorization uses the stored bot and item binding. */
export function isBotExecutionThread(id: string): boolean {
  return id.startsWith("bot-work:") || id.startsWith("bot-home:");
}
export function offersBots(config: Pick<ServerConfig, "bots" | "settings"> | null | undefined) {
  return config?.bots === true && config.settings.botsEnabled;
}

export function offersOpenClawBots(
  config: Pick<ServerConfig, "bots" | "settings" | "openClawBots"> | null | undefined,
) {
  return offersBots(config) && config?.openClawBots === true;
}

const Key = TrimmedNonEmptyString.check(Schema.isMaxLength(160));
const Skills = Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(160))).check(
  Schema.isMaxLength(64),
);
const Concurrency = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 32 }));
const Name = TrimmedNonEmptyString.check(Schema.isMaxLength(100));
const Markdown = Schema.String.check(Schema.isMaxLength(12_288));
const PageSize = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 }));
export const BotLifecycle = Schema.Literals(["active", "paused", "archived"]);
export const BotWorkState = Schema.Literals([
  "queued",
  "running",
  "waiting",
  "needs_you",
  "done",
  "cancelled",
  "stopping",
]);
export type BotWorkState = typeof BotWorkState.Type;
export const BOT_MASCOTS = [
  "A1",
  "B1",
  "D1",
  "E1",
  "F1",
  "G1",
  "H1",
  "H2",
  "I1",
  "J1",
  "K2",
  "L2",
  "M1",
  "N1",
  "O1",
  "P3",
  "Q1",
  "R3",
  "S2",
  "T1",
] as const;
export const BOT_TILE_COLORS = [
  "#b3dbf4",
  "#ffffff",
  "#c9b8e8",
  "#f4c4cf",
  "#f8cfa8",
  "#f6e3a1",
  "#c5dfb5",
  "#b5e3d8",
  "#8fa3b8",
  "#3a3f4b",
  "#1f2126",
] as const;
export const BotAppearance = Schema.Struct({
  mascot: Schema.Literals(BOT_MASCOTS),
  color: Schema.Literals(BOT_TILE_COLORS),
});
export type BotAppearance = typeof BotAppearance.Type;
export const BotSummary = Schema.Struct({
  appearance: Schema.optionalKey(BotAppearance),
  id: Key,
  name: Name,
  lifecycle: BotLifecycle,
  pinned: Schema.Boolean,
  needsYou: Schema.Int,
  connectorNeedsYou: Schema.optionalKey(Schema.Int),
  revision: Schema.Int,
  updatedAt: Schema.String,
});
export type BotSummary = typeof BotSummary.Type;
export const BotProfile = Schema.Struct({
  ...BotSummary.fields,
  skills: Skills,
  maxActive: Concurrency,
  purpose: Markdown,
  projectIds: Schema.Array(ProjectId),
  modelSelection: Schema.NullOr(ModelSelection),
  runtimeMode: RuntimeMode,
  homeThreadId: Schema.NullOr(ThreadId),
});
export type BotProfile = typeof BotProfile.Type;
export const BotDirectoryInput = Schema.Struct({
  projectId: Schema.optional(ProjectId),
  query: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
  archived: Schema.optional(Schema.Boolean),
  offset: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  limit: Schema.optional(PageSize),
});
export const BotDirectory = Schema.Struct({ bots: Schema.Array(BotSummary), total: Schema.Int });
export const BotRef = Schema.Struct({ botId: Key });
export const BotChatCreate = Schema.Struct({ ...BotRef.fields, requestId: Key });
export const BotChatsInput = Schema.Struct({
  ...BotRef.fields,
  threadId: Schema.optionalKey(ThreadId),
  offset: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  limit: Schema.optionalKey(PageSize),
});
export const BotChat = Schema.Struct({
  threadId: ThreadId,
  kind: Schema.Literals(["home", "chat", "work", "previous"]),
  title: Schema.String,
  updatedAt: Schema.String,
  itemId: Schema.NullOr(Key),
  state: Schema.NullOr(BotWorkState),
  archived: Schema.Boolean,
});
export type BotChat = typeof BotChat.Type;
export const BotChatList = Schema.Struct({ chats: Schema.Array(BotChat), hasMore: Schema.Boolean });
export const BotRemovalPlan = Schema.Struct({
  items: Schema.Int,
  threads: Schema.Int,
  memory: Schema.Int,
  publications: Schema.Int,
  schedules: Schema.Int,
});
export const BotRemoveInput = Schema.Struct({
  ...BotRef.fields,
  expectedRevision: Schema.Int,
  confirmName: Name,
  removeThreads: Schema.Boolean,
});
export const BotSaveInput = Schema.Struct({
  appearance: Schema.optionalKey(BotAppearance),
  skills: Schema.optional(Skills),
  maxActive: Schema.optional(Concurrency),
  ...BotRef.fields,
  expectedRevision: Schema.Int,
  name: Name,
  purpose: Markdown,
  projectIds: Schema.Array(ProjectId),
  modelSelection: Schema.NullOr(ModelSelection),
  runtimeMode: RuntimeMode,
  lifecycle: BotLifecycle,
  pinned: Schema.Boolean,
});
export type BotSaveInput = typeof BotSaveInput.Type;
export const BotWorkSummary = Schema.Struct({
  preview: Schema.optional(Schema.String),
  id: Key,
  botId: Key,
  projectId: ProjectId,
  threadId: Schema.NullOr(ThreadId),
  title: Schema.String,
  state: BotWorkState,
  detail: Schema.String,
  revision: Schema.Int,
  updatedAt: Schema.String,
});
export type BotWorkSummary = typeof BotWorkSummary.Type;
export const BotWorkRef = Schema.Struct({ ...BotRef.fields, itemId: Key });
export const BotWorkCursor = Schema.Struct({ createdAt: Schema.String, id: Key });
export type BotWorkCursor = typeof BotWorkCursor.Type;
export const BotWorkListInput = Schema.Struct({
  cursor: Schema.optional(BotWorkCursor),
  state: Schema.optional(BotWorkState),
  ...BotRef.fields,
  offset: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  limit: Schema.optional(PageSize),
});
export const BotWorkSourceInput = Schema.Struct({ threadId: ThreadId });
export const BotWorkList = Schema.Struct({
  nextCursor: Schema.optional(BotWorkCursor),
  items: Schema.Array(BotWorkSummary),
  total: Schema.Int,
});
export const BotWorkDetail = Schema.Struct({
  ...BotWorkSummary.fields,
  sourceThreadId: Schema.optionalKey(Schema.NullOr(ThreadId)),
  sourceBotId: Schema.optionalKey(Schema.NullOr(Key)),
  sourceBotName: Schema.optionalKey(Schema.NullOr(Name)),
  requiresPublication: Schema.Boolean,
  pending: Schema.Array(Schema.Struct({ id: Key, text: Schema.String, createdAt: Schema.String })),
  instruction: Schema.String,
  completion: Schema.String,
  result: Schema.String,
  attempts: Schema.Array(Schema.Struct({ threadId: ThreadId, createdAt: Schema.String })),
});
export type BotWorkDetail = typeof BotWorkDetail.Type;
export const BotSubmitInput = Schema.Struct({
  ...BotRef.fields,
  projectId: ProjectId,
  requestId: Key,
  instruction: TrimmedNonEmptyString.check(Schema.isMaxLength(32_000)),
  completion: Schema.optional(Markdown),
  isolated: Schema.optional(Schema.Boolean),
  sourceThreadId: Schema.optional(ThreadId),
  attachments: Schema.optional(Schema.Array(ChatAttachment).check(Schema.isMaxLength(30))),
});
export type BotSubmitInput = typeof BotSubmitInput.Type;
export const BotWorkAction = Schema.Struct({
  ...BotWorkRef.fields,
  expectedRevision: Schema.Int,
  action: Schema.Literals(["cancel", "retry", "reopen", "complete", "wait", "ask"]),
  reason: Schema.optional(Markdown),
});
export type BotWorkAction = typeof BotWorkAction.Type;
export const BotScheduleInput = Schema.Struct({
  ...BotRef.fields,
  projectId: ProjectId,
  requestId: Key,
  prompt: TrimmedNonEmptyString.check(Schema.isMaxLength(32_000)),
  timeOfDay: Schema.String.check(Schema.isPattern(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)),
});
const WorkspacePath = Schema.String.check(Schema.isMaxLength(768));
export const BotWorkspaceListInput = Schema.Struct({
  ...BotRef.fields,
  directory: Schema.optional(WorkspacePath),
  after: Schema.optional(WorkspacePath),
});
export const BotReadTopicInput = Schema.Struct({
  scope: Schema.Literals(["shared", "project"]),
  document: Schema.optionalKey(
    Schema.Literals([
      "identity",
      "soul",
      "user",
      "memory",
      "journal",
      "archive",
      "history",
      "recent_activity",
    ]),
  ),
  month: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^\d{4}-(?:0[1-9]|1[012])$/))),
  entries: Schema.optionalKey(Schema.Boolean),
  directory: Schema.optional(WorkspacePath),
  topic: Schema.optional(WorkspacePath),
  after: Schema.optional(WorkspacePath),
  offset: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});
export const BotSearchMemoryInput = Schema.Struct({
  query: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  scope: Schema.optionalKey(Schema.Literals(["shared", "project"])),
  offset: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});
export const BotSearchMemoryResult = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      scope: Schema.Literals(["shared", "project"]),
      kind: Schema.String,
      ref: Schema.String,
      excerpt: Schema.String,
    }),
  ),
  nextOffset: Schema.NullOr(Schema.Int),
});
export const BotMemoryEntry = Schema.Struct({ id: Key, text: Schema.String });
export const BotEditMemoryInput = Schema.Struct({
  document: Schema.Literals(["user", "memory", "topic"]),
  topic: Schema.optionalKey(WorkspacePath),
  operation: Schema.Literals(["add", "patch", "remove", "forget"]),
  entryId: Schema.optionalKey(Key),
  text: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(8192))),
});
export const BotReadTopicResult = Schema.Union([
  Schema.Struct({ topics: Schema.Array(Schema.String), next: Schema.NullOr(Schema.String) }),
  Schema.Struct({
    text: Schema.String,
    nextOffset: Schema.NullOr(Schema.Int),
    entries: Schema.optionalKey(Schema.Array(BotMemoryEntry)),
  }),
]);
export const BotWorkspaceEntry = Schema.Struct({
  name: Schema.String,
  kind: Schema.Literals(["file", "directory"]),
  projectId: Schema.optional(ProjectId),
});
export const BotWorkspaceListing = Schema.Struct({
  root: Schema.String,
  entries: Schema.Array(BotWorkspaceEntry),
  next: Schema.NullOr(Schema.String),
  previousHomes: Schema.Array(ThreadId),
});
export const BotWorkspaceFileInput = Schema.Struct({ ...BotRef.fields, path: WorkspacePath });
export const BotWorkspaceFile = Schema.Struct({ text: Schema.String, version: Schema.String });
export const BotWorkspaceWriteInput = Schema.Struct({
  ...BotWorkspaceFileInput.fields,
  expectedVersion: Schema.NullOr(Schema.String),
  text: Schema.NullOr(Schema.String.check(Schema.isMaxLength(131072))),
});
export const BotDocRef = Schema.Struct({
  ...BotRef.fields,
  projectId: Schema.NullOr(ProjectId),
  document: Schema.optionalKey(WorkspacePath),
  includeHistoryText: Schema.optionalKey(Schema.Boolean),
});
export type BotDocRef = typeof BotDocRef.Type;
export function botMemoryCapacity(document: string, projectId: string | null) {
  if (document === "USER.md") return 1375;
  if (document === "MEMORY.md") return projectId ? 3600 : 2200;
  return 8192;
}
export const BotDoc = Schema.Struct({
  revision: Schema.Int,
  text: Schema.String,
  updatedAt: Schema.String,
  author: Schema.String,
});
export type BotDoc = typeof BotDoc.Type;
const memoryVersion = { ...BotDocRef.fields, expectedRevision: Schema.Int };
export const BotMemorySave = Schema.Union([
  Schema.Struct({ ...memoryVersion, text: Schema.String.check(Schema.isMaxLength(131072)) }),
  Schema.Struct({ ...memoryVersion, restoreRevision: Schema.Int }),
  Schema.Struct({
    ...memoryVersion,
    restoreLine: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
]);
export function archivedBotFact(line: string) {
  const separator = line.indexOf(" | ");
  if (separator < 0) return null;
  const document = line.slice(0, separator),
    text = line.slice(separator + 3);
  return text.trim() &&
    (document === "MEMORY.md" ||
      document === "USER.md" ||
      (document.startsWith("memory/") && /\.md$/i.test(document)))
    ? { document, text }
    : null;
}
export const BotMemoryRunKind = Schema.Literals(["review", "tidy"]);
export type BotMemoryRunKind = typeof BotMemoryRunKind.Type;
export const BotMemoryOperation = Schema.Struct({
  op: Schema.String,
  document: Schema.String,
  topic: Schema.String,
  entries: Schema.Array(Schema.String),
  text: Schema.String,
});
export type BotMemoryOperation = typeof BotMemoryOperation.Type;
export const BotMemoryOperations = Schema.Struct({
  operations: Schema.Array(
    Schema.NullOr(BotMemoryOperation).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
  ),
});
export const BotMemoryManage = Schema.Union([
  Schema.Struct({ ...BotDocRef.fields, run: BotMemoryRunKind }),
  Schema.Struct({ ...BotRef.fields, setting: BotMemoryRunKind, enabled: Schema.Boolean }),
]);
export const BotMemoryStatus = Schema.Struct({
  review: Schema.Boolean,
  tidy: Schema.Boolean,
  documents: Schema.Array(Schema.String),
  runs: Schema.Array(
    Schema.Struct({
      id: Schema.Int,
      kind: BotMemoryRunKind,
      state: Schema.String,
      startedAt: Schema.String,
      model: Schema.NullOr(Schema.String),
      applied: Schema.Int,
      skipped: Schema.Int,
      detail: Schema.String,
    }),
  ),
});
export const BotAnswerInput = Schema.Struct({
  ...BotWorkRef.fields,
  expectedRevision: Schema.Int,
  requestId: Key,
  text: Schema.optional(Markdown),
  followupId: Schema.optional(Key),
  dismiss: Schema.optional(Schema.Boolean),
});
export const BotReportInput = Schema.Struct({
  requestId: Key,
  state: Schema.Literals(["ready", "waiting", "ask"]),
  summary: Markdown,
  reason: Markdown,
});
export const BotSuggestMemoryInput = Schema.Struct({ requestId: Key, text: Markdown });
export const BotMemoryProposal = Schema.Struct({
  id: Key,
  threadId: ThreadId,
  baseRevision: Schema.Int,
  text: Markdown,
  createdAt: Schema.String,
});
export const BotProposals = Schema.Struct({ proposals: Schema.Array(BotMemoryProposal) });
export const BotDecideMemory = Schema.Struct({
  ...BotDocRef.fields,
  proposalId: Key,
  decision: Schema.Literals(["accept", "dismiss"]),
});
export const BotMemoryHistory = Schema.Struct({ entries: Schema.Array(BotDoc) });
export class BotRequestError extends Schema.TaggedError<BotRequestError>()("BotRequestError", {
  reason: Schema.Literals([
    "not_found",
    "conflict",
    "paused",
    "project",
    "state",
    "model",
    "unavailable",
    "skill",
    "memory_limit",
    "workspace_path",
    "workspace_file",
  ]),
}) {
  override get message(): string {
    switch (this.reason) {
      case "not_found":
        return "The bot or work item is no longer available.";
      case "conflict":
        return "This record changed. Reload its current version before saving.";
      case "paused":
        return "Resume the bot before submitting work.";
      case "project":
        return "Choose a project bound to this bot.";
      case "state":
        return "This action is unavailable in the current state.";
      case "model":
        return "Choose an available model for this project.";
      case "skill":
        return "A required skill is unavailable for this project and provider.";
      case "memory_limit":
        return "Shorten the bot responsibilities or memory to fit the session context.";
      case "workspace_path":
        return "Choose a file inside this bot workspace.";
      case "workspace_file":
        return "Use a Markdown or text file within the workspace editor size limit.";
      case "unavailable":
        return "The environment could not complete the bot operation.";
    }
  }
}

export const BotAppId = Schema.Literals([
  "github",
  "gmail",
  "slack",
  "notion",
  "linear",
  "google_calendar",
  "composio",
]);
export const BotAppTool = Schema.Struct({
  name: Key,
  description: Schema.String,
  readOnly: Schema.Boolean,
  inputSchema: Schema.Unknown,
});
export const BotAppBinding = Schema.Struct({
  appId: BotAppId,
  scope: Schema.NullOr(Schema.Literals(["read", "write"])),
  status: Schema.Literals(["unbound", "configured", "connected", "error"]),
  tools: Schema.Array(BotAppTool),
  revision: Schema.Int,
});
export const BotAppList = Schema.Array(BotAppBinding);
export const BotAppRef = Schema.Struct({ ...BotRef.fields, appId: BotAppId });
export const BotAppConfigure = Schema.Struct({
  ...BotAppRef.fields,
  expectedRevision: Schema.Int,
  scope: Schema.NullOr(Schema.Literals(["read", "write"])),
  endpoint: Schema.optionalKey(
    Schema.RedactedFromValue(Schema.String.check(Schema.isMaxLength(4096))),
  ),
  token: Schema.optionalKey(
    Schema.RedactedFromValue(Schema.String.check(Schema.isMaxLength(8192))),
  ),
});
export const BotAppCall = Schema.Struct({
  appId: BotAppId,
  name: Key,
  requestId: Key,
  args: Schema.Record(Schema.String, Schema.Unknown),
});
export const BotAppCallResult = Schema.Struct({
  id: Key,
  state: Schema.Literals(["pending", "running", "completed", "rejected", "failed", "unknown"]),
  result: Schema.Unknown,
});
export const BotAppRequest = Schema.Struct({
  ...BotAppCallResult.fields,
  appId: BotAppId,
  name: Key,
  threadId: ThreadId,
  args: Schema.Record(Schema.String, Schema.Unknown),
});
export const BotAppRequests = Schema.Array(BotAppRequest);
export const BotAppDecision = Schema.Struct({
  ...BotRef.fields,
  id: Key,
  approve: Schema.Boolean,
});

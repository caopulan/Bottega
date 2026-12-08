import * as Schema from "effect/Schema";
import { EnvironmentId, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

const bounded = (length: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(length));
const Id = bounded(256);
const Key = bounded(1024);
const Text = bounded(32_000);
const FileContent = Schema.String.check(Schema.isMaxLength(128_000));
const Optional = Schema.optionalKey;
const NullableString = Schema.NullOr(Schema.String);
const Length = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }));
const Offset = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const OpenClawNewAgentId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,63}$/),
);
export const isOpenClawNewAgentId = Schema.is(OpenClawNewAgentId);

export const OpenClawConfigure = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("connect"),
    url: bounded(2048),
    consoleUrl: Optional(bounded(2048)),
    auth: Schema.Literals(["token", "password", "bootstrap"]),
    credential: Optional(bounded(8192)),
  }),
  Schema.Struct({ kind: Schema.Literal("disconnect"), bindingId: Id }),
  Schema.Struct({
    kind: Schema.Literal("createAgent"),
    bindingId: Id,
    agentId: OpenClawNewAgentId,
    name: Optional(bounded(180)),
  }),
]);
export const OpenClawAgent = Schema.Struct({ id: Id, name: Schema.String });
export const OpenClawAssignmentStatus = Schema.Literals([
  "pending",
  "running",
  "needs_you",
  "done",
  "stopped",
  "failed",
  "unavailable",
]);
const OpenClawActivity = Schema.Struct({
  kind: Schema.Literals(["needs_you", "running", "failed", "unread"]),
  sessionKey: Key,
});
export const OpenClawAgentRef = Schema.Struct({ bindingId: Id, agentId: Id });
export const OpenClawAgentAvatar = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("image"), url: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("text"), text: Schema.String }),
]);
export type OpenClawAgentAvatar = typeof OpenClawAgentAvatar.Type;
export const ProjectBotSessionSidebar = Schema.Struct({
  updatedAt: Schema.Number,
  latestUserMessageAt: Schema.Number,
  settledAt: Schema.NullOr(Schema.Number),
  unsettledAt: Schema.NullOr(Schema.Number),
});
export const OpenClawProjectSession = Schema.Struct({
  id: Id,
  ...OpenClawAgentRef.fields,
  sessionKey: Key,
  sessionId: NullableString,
  projectId: ProjectId,
  sourceThreadId: ThreadId,
  title: Schema.String,
  status: OpenClawAssignmentStatus,
  activity: Optional(OpenClawActivity.fields.kind),
  preview: Schema.String,
  runId: NullableString,
  createdAt: Schema.Number,
  sidebar: Optional(ProjectBotSessionSidebar),
});
export type OpenClawProjectSession = typeof OpenClawProjectSession.Type;
export const OpenClawDirectory = Schema.Struct({
  state: Schema.Literals(["unconfigured", "connecting", "ready", "offline", "pairing"]),
  auth: Schema.NullOr(Schema.Literals(["token", "password", "bootstrap"])),
  bindingId: NullableString,
  url: NullableString,
  consoleUrl: NullableString,
  publicConsoleUrl: NullableString,
  detail: NullableString,
  scopes: Schema.Array(Schema.String),
  canCreateAgent: Optional(Schema.Boolean),
  projectSessions: Optional(Schema.Array(OpenClawProjectSession)),
  agents: Schema.Array(
    Schema.Struct({
      ...OpenClawAgent.fields,
      avatar: Optional(OpenClawAgentAvatar),
      mainSessionKey: Optional(Key),
      activity: Optional(OpenClawActivity),
      mainStatus: Optional(OpenClawActivity.fields.kind),
      running: Optional(Schema.Boolean),
    }),
  ),
});
export type OpenClawDirectoryAgent = (typeof OpenClawDirectory.Type.agents)[number];
export const OpenClawPanelPage = Schema.Literals(["usage", "plugins", "automations", "files"]);
export type OpenClawPanelPage = typeof OpenClawPanelPage.Type;

export const OpenClawSessionFileMethod = Schema.Literals([
  "sessions.files.list",
  "sessions.files.get",
  "sessions.files.stat",
  "sessions.files.assets",
  "sessions.files.set",
  "sessions.files.download",
  "artifacts.list",
  "artifacts.get",
  "artifacts.download",
  "assistant.media.get",
  "sessions.diff",
]);
export const isOpenClawSessionFileMethod = Schema.is(OpenClawSessionFileMethod);
export const OpenClawPanelTarget = Schema.Struct({
  ...OpenClawAgentRef.fields,
  fileSession: Optional(Key),
});
const managementMethods = Schema.Literals([
  "agents.list",
  "agent.identity.get",
  "users.self",
  "users.list",
  "update.status",
  "update.run.get",
  "sessions.usage",
  "sessions.usage.logs",
  "sessions.usage.timeseries",
  "usage.status",
  "plugins.list",
  "plugins.inspect",
  "plugins.catalog.browse",
  "plugins.catalog.categories",
  "plugins.catalog.get",
  "plugins.credentials.inspect",
  "plugins.skills.read",
  "plugins.install",
  "plugins.uninstall",
  "plugins.setEnabled",
  "plugins.reload",
  "config.get",
  "config.schema",
  "config.schema.lookup",
  "config.patch",
  "config.set",
  "cron.list",
  "cron.status",
  "cron.get",
  "cron.runs",
  "cron.scratch.get",
  "cron.scratch.set",
  "cron.add",
  "cron.update",
  "cron.remove",
  "cron.run",
  "mcp.events.list",
  "models.list",
  "channels.status",
  "conversations.list",
  "sessions.list",
  "sessions.create",
  "mcp.authLogin",
  "mcp.authLogout",
]);
export const OpenClawPanelMethod = Schema.Union([managementMethods, OpenClawSessionFileMethod]);
export const OpenClawPanelArgs = Schema.Struct({
  method: OpenClawPanelMethod,
  params: Schema.Record(Schema.String, Schema.Json),
});
export const OpenClawPanelRequest = Schema.Struct({
  ...OpenClawPanelTarget.fields,
  ...OpenClawPanelArgs.fields,
});
export const OpenClawPanelHello = Schema.Struct({
  gatewayUrl: Schema.String,
  scopes: Schema.Array(Schema.String),
  methods: Schema.Array(OpenClawPanelMethod),
  events: Schema.Array(Schema.String),
});
export const OpenClawPanelUpdate = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("connected"), hello: OpenClawPanelHello }),
  Schema.Struct({ kind: Schema.Literal("event"), event: Schema.String, payload: Schema.Json }),
]);
export const OpenClawSessionRef = Schema.Struct({ ...OpenClawAgentRef.fields, sessionKey: Key });
export const isOpenClawIndependentChatKey = (key: string) =>
  /^agent:[^:]+:t3-chat-[a-f0-9]{64}$/.test(key);
const ConversationPreference = Schema.Struct({
  key: Key,
  pinned: Schema.NullOr(Schema.Boolean),
  settled: Schema.Boolean,
});
export const OpenClawOrganizeConversation = Schema.Struct({
  kind: Schema.Literal("organize"),
  ...OpenClawSessionRef.fields,
  action: Schema.Literals(["pin", "unpin", "settle", "unsettle"]),
});
export const OpenClawProjectSessionSettle = Schema.Struct({
  ...OpenClawSessionRef.fields,
  settled: Schema.Boolean,
});
const agentPage = {
  ...OpenClawAgentRef.fields,
  limit: Optional(Length),
  offset: Optional(Offset),
};
export const OpenClawSessionsInput = Schema.Struct({
  ...agentPage,
  conversationMainKey: Optional(Key),
});
export const OpenClawSessions = Schema.Struct({
  sessions: Schema.Array(
    Schema.Struct({
      key: Key,
      title: Schema.String,
      sessionId: NullableString,
      updatedAt: Schema.Number,
      lastActivityAt: Optional(Schema.Number),
      active: Schema.Boolean,
      unread: Optional(Schema.Boolean),
    }),
  ),
  hasMore: Schema.Boolean,
  sidebar: Optional(Schema.Array(ConversationPreference)),
});
export const OpenClawChatInput = Schema.Struct({
  ...OpenClawSessionRef.fields,
  before: Optional(Key),
  limit: Optional(Length),
});
export const OpenClawQuestion = Schema.Struct({
  id: Id,
  prompts: Schema.Array(
    Schema.Struct({
      id: Id,
      header: Schema.String,
      text: Schema.String,
      options: Schema.Array(Schema.String),
      multiple: Schema.Boolean,
      allowText: Schema.Boolean,
      secret: Schema.Boolean,
      allowEmpty: Schema.Boolean,
    }),
  ),
});
export const OpenClawApproval = Schema.Struct({
  id: Id,
  kind: Schema.Literals(["exec", "plugin", "system-agent"]),
  title: Schema.String,
  detail: Schema.String,
});
export const OpenClawMediaPart = Schema.Struct({
  type: Schema.Literals(["image", "audio", "video", "file", "attachment_error"]),
  name: Schema.String,
  mimeType: Optional(Schema.String),
  sizeBytes: Optional(Schema.Number),
  reference: Optional(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("artifact"), artifactId: bounded(1024) }),
      Schema.Struct({
        kind: Schema.Literal("message-media"),
        source: bounded(1024),
        messageId: bounded(256),
      }),
      Schema.Struct({ kind: Schema.Literal("external"), url: bounded(4096) }),
    ]),
  ),
});
export type OpenClawMediaPart = typeof OpenClawMediaPart.Type;
const ContentPart = Schema.Union([
  Schema.Struct({ type: Schema.Literal("text"), text: Schema.String }),
  OpenClawMediaPart,
]);
const SourceThread = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
  title: NullableString,
});
export const OpenClawNotificationStatus = Schema.Literals([
  "completed",
  "blocked",
  "failed",
  "needs_user",
  "update",
  "test",
]);
export type OpenClawNotificationStatus = typeof OpenClawNotificationStatus.Type;
export const OpenClawMessageOrigin = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("gateway"),
    event: Schema.Literals([
      "webhook",
      "session",
      "subagent",
      "schedule",
      "heartbeat",
      "goal",
      "execution",
      "system",
    ]),
    sessionKey: NullableString,
    tool: NullableString,
    jobId: NullableString,
  }),
  Schema.Struct({
    kind: Schema.Literal("t3-session"),
    via: Schema.Literals(["user", "mcp", "unknown"]),
    thread: SourceThread,
  }),
  Schema.Struct({ kind: Schema.Literal("worker-result"), thread: SourceThread }),
  Schema.Struct({
    kind: Schema.Literal("t3-notification"),
    status: OpenClawNotificationStatus,
    sender: Schema.String,
    thread: Schema.NullOr(SourceThread),
  }),
]);
export type OpenClawMessageOrigin = typeof OpenClawMessageOrigin.Type;
export const OpenClawChatMessage = Schema.Struct({
  id: Schema.String,
  role: Schema.Literals(["user", "assistant", "tool", "system"]),
  text: Schema.String,
  at: Schema.Number,
  senderLabel: Optional(Schema.String),
  source: Optional(Schema.Literal("webhook")),
  origin: Optional(OpenClawMessageOrigin),
  runId: Optional(Schema.String),
  presentation: Optional(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("content"), parts: Schema.Array(ContentPart) }),
      Schema.Struct({
        kind: Schema.Literal("tool"),
        title: Schema.String,
        status: Optional(Schema.Literals(["running", "completed", "failed", "blocked", "skipped"])),
      }),
      Schema.Struct({
        kind: Schema.Literal("compaction"),
        beforeTokenCount: Optional(Schema.Number),
        afterTokenCount: Optional(Schema.Number),
      }),
      Schema.Struct({ kind: Schema.Literals(["reasoning", "commentary", "reset", "error"]) }),
    ]),
  ),
});
export type OpenClawChatMessage = typeof OpenClawChatMessage.Type;
export const OpenClawChat = Schema.Struct({
  sessionKey: Key,
  sessionId: NullableString,
  messages: Schema.Array(OpenClawChatMessage),
  activeRunIds: Schema.Array(Id),
  active: Schema.Boolean,
  readMarker: Optional(
    Schema.Struct({
      markedUnreadAt: Schema.NullOr(Schema.Number),
      activityAt: Schema.Number,
    }),
  ),
  liveReplies: Schema.Array(Schema.Struct({ runId: Id, text: Schema.String })),
  earlier: NullableString,
  questions: Schema.Array(OpenClawQuestion),
  approvals: Schema.Array(OpenClawApproval),
});
export const OpenClawChatUpdate = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("snapshot"), chat: OpenClawChat }),
  Schema.Struct({
    kind: Schema.Literal("progress"),
    runId: Id,
    text: Schema.String,
    replace: Schema.Boolean,
  }),
]);
const activeTarget = { ...OpenClawSessionRef.fields, sessionId: Optional(Id) };
export const OpenClawOperate = Schema.Union([
  OpenClawOrganizeConversation,
  Schema.Struct({ kind: Schema.Literal("create"), ...OpenClawAgentRef.fields, requestId: Id }),
  Schema.Struct({
    kind: Schema.Literal("read"),
    ...OpenClawSessionRef.fields,
    sessionId: Id,
    expectedMarkedUnreadAt: Schema.NullOr(Offset),
  }),
  Schema.Struct({ kind: Schema.Literal("send"), ...activeTarget, requestId: Id, text: Text }),
  Schema.Struct({ kind: Schema.Literal("stop"), ...activeTarget, runId: Id }),
  Schema.Struct({
    kind: Schema.Literal("question"),
    ...activeTarget,
    id: Id,
    answers: Schema.Record(Id, Schema.Array(bounded(8192))),
    requestId: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("approval"),
    ...activeTarget,
    id: Id,
    approvalKind: OpenClawApproval.fields.kind,
    decision: Schema.Literals(["allow-once", "deny"]),
  }),
]);
export const OpenClawReceipt = Schema.Struct({
  sessionKey: Key,
  sessionId: NullableString,
  runId: NullableString,
});
export const OpenClawSchedule = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("cron"), expr: bounded(256), tz: Optional(bounded(128)) }),
  Schema.Struct({
    kind: Schema.Literal("every"),
    everyMs: Schema.Int.check(Schema.isGreaterThan(0)),
  }),
  Schema.Struct({ kind: Schema.Literal("at"), at: bounded(100) }),
]);
export const OpenClawJob = Schema.Struct({
  id: Id,
  name: Schema.String,
  prompt: Schema.String,
  editable: Schema.Boolean,
  schedule: Schema.Union([
    OpenClawSchedule,
    Schema.Struct({ kind: Schema.Literal("other"), label: Schema.String }),
  ]),
  enabled: Schema.Boolean,
  revision: Id,
  nextRunAt: Schema.NullOr(Schema.Number),
  status: NullableString,
});
export const OpenClawJobs = Schema.Struct({
  jobs: Schema.Array(OpenClawJob),
  hasMore: Schema.Boolean,
});
export const OpenClawJobsInput = Schema.Struct(agentPage);
export const OpenClawRunsInput = Schema.Struct({
  ...OpenClawAgentRef.fields,
  jobId: Id,
  offset: Optional(Offset),
});
export const OpenClawRunRef = Schema.Union([
  Schema.Struct({ runId: Id }),
  Schema.Struct({ runAtMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) }),
]);
export const OpenClawRunHistoryInput = Schema.Struct({
  ...OpenClawAgentRef.fields,
  jobId: Id,
  run: OpenClawRunRef,
  cursor: Optional(bounded(8192)),
});
export const OpenClawRunHistory = Schema.Struct({
  messages: OpenClawChat.fields.messages,
  nextCursor: Schema.NullOr(bounded(8192)),
});
export const OpenClawRuns = Schema.Struct({
  runs: Schema.Array(
    Schema.Struct({
      id: Optional(Id),
      history: Optional(OpenClawRunRef),
      at: Schema.Number,
      status: Schema.String,
      summary: Schema.String,
      sessionKey: NullableString,
    }),
  ),
  hasMore: Schema.Boolean,
});
export const OpenClawSkills = Schema.Struct({
  skills: Schema.Array(
    Schema.Struct({
      key: Id,
      name: Schema.String,
      description: Schema.String,
      enabled: Schema.Boolean,
      editable: Schema.Boolean,
    }),
  ),
});
export const OpenClawFileInput = Schema.Struct({
  ...OpenClawAgentRef.fields,
  file: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("memory") }),
    Schema.Struct({ kind: Schema.Literal("skill"), key: Id }),
  ]),
});
export const OpenClawFile = Schema.Struct({
  content: FileContent,
  revision: NullableString,
  workspace: Schema.String,
  editable: Schema.Boolean,
});
const jobFields = { name: bounded(180), prompt: Text, schedule: OpenClawSchedule };
export const OpenClawManage = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("createJob"),
    ...OpenClawAgentRef.fields,
    ...jobFields,
    requestId: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("editJob"),
    ...OpenClawAgentRef.fields,
    ...jobFields,
    jobId: Id,
    revision: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("enableJob"),
    ...OpenClawAgentRef.fields,
    jobId: Id,
    revision: Id,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literal("removeJob"),
    ...OpenClawAgentRef.fields,
    jobId: Id,
    revision: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("saveFile"),
    ...OpenClawFileInput.fields,
    content: FileContent,
    revision: NullableString,
    workspace: bounded(4096),
  }),
  Schema.Struct({
    kind: Schema.Literal("enableSkill"),
    ...OpenClawAgentRef.fields,
    key: Id,
    enabled: Schema.Boolean,
  }),
]);
export const OpenClawAssign = Schema.Struct({
  ...OpenClawAgentRef.fields,
  projectId: ProjectId,
  sourceThreadId: ThreadId,
  requestId: Id,
  instruction: Text,
  reuseSession: Optional(Schema.Boolean),
});
export function openClawSourceMessage(input: {
  readonly text: string;
  readonly projectName: string;
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
}) {
  return `${input.text}\n\nT3 project: ${input.projectName}\nT3 thread ID: ${input.threadId}\nT3 environment ID: ${input.environmentId}`;
}
export const OpenClawSource = Schema.Struct({ threadId: ThreadId });
export const OpenClawAssignments = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      ...OpenClawSessionRef.fields,
      id: Id,
      title: Schema.String,
      status: OpenClawAssignmentStatus,
      preview: Schema.String,
      runId: NullableString,
    }),
  ),
});
export const OpenClawFileErrorDetails = Schema.Struct({
  type: Schema.Literals([
    "session_file_conflict",
    "session_file_source_changed",
    "session_file_not_found",
    "session_file_too_large",
  ]),
  reason: Optional(Schema.String),
  size: Optional(Schema.Number),
  root: Optional(Schema.String),
  source: Optional(
    Schema.Struct({
      workspaceId: Schema.String,
      root: Optional(NullableString),
      fileRoot: Optional(NullableString),
    }),
  ),
});
export class OpenClawError extends Schema.TaggedError<OpenClawError>()("OpenClawError", {
  fileDetails: Optional(OpenClawFileErrorDetails),
  reason: Schema.Literals([
    "unconfigured",
    "disconnected",
    "pairing",
    "forbidden",
    "invalid",
    "conflict",
    "missing",
    "unsupported",
    "unavailable",
    "unknown_delivery",
  ]),
}) {
  override get message(): string {
    return {
      unconfigured: "Connect an OpenClaw Gateway first.",
      disconnected: "The OpenClaw Gateway is disconnected.",
      pairing: "Approve the T3 device on the OpenClaw Gateway.",
      forbidden: "OpenClaw denied this operation.",
      invalid: "OpenClaw could not accept this request.",
      conflict: "OpenClaw changed since this view was opened. Reload and try again.",
      missing: "This OpenClaw resource is no longer available.",
      unsupported: "This Gateway does not support this operation.",
      unavailable: "The OpenClaw Gateway is unavailable.",
      unknown_delivery:
        "OpenClaw could not confirm delivery. Check the current state before retrying.",
    }[this.reason];
  }
}

const gatewayScopes = {
  read: ["operator.read", "operator.write", "operator.sessions.read", "operator.sessions.write"],
  chat: ["operator.write", "operator.sessions.write"],
  readReceipt: ["operator.write"],
  cron: ["operator.cron", "operator.write"],
  admin: [],
  approval: ["operator.approvals"],
  question: ["operator.questions"],
} satisfies Record<string, readonly string[]>;
export function openClawAllows(
  scopes: readonly string[],
  action: keyof typeof gatewayScopes,
): boolean {
  return (
    scopes.includes("operator.admin") ||
    gatewayScopes[action].some((scope) => scopes.includes(scope))
  );
}

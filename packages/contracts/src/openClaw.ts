import * as Schema from "effect/Schema";
import { EnvironmentId, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ChatAttachment, PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "./chatAttachment.ts";

const bounded = (length: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(length));
const Id = bounded(256);
const Key = bounded(1024);
export const OpenClawInstruction = bounded(32_000);
const MessageText = Schema.String.check(Schema.isMaxLength(32_000));
export const OpenClawInputAttachments = Schema.Array(ChatAttachment).check(
  Schema.isMaxLength(PROVIDER_SEND_TURN_MAX_ATTACHMENTS),
);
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
  Schema.Struct({ kind: Schema.Literal("probe"), url: bounded(2048) }),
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
    emoji: Optional(bounded(16)),
    model: Optional(bounded(256)),
  }),
]);
export const OpenClawAgent = Schema.Struct({ id: Id, name: Schema.String });

export function openClawAgentDisplayName({ id, name }: { id: string; name?: string | undefined }) {
  const label = name || id;
  return id === "main" && label === "main" ? "OpenClaw" : label;
}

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
  projectEnvironmentId: Optional(EnvironmentId),
  projectTitle: Optional(Schema.String),
  sourceThreadId: Schema.NullOr(ThreadId),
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
  pairingRequestId: Optional(Id),
  hasSavedCredential: Optional(Schema.Boolean),
  detail: NullableString,
  scopes: Schema.Array(Schema.String),
  canCreateAgent: Optional(Schema.Boolean),
  chatAttachments: Optional(Schema.Boolean),
  projectSessions: Optional(Schema.Array(OpenClawProjectSession)),
  // Older clients require a source thread on every item in projectSessions.
  nativeProjectSessions: Optional(Schema.Array(OpenClawProjectSession)),
  agents: Schema.Array(
    Schema.Struct({
      ...OpenClawAgent.fields,
      avatar: Optional(OpenClawAgentAvatar),
      mainSessionKey: Optional(Key),
      activity: Optional(OpenClawActivity),
      mainStatus: Optional(OpenClawActivity.fields.kind),
      pendingSessionKeys: Optional(Schema.Array(Key)),
      running: Optional(Schema.Boolean),
    }),
  ),
});
export function openClawProjectSessions(
  directory: typeof OpenClawDirectory.Type | null | undefined,
) {
  return directory?.nativeProjectSessions?.length
    ? [...directory.nativeProjectSessions, ...(directory.projectSessions ?? [])]
    : (directory?.projectSessions ?? []);
}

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
  "chat.message.get",
  "canvas.document.view",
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
export const OpenClawControlsInput = Schema.Struct({
  ...OpenClawAgentRef.fields,
  sessionKey: Optional(Key),
  includeModels: Optional(Schema.Boolean),
});
const EffortOption = Schema.Struct({ id: Schema.String, label: Schema.String });
export const OpenClawSessionControls = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({ id: Schema.String, name: Schema.String, levels: Schema.Array(EffortOption) }),
  ),
  sessionId: NullableString,
  model: NullableString,
  modelSource: NullableString,
  agentModel: Optional(NullableString),
  effortOverridden: Optional(Schema.Boolean),
  effort: NullableString,
  levels: Schema.Array(EffortOption),
  usedTokens: Schema.NullOr(Schema.Number),
  contextTokens: Schema.NullOr(Schema.Number),
  locked: Schema.Boolean,
  active: Schema.Boolean,
  canSet: Schema.Boolean,
  canCompact: Schema.Boolean,
  canSetDefault: Schema.Boolean,
});
export const OpenClawSetSession = Schema.Struct({
  ...OpenClawSessionRef.fields,
  sessionId: NullableString,
  change: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("model"), value: Schema.NullOr(Id) }),
    Schema.Struct({ kind: Schema.Literal("effort"), value: Schema.NullOr(bounded(64)) }),
    Schema.Struct({ kind: Schema.Literal("compact") }),
    Schema.Struct({ kind: Schema.Literal("agentModel"), value: Schema.NullOr(Id) }),
  ]),
});
export const OpenClawSetSessionResult = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("updated") }),
  Schema.Struct({
    kind: Schema.Literal("compact"),
    compacted: Schema.Boolean,
    reason: NullableString,
  }),
]);
export const isOpenClawIndependentChatKey = (key: string) =>
  /^agent:[^:]+:t3-chat-[a-f0-9]{64}$/.test(key);
export const isOpenClawProjectSessionKey = (key: string) =>
  /^agent:[^:]+:t3-project-[a-f0-9]{64}$/.test(key);
export const isOpenClawCollaborationGroupKey = (key: string) => /^agent:[^:]+:t3:group:/.test(key);
export function openClawCollaborationRoomId(sessionKey: string): string | null {
  return /^agent:[^:]+:t3:group:([a-f0-9]{64})$/.exec(sessionKey)?.[1] ?? null;
}
export const OpenClawBotOrigin = Schema.Struct({
  agentId: Id,
  sessionKey: Key,
});
export type OpenClawBotOrigin = typeof OpenClawBotOrigin.Type;
export const OpenClawStoredThreadOrigin = Schema.Struct({
  environmentId: Optional(EnvironmentId),
  ...OpenClawBotOrigin.fields,
});
export type OpenClawStoredThreadOrigin = typeof OpenClawStoredThreadOrigin.Type;
export const OpenClawVisibleSession = Schema.Struct({
  agentId: Id,
  sessionKey: Key,
  kind: Schema.Literals(["main", "chat", "project", "room"]),
  title: Schema.String,
  updatedAt: Schema.Number,
  active: Schema.Boolean,
  projectId: Optional(ProjectId),
  roomId: Optional(Id),
});
export type OpenClawVisibleSession = typeof OpenClawVisibleSession.Type;
const ConversationPreference = Schema.Struct({
  key: Key,
  pinned: Schema.NullOr(Schema.Boolean),
  settled: Schema.Boolean,
  title: Optional(NullableString),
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
const QuestionIdentity = {
  id: Id,
  expiresAtMs: Optional(Schema.Number),
  runId: Optional(Id),
};
export const OpenClawQuestion = Schema.Struct({
  ...QuestionIdentity,
  prompts: Schema.Array(
    Schema.Struct({
      id: Id,
      header: Schema.String,
      text: Schema.String,
      options: Schema.Array(Schema.String),
      optionDescriptions: Optional(Schema.Array(NullableString)),
      defaultAnswers: Optional(Schema.Array(Schema.String)),
      presentation: Optional(Schema.Literal("form")),
      answerFormat: Optional(Schema.Literal("lines")),
      url: Optional(Schema.String),
      resource: Optional(
        Schema.Struct({
          selection: Schema.Literals(["explicit", "implicit"]),
          upload: Optional(Schema.Literals(["file", "directory"])),
          preview: Schema.Boolean,
        }),
      ),
      secretStore: Optional(
        Schema.Struct({
          name: Schema.String,
          kind: Schema.Literals(["secret", "env"]),
          allowedHosts: Optional(Schema.Array(Schema.String)),
          reason: Optional(Schema.String),
          existing: Schema.Boolean,
        }),
      ),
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
  description: Optional(Schema.String),
  command: Optional(Schema.String),
  cwd: Optional(Schema.String),
  warning: Optional(Schema.String),
  host: Optional(Schema.String),
  nodeId: Optional(Schema.String),
  pluginId: Optional(Schema.String),
  toolName: Optional(Schema.String),
  severity: Optional(Schema.Literals(["info", "warning", "critical"])),
  runId: Optional(Id),
  expiresAtMs: Optional(Schema.Number),
  allowedDecisions: Optional(Schema.Array(Schema.Literals(["allow-once", "allow-always", "deny"]))),
});
export const OpenClawMediaPart = Schema.Struct({
  type: Schema.Literals(["image", "audio", "video", "file", "widget", "attachment_error"]),
  name: Schema.String,
  mimeType: Optional(Schema.String),
  sizeBytes: Optional(Schema.Number),
  preferredHeight: Optional(Schema.Int),
  reference: Optional(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("artifact"), artifactId: bounded(1024) }),
      Schema.Struct({
        kind: Schema.Literal("message-media"),
        source: bounded(1024),
        messageId: bounded(256),
      }),
      Schema.Struct({ kind: Schema.Literal("canvas"), docId: bounded(256) }),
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
export const OpenClawPeerAssistants = Schema.Struct({
  ready: Schema.Boolean,
  bindingId: NullableString,
  agents: Schema.Array(OpenClawAgent),
});
export type OpenClawPeerAssistants = typeof OpenClawPeerAssistants.Type;
export const OpenClawPeerSessionsInput = Schema.Struct({
  agentId: Optional(Id),
  limit: Optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 }))),
  origin: Optional(Schema.NullOr(OpenClawBotOrigin)),
});
export type OpenClawPeerSessionsInput = typeof OpenClawPeerSessionsInput.Type;
export const OpenClawPeerSessionsResult = Schema.Struct({
  bindingId: Id,
  origin: Schema.NullOr(OpenClawBotOrigin),
  sessions: Schema.Array(OpenClawVisibleSession),
});
export type OpenClawPeerSessionsResult = typeof OpenClawPeerSessionsResult.Type;
export const OpenClawPeerNotifyInput = Schema.Struct({
  message: OpenClawInstruction,
  status: OpenClawNotificationStatus,
  agentId: Optional(Id),
  sessionKey: Optional(Key),
  requestId: Optional(Id),
});
export type OpenClawPeerNotifyInput = typeof OpenClawPeerNotifyInput.Type;
export const OpenClawNotifyReceipt = Schema.Struct({
  bindingId: Id,
  agentId: Id,
  sessionKey: Key,
  runId: NullableString,
  status: OpenClawNotificationStatus,
});
export type OpenClawNotifyReceipt = typeof OpenClawNotifyReceipt.Type;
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
    unscopedThreadId: Optional(ThreadId),
  }),
]);
export type OpenClawMessageOrigin = typeof OpenClawMessageOrigin.Type;
const ToolCategory = Schema.Literals(["command", "read", "edit", "write", "search", "subagent"]);
export type OpenClawToolCategory = typeof ToolCategory.Type;
const ToolDiff = Schema.Struct({
  oldText: Schema.String.check(Schema.isMaxLength(16_384)),
  newText: Schema.String.check(Schema.isMaxLength(16_384)),
});
export type OpenClawToolDiff = typeof ToolDiff.Type;
export const OpenClawChatMessage = Schema.Struct({
  id: Schema.String,
  sourceMessageId: Optional(Key),
  fullSourceId: Optional(Key),
  mergedResultId: Optional(Schema.String),
  truncated: Optional(Schema.Boolean),
  stopped: Optional(Schema.Boolean),
  replyPreview: Optional(Schema.String),
  replyToId: Optional(Key),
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
        noChangeReceipt: Optional(Schema.Literal(true)),
        category: Optional(ToolCategory),
        command: Optional(Schema.String),
        filePath: Optional(Schema.String),
        diff: Optional(ToolDiff),
        exitCode: Optional(Schema.Int),
        childSessionKey: Optional(Key),
        subagentCount: Optional(Offset),
        status: Optional(Schema.Literals(["running", "completed", "failed", "blocked", "skipped"])),
      }),
      Schema.Struct({
        kind: Schema.Literal("compaction"),
        beforeTokenCount: Optional(Schema.Number),
        afterTokenCount: Optional(Schema.Number),
      }),
      Schema.Struct({
        kind: Schema.Literal("resume"),
        detail: Optional(bounded(256)),
      }),
      Schema.Struct({ kind: Schema.Literals(["reasoning", "commentary", "reset", "error"]) }),
    ]),
  ),
});
export type OpenClawChatMessage = typeof OpenClawChatMessage.Type;
const OutboxItem = Schema.Struct({
  id: Id,
  sessionId: Optional(Id),
  text: MessageText,
  attachments: OpenClawInputAttachments,
  replyToId: Optional(Key),
  revision: Offset,
  state: Schema.Literals(["queued", "sending", "failed", "unknown", "paused"]),
  error: Optional(Schema.String),
});
export const OpenClawOutboxAction = Schema.Union([
  Schema.Struct({ action: Schema.Literal("resume") }),
  Schema.Struct({
    action: Schema.Literal("enqueue"),
    requestId: Id,
    text: MessageText,
    attachments: Optional(OpenClawInputAttachments),
    replyToId: Optional(Key),
  }),
  Schema.Struct({
    action: Schema.Literal("edit"),
    itemId: Id,
    revision: Offset,
    text: MessageText,
  }),
  Schema.Struct({
    action: Schema.Literals(["earlier", "later", "remove", "sendNow", "retry"]),
    itemId: Id,
    revision: Offset,
  }),
]);
export const OpenClawLiveActivity = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("tool"), id: Id, name: Schema.NullOr(Schema.String) }),
  Schema.Struct({ kind: Schema.Literal("thinking"), id: Id, text: Schema.String }),
]);
export type OpenClawLiveActivity = typeof OpenClawLiveActivity.Type;
export function mergeOpenClawLiveActivity(
  events: readonly OpenClawLiveActivity[],
  next: OpenClawLiveActivity,
) {
  const rest = events.filter(
    (entry) => entry.kind !== next.kind || (next.kind === "tool" && entry.id !== next.id),
  );
  if (next.kind === "tool" ? !next.name : !next.text) return rest;
  return [...rest.slice(-31), next];
}

const ProgressCardStep = Schema.Struct({
  step: bounded(512),
  status: Schema.Literals(["pending", "in_progress", "completed"]),
});
const ProgressCard = Schema.Struct({
  revision: Offset,
  updatedAt: Schema.Number,
  markdown: Optional(MessageText),
  steps: Optional(Schema.Array(ProgressCardStep).check(Schema.isMaxLength(50))),
});
export type OpenClawProgressCard = typeof ProgressCard.Type;

export const OpenClawChat = Schema.Struct({
  sessionKey: Key,
  sessionId: NullableString,
  messages: Schema.Array(OpenClawChatMessage),
  activeRunIds: Schema.Array(Id),
  active: Schema.Boolean,
  progressCard: Optional(Schema.NullOr(ProgressCard)),
  inputCapabilities: Optional(
    Schema.Struct({
      attachments: Schema.Boolean,
      maxAttachmentBytes: Optional(Offset),
      maxImageBytes: Optional(Offset),
      queue: Schema.Boolean,
      steer: Schema.Boolean,
      dismiss: Schema.Boolean,
    }),
  ),
  outbox: Optional(Schema.Array(OutboxItem)),
  pendingInputs: Optional(
    Schema.Array(
      Schema.Struct({
        id: Id,
        runId: Optional(Id),
        text: MessageText,
        state: Schema.Literals(["queued", "cancelled", "interrupted"]),
        canSteer: Schema.Boolean,
      }),
    ),
  ),
  readMarker: Optional(
    Schema.Struct({
      markedUnreadAt: Schema.NullOr(Schema.Number),
      activityAt: Schema.Number,
    }),
  ),
  liveReplies: Schema.Array(
    Schema.Struct({
      runId: Id,
      text: Schema.String,
      startedAt: Optional(Schema.Number),
      thinkingEndedAt: Optional(Schema.Number),
      activity: Optional(Schema.Array(OpenClawLiveActivity)),
    }),
  ),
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
    activity: Optional(OpenClawLiveActivity),
    observedAt: Optional(Schema.Number),
    startedAt: Optional(Schema.Number),
  }),
]);
const activeTarget = { ...OpenClawSessionRef.fields, sessionId: Optional(Id) };
export const OpenClawOperate = Schema.Union([
  OpenClawOrganizeConversation,
  Schema.Struct({
    kind: Schema.Literal("rename"),
    ...OpenClawSessionRef.fields,
    title: bounded(200),
  }),
  Schema.Struct({
    kind: Schema.Literal("regenerateTitle"),
    ...OpenClawSessionRef.fields,
  }),
  Schema.Struct({
    kind: Schema.Literal("create"),
    ...OpenClawAgentRef.fields,
    requestId: Id,
    project: Optional(
      Schema.Struct({
        projectId: ProjectId,
        environmentId: Optional(EnvironmentId),
        title: Optional(bounded(200)),
        workspaceRoot: Optional(bounded(4096)),
        hostLabel: Optional(bounded(200)),
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("fork"),
    ...activeTarget,
    requestId: Id,
    title: Optional(bounded(200)),
  }),
  Schema.Struct({
    kind: Schema.Literal("refreshProgress"),
    ...activeTarget,
    requestId: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("read"),
    ...OpenClawSessionRef.fields,
    sessionId: Id,
    expectedMarkedUnreadAt: Schema.NullOr(Offset),
  }),
  Schema.Struct({
    kind: Schema.Literal("send"),
    ...activeTarget,
    requestId: Id,
    text: MessageText,
    attachments: Optional(OpenClawInputAttachments),
    replyToId: Optional(Key),
    queueMode: Optional(Schema.Literals(["followup", "steer"])),
    resumeQueue: Optional(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal("outbox"),
    ...OpenClawSessionRef.fields,
    sessionId: Id,
    change: OpenClawOutboxAction,
  }),
  Schema.Struct({
    kind: Schema.Literal("pendingInput"),
    ...OpenClawSessionRef.fields,
    sessionId: Id,
    inputId: Id,
    action: Schema.Literals(["steer", "remove", "dismiss"]),
  }),
  Schema.Struct({ kind: Schema.Literal("stop"), ...activeTarget, runId: Id }),
  Schema.Struct({ kind: Schema.Literal("stopAll"), ...OpenClawSessionRef.fields, sessionId: Id }),
  Schema.Struct({
    kind: Schema.Literal("cancelQuestion"),
    ...activeTarget,
    ...QuestionIdentity,
  }),
  Schema.Struct({
    kind: Schema.Literal("question"),
    ...activeTarget,
    ...QuestionIdentity,
    secretStoreAllowedHosts: Optional(Schema.Array(bounded(253)).check(Schema.isMaxLength(128))),
    answers: Schema.Record(
      Id,
      Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(8192))),
    ),
    requestId: Id,
  }),
  Schema.Struct({
    kind: Schema.Literal("approval"),
    ...activeTarget,
    id: Id,
    approvalKind: OpenClawApproval.fields.kind,
    decision: Schema.Literals(["allow-once", "allow-always", "deny"]),
    runId: Optional(Id),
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
  customSelection: Optional(Schema.Boolean),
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
const jobFields = { name: bounded(180), prompt: OpenClawInstruction, schedule: OpenClawSchedule };
export const OpenClawManage = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("initializeRole"),
    ...OpenClawAgentRef.fields,
    role: bounded(4096),
  }),
  Schema.Struct({ kind: Schema.Literal("inheritSkills"), ...OpenClawAgentRef.fields }),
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
  instruction: MessageText,
  attachments: Optional(OpenClawInputAttachments),
  reuseSession: Optional(Schema.Boolean),
});
export function openClawSourceMessage(input: {
  readonly text: string;
  readonly projectName: string;
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
}) {
  return `${input.text}\n\nBottega project: ${input.projectName}\nBottega thread ID: ${input.threadId}\nBottega environment ID: ${input.environmentId}`;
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
      pairing: "Approve the Bottega device on the OpenClaw Gateway.",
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

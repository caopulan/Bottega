import { msg } from "gt-i18n";
import type { projectBotDispatchBlock } from "@renaissancemind/shared/openClawComposer";
import { deriveAvailableInstanceId } from "./providerInstanceIds.ts";
import { Atom } from "effect/reactivity";
import {
  mergeOpenClawLiveActivity,
  isOpenClawIndependentChatKey,
  openClawAgentDisplayName as openClawProjectName,
  openClawSourceMessage,
} from "@renaissancemind/contracts";
import type {
  ChatAttachment,
  OpenClawAgentRef,
  OpenClawDirectoryAgent,
  OpenClawChat,
  OpenClawChatUpdate,
  OpenClawOperate,
  OpenClawSessions,
  EnvironmentId,
  ThreadId,
  OpenClawSessionRef,
} from "@renaissancemind/contracts";
import type { ComposerDispatchMode } from "./state/composerDispatch.ts";
import {
  isRecentSidebarActivity,
  selectSidebarProjectThreadPage,
} from "./state/sidebarPresentation.ts";

export const OPENCLAW_TOOL_SECTIONS = [
  "memory",
  "skills",
  "automations",
  "files",
  "usage",
  "plugins",
  "sessions",
] as const;
export type OpenClawToolSection = (typeof OPENCLAW_TOOL_SECTIONS)[number];
export type OpenClawToolsPanel = "tools" | OpenClawToolSection;
export function isOpenClawToolsPanel(value: unknown): value is OpenClawToolsPanel {
  return value === "tools" || OPENCLAW_TOOL_SECTIONS.some((section) => section === value);
}

export function openClawMainSessionKey(agent: {
  readonly id: string;
  readonly mainSessionKey?: string | undefined;
}) {
  return agent.mainSessionKey ?? `agent:${agent.id}:main`;
}

export function openClawDirectMessage(input: {
  readonly agent: { readonly id: string; readonly mainSessionKey?: string | undefined };
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly projectName: string;
  readonly requestId: string;
  readonly text: string;
}) {
  return {
    kind: "send" as const,
    agentId: input.agent.id,
    sessionKey: openClawMainSessionKey(input.agent),
    requestId: input.requestId,
    text: openClawSourceMessage(input),
  };
}

export { openClawProjectName };

export function openClawDirectoryRows(agents: readonly OpenClawDirectoryAgent[], query = "") {
  const term = query.trim().toLowerCase();
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const agent of agents) {
    const name = openClawProjectName(agent);
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  return agents
    .filter((agent) => `OpenClaw ${agent.name} ${agent.id}`.toLowerCase().includes(term))
    .map((agent) => {
      const name = openClawProjectName(agent);
      const sessionKey = openClawMainSessionKey(agent);
      return {
        agentId: agent.id,
        name,
        label: duplicates.has(name) ? `${name} (${agent.id})` : name,
        ...(agent.avatar ? { avatar: agent.avatar } : {}),
        status:
          agent.running === true
            ? "running"
            : agent.activity?.sessionKey === sessionKey
              ? agent.activity.kind
              : undefined,
        sessionKey,
      };
    });
}

export function openClawSessionRows(
  mainKey: string,
  sessions: typeof OpenClawSessions.Type.sessions,
  mainStatus?: OpenClawDirectoryAgent["mainStatus"],
  sidebar: typeof OpenClawSessions.Type.sidebar = [],
  options?: { readonly includeMain?: boolean | undefined },
) {
  const includeMain = options?.includeMain ?? true;
  const main = sessions.find((session) => session.key === mainKey);
  const preferences = new Map(sidebar.map((item) => [item.key, item]));
  return [
    ...(includeMain
      ? [
          {
            key: mainKey,
            title: "main",
            sessionId: main?.sessionId ?? null,
            active: main?.active ?? mainStatus === "running",
            unread: main?.unread ?? mainStatus === "unread",
            updatedAt: main?.updatedAt ?? 0,
            lastActivityAt: main?.lastActivityAt,
          },
        ]
      : []),
    ...sessions.filter(
      (session) => session.key !== mainKey && isOpenClawIndependentChatKey(session.key),
    ),
  ]
    .map((session) => {
      const preference = preferences.get(session.key);
      return {
        ...session,
        title: session.key === mainKey ? session.title : preference?.title || session.title,
        pinned: preference?.pinned ?? session.key === mainKey,
        settled: preference?.settled ?? false,
      };
    })
    .sort(
      (left, right) =>
        Number(right.pinned) - Number(left.pinned) ||
        Number(right.pinned && right.key === mainKey) -
          Number(left.pinned && left.key === mainKey) ||
        right.updatedAt - left.updatedAt ||
        left.key.localeCompare(right.key),
    );
}

const expandedByAgent = Atom.family((_key: string) => Atom.make(false).pipe(Atom.keepAlive));
export function openClawAgentExpanded(
  environmentId: EnvironmentId,
  agent: typeof OpenClawAgentRef.Type,
) {
  return expandedByAgent(JSON.stringify([environmentId, agent.bindingId, agent.agentId]));
}

const historyLimitByAgent = Atom.family((_key: string) => Atom.make(0).pipe(Atom.keepAlive));
export function openClawHistoryLimit(
  environmentId: EnvironmentId,
  agent: typeof OpenClawAgentRef.Type,
) {
  return historyLimitByAgent(JSON.stringify([environmentId, agent.bindingId, agent.agentId]));
}

export function selectOpenClawSessionPage(input: {
  rows: ReturnType<typeof openClawSessionRows>;
  selected?: string | undefined;
  nowMs: number;
  historyLimit: number;
}) {
  const { rows, selected, nowMs, historyLimit } = input;
  const isOpen = (row: (typeof rows)[number]) => row.key === selected;
  const page = selectSidebarProjectThreadPage({
    threads: rows.filter((row) => !row.settled),
    isDefaultVisible: (row) =>
      row.pinned ||
      isOpen(row) ||
      row.active ||
      row.unread === true ||
      isRecentSidebarActivity(row.lastActivityAt ?? row.updatedAt, nowMs),
    isOpenThread: isOpen,
    historyLimit,
  });
  return { ...page, settled: rows.filter((row) => row.settled) };
}

export interface OpenClawMessageDraft {
  readonly text: string;
  readonly requestId: string;
  readonly sessionId: string | null;
  readonly adoptSessionOnLoad?: boolean;
  readonly reply?: {
    readonly id: string;
    readonly preview: string;
    readonly author?: string | undefined;
  };
}

type AttachmentChoice = { id: string; name: string; preview?: string } & (
  | { state: "uploading" }
  | { state: "failed"; error: string }
  | { state: "ready"; attachment: ChatAttachment }
);
export type OpenClawAttachmentChoice = AttachmentChoice;
export type OpenClawChatViewOptions = {
  activityMode: "compact" | "expanded" | "hidden";
};
const OPENCLAW_COMPOSER_COMMANDS = ["new", "model", "effort", "compact"] as const;
export type OpenClawComposerCommand = (typeof OPENCLAW_COMPOSER_COMMANDS)[number];
export function openClawComposerCommandMatches(value: string, controls: boolean) {
  const query = value.trimStart().toLowerCase();
  return query.startsWith("/")
    ? OPENCLAW_COMPOSER_COMMANDS.filter(
        (command) => (controls || command === "new") && ("/" + command).startsWith(query),
      )
    : [];
}
export const openClawChatViewOptions = Atom.family((_key: string) =>
  Atom.make<OpenClawChatViewOptions>({ activityMode: "compact" }).pipe(Atom.keepAlive),
);
type AttachmentChange =
  | { kind: "add" | "replace"; row: AttachmentChoice }
  | { kind: "remove"; id: string };
const emptyAttachmentDraft: readonly AttachmentChoice[] = [];
const attachmentDrafts = Atom.make<ReadonlyMap<string, readonly AttachmentChoice[]>>(
  new Map(),
).pipe(Atom.keepAlive);
export const openClawAttachmentDraft = Atom.family((key: string) =>
  Atom.writable(
    (get) => get(attachmentDrafts).get(key) ?? emptyAttachmentDraft,
    (ctx, change: AttachmentChange) => {
      const current = ctx.get(attachmentDrafts);
      const rows = current.get(key) ?? emptyAttachmentDraft;
      if (
        change.kind !== "add" &&
        !rows.some((row) => row.id === (change.kind === "remove" ? change.id : change.row.id))
      )
        return;
      const updated =
        change.kind === "remove"
          ? rows.filter((row) => row.id !== change.id)
          : change.kind === "add"
            ? [...rows, change.row]
            : rows.map((row) => (row.id === change.row.id ? change.row : row));
      const next = new Map(current);
      if (updated.length) next.set(key, updated);
      else next.delete(key);
      ctx.set(attachmentDrafts, next);
    },
  ),
);

export const projectBotDispatchMessages = {
  thread: msg("Open an existing project thread to send to a bot."),
  offline: msg("Environment offline"),
  readOnly: msg("Limited permissions"),
  editing: msg("Open a Bot conversation from a text draft before sending."),
  loading: msg("Loading…"),
  unavailable: msg("Bot recipients are unavailable. Reconnect or select them again."),
  room: msg("OpenClaw bot collaboration is not enabled on this environment."),
  attachments: msg("Update this host to send attachments to a bot."),
} satisfies Record<NonNullable<ReturnType<typeof projectBotDispatchBlock>>, ReturnType<typeof msg>>;

export function makeOpenClawComposerRequests() {
  const requests = new Map<
    string,
    {
      signature: string;
      requestId: string;
      sending: boolean;
      attachments?: readonly ChatAttachment[];
    }
  >();
  const finish = (key: string, requestId: string, delivered: boolean) => {
    const request = requests.get(key);
    if (request?.requestId !== requestId) return;
    if (delivered) requests.delete(key);
    else request.sending = false;
  };
  return {
    begin(key: string, signature: string, newId: () => string) {
      const previous = requests.get(key);
      if (previous?.sending) return null;
      const request =
        previous?.signature === signature
          ? previous
          : { signature, requestId: newId(), sending: false };
      request.sending = true;
      requests.set(key, request);
      return request.requestId;
    },
    prepared(key: string, requestId: string) {
      const request = requests.get(key);
      return request?.requestId === requestId ? request.attachments : undefined;
    },
    keepPrepared(key: string, requestId: string, attachments: readonly ChatAttachment[]) {
      const request = requests.get(key);
      if (request?.requestId === requestId) request.attachments = attachments;
    },
    finish,
    async run(
      key: string,
      requestId: string,
      dispatch: (accepted: () => void) => Promise<void>,
      settled: () => void,
    ) {
      let delivered = false;
      try {
        await dispatch(() => {
          delivered = true;
        });
      } finally {
        finish(key, requestId, delivered);
        settled();
      }
    },
  };
}

export const openClawComposerRequests = makeOpenClawComposerRequests();

type DraftChange = { draft: OpenClawMessageDraft | null; expectedRequest?: string };
const drafts = Atom.make<ReadonlyMap<string, OpenClawMessageDraft>>(new Map()).pipe(Atom.keepAlive);
const sessionDraft = Atom.family((key: string) =>
  Atom.writable(
    (get) => get(drafts).get(key) ?? null,
    (context, change: DraftChange) => {
      const current = context.get(drafts);
      if (change.expectedRequest && current.get(key)?.requestId !== change.expectedRequest) return;
      if ((current.get(key) ?? null) === change.draft) return;
      const next = new Map(current);
      if (change.draft) next.set(key, change.draft);
      else next.delete(key);
      context.set(drafts, next);
    },
  ),
);
export function openClawChatDraft(
  environmentId: EnvironmentId,
  target: typeof OpenClawSessionRef.Type,
) {
  return sessionDraft(
    JSON.stringify([environmentId, target.bindingId, target.agentId, target.sessionKey]),
  );
}

export function editOpenClawDraft(
  previous: OpenClawMessageDraft | null | undefined,
  next: OpenClawMessageDraft,
): OpenClawMessageDraft | null {
  if (!next.text && !next.reply) return null;
  if (previous?.text === next.text && previous.reply?.id === next.reply?.id) return previous;
  return { ...next, sessionId: previous ? previous.sessionId : next.sessionId };
}

export function prepareOpenClawDraft(
  draft: OpenClawMessageDraft | null | undefined,
  session: Pick<typeof OpenClawChat.Type, "sessionId"> | null | undefined,
  attachments: readonly ChatAttachment[] = [],
) {
  if (!draft || !session || (!draft.text.trim() && !attachments.length)) return null;
  const effectiveSessionId =
    draft.adoptSessionOnLoad && draft.sessionId === null ? session.sessionId : draft.sessionId;
  if (effectiveSessionId !== session.sessionId) return { kind: "review" } as const;
  return {
    kind: "send" as const,
    requestId: draft.requestId,
    text: draft.text.trim(),
    ...(attachments.length ? { attachments } : {}),
    ...(draft.reply ? { replyToId: draft.reply.id } : {}),
    ...(effectiveSessionId === null ? {} : { sessionId: effectiveSessionId }),
  };
}

type LiveChat = typeof OpenClawChat.Type;

export function openClawQueuedInputs(chat: LiveChat) {
  return (chat.pendingInputs ?? []).filter((entry) => entry.state === "queued");
}

function currentOpenClawRunId(chat: LiveChat | null | undefined) {
  return (
    chat?.liveReplies[0]?.runId ??
    chat?.activeRunIds.find((id) => !chat.pendingInputs?.some((entry) => entry.runId === id)) ??
    null
  );
}

export function openClawTurnControls(chat: LiveChat | null | undefined) {
  const runId = currentOpenClawRunId(chat);
  const running = runId !== null;
  const held = chat?.outbox?.some(
    (entry) => entry.state === "paused" && entry.sessionId === chat.sessionId,
  );
  return {
    runId,
    running,
    canSteer:
      runId !== null &&
      chat?.inputCapabilities?.steer === true &&
      !held &&
      !chat.approvals.length &&
      !chat.questions.length,
    canResume: !running && !chat?.active && held === true,
  };
}

export function openClawComposerSubmission(
  target: typeof OpenClawSessionRef.Type,
  draft: Extract<ReturnType<typeof prepareOpenClawDraft>, { kind: "send" }>,
  mode: ComposerDispatchMode,
  queueAvailable: boolean,
): typeof OpenClawOperate.Type {
  const { sessionId, ...message } = draft;
  if (mode === "queue" && queueAvailable && sessionId) {
    return {
      ...target,
      sessionId,
      kind: "outbox",
      change: { ...message, action: "enqueue" },
    };
  }
  return {
    ...target,
    ...draft,
    ...(mode === "steer"
      ? { queueMode: "steer" }
      : {
          ...(mode === "queue" && queueAvailable && { queueMode: "followup" }),
          ...(sessionId && { resumeQueue: true }),
        }),
  };
}

export function reduceOpenClawChat(
  current: typeof OpenClawChat.Type | null,
  update: typeof OpenClawChatUpdate.Type,
): typeof OpenClawChat.Type | null {
  if (update.kind === "snapshot") return update.chat;
  if (!current) return null;
  const runId = currentOpenClawRunId(current);
  if (runId !== null && runId !== update.runId) return current;
  const prior = current.liveReplies.find((reply) => reply.runId === update.runId);
  const text = ((update.replace ? "" : (prior?.text ?? "")) + update.text).slice(-128_000);
  const next = {
    ...prior,
    runId: update.runId,
    text,
    ...(update.text &&
      prior?.activity?.some((item) => item.kind === "thinking") &&
      !prior.thinkingEndedAt &&
      update.observedAt != null && { thinkingEndedAt: update.observedAt }),
    ...(!prior?.startedAt && update.startedAt != null && { startedAt: update.startedAt }),
    ...(update.activity && {
      activity: mergeOpenClawLiveActivity(prior?.activity ?? [], update.activity),
    }),
  };
  return {
    ...current,
    active: true,
    activeRunIds: [update.runId],
    liveReplies: [next],
  };
}

export function suggestedOpenClawId(
  name: string,
  fallback: string,
  agents: readonly { id: string }[],
) {
  if (!name.trim()) return "";
  const derive = (value: string) =>
    value
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || fallback;
  return deriveAvailableInstanceId(derive, name, new Set(agents.map((agent) => agent.id)));
}

export function hasSavedOpenClawCredential(
  directory: { url: string | null; auth: string | null; hasSavedCredential?: boolean },
  url: string,
  auth: string,
) {
  if (!directory.hasSavedCredential || !directory.url || auth !== directory.auth) return false;
  try {
    return new URL(url).href === new URL(directory.url).href;
  } catch {
    return false;
  }
}

export function openClawEnvironmentLabel(
  host: { environmentId: string; label: string },
  hosts: ReadonlyArray<{ environmentId: string; label: string }>,
) {
  const duplicate = hosts.some(
    (other) => other.environmentId !== host.environmentId && other.label === host.label,
  );
  return duplicate ? host.label + " · " + host.environmentId.slice(0, 6) : host.label;
}

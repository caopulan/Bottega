import { msg } from "gt-i18n";
import type { projectBotDispatchBlock } from "@renaissancemind/shared/openClawComposer";
import { deriveAvailableInstanceId } from "./providerInstanceIds.ts";
import { Atom } from "effect/reactivity";
import { deadlineAfter } from "./clock.ts";
import {
  mergeOpenClawLiveActivity,
  isOpenClawIndependentChatKey,
  openClawAgentDisplayName as openClawProjectName,
  openClawSourceMessage,
} from "@renaissancemind/contracts";
import type {
  ChatAttachment,
  OpenClawAgentRef,
  OpenClawChatMessage,
  OpenClawDirectoryAgent,
  OpenClawChat,
  OpenClawChatUpdate,
  OpenClawOperate,
  OpenClawSessions,
  EnvironmentId,
  ThreadId,
  OpenClawSessionRef,
} from "@renaissancemind/contracts";
import type { BotTimelineMessage } from "./openClawTranscript.ts";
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
      const mainStatus =
        agent.mainStatus ??
        (agent.activity?.sessionKey === sessionKey ? agent.activity.kind : undefined);
      const waiting = mainStatus === "needs_you" || Boolean(agent.pendingSessionKeys?.length);
      return {
        agentId: agent.id,
        name,
        label: duplicates.has(name) ? `${name} (${agent.id})` : name,
        ...(agent.avatar ? { avatar: agent.avatar } : {}),
        ...(agent.pendingSessionKeys && { pendingSessionKeys: agent.pendingSessionKeys }),
        status: waiting
          ? ("needs_you" as const)
          : agent.running
            ? ("running" as const)
            : mainStatus,
        sessionKey,
      };
    });
}

export function openClawSessionRows(
  mainKey: string,
  sessions: typeof OpenClawSessions.Type.sessions,
  mainStatus?: OpenClawDirectoryAgent["mainStatus"],
  sidebar: typeof OpenClawSessions.Type.sidebar = [],
  options?: {
    readonly includeMain?: boolean | undefined;
    readonly pendingSessionKeys?: OpenClawDirectoryAgent["pendingSessionKeys"];
  },
) {
  const includeMain = options?.includeMain ?? true;
  const main = sessions.find((session) => session.key === mainKey);
  const preferences = new Map(sidebar.map((item) => [item.key, item]));
  const waiting = new Set(options?.pendingSessionKeys);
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
        needsInput: session.key === mainKey ? mainStatus === "needs_you" : waiting.has(session.key),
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
    threads: rows.filter((row) => !row.settled || row.needsInput),
    isDefaultVisible: (row) =>
      row.pinned ||
      row.needsInput ||
      isOpen(row) ||
      row.active ||
      row.unread === true ||
      isRecentSidebarActivity(row.lastActivityAt ?? row.updatedAt, nowMs),
    isOpenThread: isOpen,
    historyLimit,
  });
  return { ...page, settled: rows.filter((row) => row.settled && !row.needsInput) };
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
  | { kind: "remove"; id: string }
  | { kind: "clear" };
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
      if (change.kind === "clear") {
        if (!rows.length) return;
        const next = new Map(current);
        next.delete(key);
        ctx.set(attachmentDrafts, next);
        return;
      }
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

export function isOpenClawGatewayConfigured(
  directory: { readonly state: string; readonly bindingId: string | null } | null | undefined,
): boolean {
  return Boolean(
    directory &&
    (directory.bindingId !== null || directory.state === "ready" || directory.state === "pairing"),
  );
}

export function preferredOpenClawEnvironmentId(input: {
  readonly ids: readonly EnvironmentId[];
  readonly explicit?: string | null | undefined;
  readonly candidates?: ReadonlyArray<string | null | undefined>;
  readonly isConfigured: (environmentId: EnvironmentId) => boolean;
}): EnvironmentId | undefined {
  const { ids, explicit, candidates = [], isConfigured } = input;
  if (explicit) {
    const matched = ids.find((id) => id === explicit);
    if (matched !== undefined) return matched;
  }
  const ordered = [
    ...candidates.flatMap((candidate) => {
      const matched = candidate ? ids.find((id) => id === candidate) : undefined;
      return matched !== undefined ? [matched] : [];
    }),
    ...ids,
  ];
  return ordered.find(isConfigured) ?? ordered[0];
}

export interface OpenClawHistoryState {
  readonly sessionId: string | null;
  readonly retainedMessages: readonly OpenClawChatMessage[];
  readonly earlier: string | null;
  readonly visitedCursors: readonly string[];
}

export interface OpenClawHistoryPage {
  readonly sessionId: string | null;
  readonly messages: readonly OpenClawChatMessage[];
  readonly earlier: string | null;
}

function dedupeOpenClawMessages(
  messages: readonly OpenClawChatMessage[],
): readonly OpenClawChatMessage[] {
  if (messages.length <= 1) return messages;
  const absorbed = new Set<string>();
  for (const message of messages) {
    if (message.mergedResultId) absorbed.add(message.mergedResultId);
  }
  const seen = new Set<string>();
  let changed = false;
  const deduped: OpenClawChatMessage[] = [];
  for (const message of messages) {
    if (seen.has(message.id) || absorbed.has(message.id)) {
      changed = true;
      continue;
    }
    seen.add(message.id);
    deduped.push(message);
  }
  return changed ? deduped : messages;
}

export function overlayOpenClawLiveMessages(
  retained: readonly OpenClawChatMessage[],
  liveMessages: readonly OpenClawChatMessage[],
): readonly OpenClawChatMessage[] {
  if (retained.length === 0) return dedupeOpenClawMessages(liveMessages);
  if (liveMessages.length === 0) return dedupeOpenClawMessages(retained);

  const retainedIndexById = new Map<string, number>();
  const retainedAbsorbedIndex = new Map<string, number>();
  const retainedIndexBySourceId = new Map<string, number>();
  for (let i = 0; i < retained.length; i++) {
    const message = retained[i]!;
    if (!retainedIndexById.has(message.id)) retainedIndexById.set(message.id, i);
    if (message.mergedResultId && !retainedAbsorbedIndex.has(message.mergedResultId)) {
      retainedAbsorbedIndex.set(message.mergedResultId, i);
    }
    if (message.sourceMessageId && !retainedIndexBySourceId.has(message.sourceMessageId)) {
      retainedIndexBySourceId.set(message.sourceMessageId, i);
    }
  }

  for (let j = 0; j < liveMessages.length; j++) {
    const liveMessage = liveMessages[j]!;
    const k = retainedIndexById.get(liveMessage.id);
    if (k !== undefined) {
      if (k === 0) return dedupeOpenClawMessages(liveMessages);
      return dedupeOpenClawMessages([...retained.slice(0, k), ...liveMessages.slice(j)]);
    }
    const absorbedAt = retainedAbsorbedIndex.get(liveMessage.id);
    if (absorbedAt !== undefined) {
      return dedupeOpenClawMessages([
        ...retained.slice(0, absorbedAt + 1),
        ...liveMessages.slice(j + 1),
      ]);
    }
  }

  for (let j = 0; j < liveMessages.length; j++) {
    const sourceId = liveMessages[j]!.sourceMessageId;
    if (!sourceId) continue;
    const k = retainedIndexBySourceId.get(sourceId);
    if (k !== undefined) {
      if (k === 0) return dedupeOpenClawMessages(liveMessages);
      return dedupeOpenClawMessages([...retained.slice(0, k), ...liveMessages.slice(j)]);
    }
  }

  return dedupeOpenClawMessages([...retained, ...liveMessages]);
}

export function mergeOpenClawChatHistory(
  live: Pick<LiveChat, "sessionId" | "messages" | "earlier">,
  history: OpenClawHistoryState | null | undefined,
): {
  readonly messages: readonly OpenClawChatMessage[];
  readonly earlier: string | null;
} {
  if (!history || history.sessionId !== live.sessionId) {
    return { messages: live.messages, earlier: live.earlier };
  }
  return {
    messages: overlayOpenClawLiveMessages(history.retainedMessages, live.messages),
    earlier: history.earlier,
  };
}

export function prependOpenClawHistoryPage(
  history: OpenClawHistoryState | null | undefined,
  live: Pick<LiveChat, "sessionId" | "messages" | "earlier">,
  cursor: string,
  page: OpenClawHistoryPage,
): { readonly state: OpenClawHistoryState | null; readonly added: number } {
  if (page.sessionId !== live.sessionId) {
    return { state: history ?? null, added: 0 };
  }
  const activeHistory = history?.sessionId === live.sessionId ? history : null;
  const base = overlayOpenClawLiveMessages(activeHistory?.retainedMessages ?? [], live.messages);
  const baseIds = new Set(base.map((message) => message.id));
  const baseSourceIds = new Set(
    base.flatMap((message) => (message.sourceMessageId ? [message.sourceMessageId] : [])),
  );
  const cutById = page.messages.findIndex((message) => baseIds.has(message.id));
  const cut =
    cutById >= 0
      ? cutById
      : page.messages.findIndex(
          (message) =>
            message.sourceMessageId !== undefined && baseSourceIds.has(message.sourceMessageId),
        );
  const rawPrefix = cut < 0 ? page.messages : page.messages.slice(0, cut);
  // Guard against a Gateway window reset returning a strictly newer page as "earlier" history.
  const newestBaseAt = base.at(-1)?.at ?? 0;
  const oldestBaseAt = base[0]?.at ?? 0;
  const oldestPrefixAt = rawPrefix[0]?.at ?? 0;
  const isResetNewerPage =
    cut < 0 &&
    rawPrefix.length > 0 &&
    base.length > 0 &&
    oldestBaseAt > 0 &&
    newestBaseAt > 0 &&
    oldestPrefixAt > newestBaseAt;
  const prefix = isResetNewerPage ? [] : dedupeOpenClawMessages(rawPrefix);
  const retainedMessages = prefix.length > 0 ? dedupeOpenClawMessages([...prefix, ...base]) : base;
  const priorVisited = activeHistory?.visitedCursors ?? [];
  const visitedCursors = priorVisited.includes(cursor) ? priorVisited : [...priorVisited, cursor];
  const earlier =
    !isResetNewerPage && page.earlier !== null && !visitedCursors.includes(page.earlier)
      ? page.earlier
      : null;
  return {
    state: {
      sessionId: live.sessionId,
      retainedMessages,
      earlier,
      visitedCursors,
    },
    added: Math.max(0, retainedMessages.length - base.length),
  };
}

const OPENCLAW_EMPTY_PAGE_CONTINUATION_LIMIT = 5;
const OPENCLAW_REPLY_LOOKUP_PAGE_LIMIT = 50;

export async function loadOpenClawEarlierHistory(input: {
  readonly history: OpenClawHistoryState | null | undefined;
  readonly live: Pick<LiveChat, "sessionId" | "messages" | "earlier">;
  readonly readPage: (cursor: string, signal?: AbortSignal) => Promise<OpenClawHistoryPage | null>;
  readonly signal?: AbortSignal | undefined;
}): Promise<
  | { readonly status: "loaded"; readonly state: OpenClawHistoryState | null }
  | { readonly status: "cancelled" }
  | { readonly status: "failed" }
> {
  let current = input.history?.sessionId === input.live.sessionId ? input.history : null;
  let cursor = current ? current.earlier : input.live.earlier;
  if (!cursor) return { status: "loaded", state: current };
  for (let hop = 0; hop < OPENCLAW_EMPTY_PAGE_CONTINUATION_LIMIT && cursor !== null; hop++) {
    const page = await input.readPage(cursor, input.signal).catch((error: unknown) => {
      if (input.signal?.aborted) return null;
      throw error;
    });
    if (input.signal?.aborted) return { status: "cancelled" };
    if (!page || page.sessionId !== input.live.sessionId) return { status: "failed" };
    const merged = prependOpenClawHistoryPage(current, input.live, cursor, page);
    current = merged.state;
    if (merged.added > 0 || !current?.earlier) {
      return { status: "loaded", state: current };
    }
    cursor = current.earlier;
  }
  return { status: "loaded", state: current };
}

export async function loadOpenClawHistoryUntilMessage(input: {
  readonly targetSourceMessageId: string;
  readonly history: OpenClawHistoryState | null | undefined;
  readonly live: Pick<LiveChat, "sessionId" | "messages" | "earlier">;
  readonly readPage: (cursor: string, signal?: AbortSignal) => Promise<OpenClawHistoryPage | null>;
  readonly signal?: AbortSignal | undefined;
}): Promise<
  | { readonly status: "found"; readonly state: OpenClawHistoryState | null }
  | { readonly status: "missing"; readonly state: OpenClawHistoryState | null }
  | { readonly status: "cancelled" }
> {
  let current = input.history?.sessionId === input.live.sessionId ? input.history : null;
  if (
    mergeOpenClawChatHistory(input.live, current).messages.some(
      (message) => message.sourceMessageId === input.targetSourceMessageId,
    )
  ) {
    return { status: "found", state: current };
  }
  let cursor = current ? current.earlier : input.live.earlier;
  for (let step = 0; step < OPENCLAW_REPLY_LOOKUP_PAGE_LIMIT && cursor !== null; step++) {
    const page = await input.readPage(cursor, input.signal).catch((error: unknown) => {
      if (input.signal?.aborted) return null;
      throw error;
    });
    if (input.signal?.aborted) return { status: "cancelled" };
    if (!page || page.sessionId !== input.live.sessionId) {
      return { status: "missing", state: current };
    }
    const merged = prependOpenClawHistoryPage(current, input.live, cursor, page);
    current = merged.state;
    if (
      page.messages.some((message) => message.sourceMessageId === input.targetSourceMessageId) ||
      mergeOpenClawChatHistory(input.live, current).messages.some(
        (message) => message.sourceMessageId === input.targetSourceMessageId,
      )
    ) {
      return { status: "found", state: current };
    }
    cursor = current?.earlier ?? null;
  }
  return { status: "missing", state: current };
}

export interface OpenClawOptimisticSend {
  readonly requestId: string;
  readonly sessionId: string | null;
  readonly kind: "message" | "outbox";
  readonly submission: typeof OpenClawOperate.Type;
  readonly text: string;
  readonly attachments: readonly ChatAttachment[];
  readonly reply?:
    | {
        readonly id: string;
        readonly preview: string;
        readonly author?: string | undefined;
      }
    | undefined;
  readonly createdAt: number;
  readonly baselineMessageIds: ReadonlySet<string>;
  readonly baselinePendingIds: ReadonlySet<string>;
  readonly status: "sending" | "sent" | "failed";
  readonly runId: string | null;
  readonly error: string | null;
  readonly startsRun: boolean;
}

export function createOpenClawOptimisticSend(input: {
  readonly requestId: string;
  readonly sessionId: string | null;
  readonly kind: "message" | "outbox";
  readonly submission: typeof OpenClawOperate.Type;
  readonly text: string;
  readonly attachments: readonly ChatAttachment[];
  readonly reply?:
    | {
        readonly id: string;
        readonly preview: string;
        readonly author?: string | undefined;
      }
    | undefined;
  readonly baselineMessageIds: ReadonlySet<string>;
  readonly baselinePendingIds: ReadonlySet<string>;
  readonly startsRun: boolean;
}): OpenClawOptimisticSend {
  return {
    ...input,
    createdAt: deadlineAfter(0),
    status: "sending",
    runId: null,
    error: null,
  };
}

function normalizeOpenClawMessageText(value: string): string {
  const trimmed = value.replace(/\r\n?/g, "\n").trim();
  return trimmed.length <= 32_000 ? trimmed : trimmed.slice(0, 31_999) + "…";
}

function openClawUserMessageBody(message: OpenClawChatMessage): string {
  const parts = message.presentation?.kind === "content" ? message.presentation.parts : undefined;
  return parts?.some((part) => part.type !== "text")
    ? parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
    : message.text;
}

function openClawMessageHasMedia(message: OpenClawChatMessage): boolean {
  return (
    message.presentation?.kind === "content" &&
    message.presentation.parts.some((part) => part.type !== "text")
  );
}

function isMediaPlaceholderBody(text: string): boolean {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    lines.length > 0 &&
    lines.every((line) => /^\[(?:Image|Audio|Video|File)(?:: [^\]]+)?\]$/u.test(line))
  );
}

function openClawOptimisticMessageMatches(
  candidate: OpenClawChatMessage,
  entry: OpenClawOptimisticSend,
): boolean {
  if (candidate.role !== "user" || candidate.source) return false;
  if (entry.runId !== null && candidate.runId !== undefined && candidate.runId === entry.runId) {
    return true;
  }
  if (
    candidate.origin &&
    !(candidate.origin.kind === "t3-session" && candidate.origin.via === "user")
  ) {
    return false;
  }
  if (entry.reply && candidate.replyToId && candidate.replyToId !== entry.reply.id) {
    return false;
  }
  const expectedText = normalizeOpenClawMessageText(entry.text);
  const actualText = normalizeOpenClawMessageText(openClawUserMessageBody(candidate));
  if (!expectedText && entry.attachments.length > 0) {
    return openClawMessageHasMedia(candidate) || isMediaPlaceholderBody(actualText);
  }
  if (expectedText === actualText) return true;
  if (entry.attachments.length > 0 && actualText.startsWith(expectedText)) {
    const trailing = actualText.slice(expectedText.length).trim();
    if (trailing && isMediaPlaceholderBody(trailing)) return true;
  }
  return false;
}

export interface PresentedOpenClawChat {
  readonly chat: Omit<LiveChat, "messages" | "earlier"> & {
    readonly messages: readonly BotTimelineMessage[];
    readonly earlier: string | null;
  };
  readonly acknowledgedRequestIds: readonly string[];
}

export function presentOpenClawChat(
  live: LiveChat,
  history: OpenClawHistoryState | null | undefined,
  optimisticSends: readonly OpenClawOptimisticSend[],
  environmentId: EnvironmentId,
): PresentedOpenClawChat {
  const merged = mergeOpenClawChatHistory(live, history);
  if (optimisticSends.length === 0) {
    return {
      chat: { ...live, messages: merged.messages, earlier: merged.earlier },
      acknowledgedRequestIds: [],
    };
  }

  const outboxIds = new Set((live.outbox ?? []).map((item) => item.id));
  const claimedMessageIds = new Set<string>();
  const claimedPendingIds = new Set<string>();
  const acknowledgedRequestIds: string[] = [];
  const optimisticMessages: BotTimelineMessage[] = [];
  const optimisticOutbox: NonNullable<LiveChat["outbox"]>[number][] = [];
  let optimisticRun: { readonly runId: string; readonly startedAt: number } | null = null;

  const findMatchingLiveMessage = (entry: OpenClawOptimisticSend) => {
    const match = merged.messages.find(
      (message) =>
        !entry.baselineMessageIds.has(message.id) &&
        !claimedMessageIds.has(message.id) &&
        openClawOptimisticMessageMatches(message, entry),
    );
    if (match) {
      claimedMessageIds.add(match.id);
      return match;
    }
    const pending = (live.pendingInputs ?? []).find(
      (item) =>
        item.state === "queued" &&
        !entry.baselinePendingIds.has(item.id) &&
        !claimedPendingIds.has(item.id) &&
        ((entry.runId !== null && item.runId === entry.runId) ||
          (Boolean(entry.text.trim()) &&
            normalizeOpenClawMessageText(item.text) === normalizeOpenClawMessageText(entry.text))),
    );
    if (pending) {
      claimedPendingIds.add(pending.id);
      return pending;
    }
    return null;
  };

  for (const entry of optimisticSends) {
    if (entry.sessionId !== null && live.sessionId !== null && entry.sessionId !== live.sessionId) {
      acknowledgedRequestIds.push(entry.requestId);
      continue;
    }

    if (entry.kind === "outbox") {
      if (outboxIds.has(entry.requestId) || findMatchingLiveMessage(entry) !== null) {
        acknowledgedRequestIds.push(entry.requestId);
        continue;
      }
      if (entry.status === "failed") {
        optimisticMessages.push({
          id: `optimistic:${entry.requestId}`,
          role: "user",
          at: entry.createdAt,
          text: entry.text,
          ...(entry.reply && {
            replyToId: entry.reply.id,
            replyPreview: entry.reply.preview,
          }),
          ...(entry.attachments.length > 0 && {
            uploads: { environmentId, files: entry.attachments },
          }),
          delivery: {
            status: "failed",
            error: entry.error,
            requestId: entry.requestId,
          },
        });
      } else {
        optimisticOutbox.push({
          id: entry.requestId,
          sessionId: entry.sessionId ?? live.sessionId ?? "",
          text: entry.text,
          revision: 0,
          state: "sending",
          attachments: entry.attachments,
          ...(entry.reply && { replyToId: entry.reply.id }),
        });
      }
      continue;
    }

    const runAlreadyPersisted =
      entry.runId !== null &&
      merged.messages.some((m) => m.runId === entry.runId && m.role !== "user");
    const matched = findMatchingLiveMessage(entry);
    if (matched !== null || (entry.status === "sent" && runAlreadyPersisted)) {
      const needsSyntheticWorking =
        matched !== null &&
        entry.startsRun &&
        entry.status === "sending" &&
        live.activeRunIds.length === 0 &&
        live.liveReplies.length === 0;
      if (!needsSyntheticWorking) {
        acknowledgedRequestIds.push(entry.requestId);
      } else if (optimisticRun === null) {
        optimisticRun = {
          runId: entry.runId ?? `optimistic-run:${entry.requestId}`,
          startedAt: entry.createdAt,
        };
      }
      continue;
    }

    optimisticMessages.push({
      id: `optimistic:${entry.requestId}`,
      role: "user",
      at: entry.createdAt,
      text: entry.text,
      ...(entry.reply && {
        replyToId: entry.reply.id,
        replyPreview: entry.reply.preview,
      }),
      ...(entry.attachments.length > 0 && {
        uploads: { environmentId, files: entry.attachments },
      }),
      delivery:
        entry.status === "failed"
          ? {
              status: "failed",
              error: entry.error,
              requestId: entry.requestId,
            }
          : { status: "sending" },
    });

    if (entry.startsRun && entry.status !== "failed" && optimisticRun === null) {
      if (!runAlreadyPersisted) {
        optimisticRun = {
          runId: entry.runId ?? `optimistic-run:${entry.requestId}`,
          startedAt: entry.createdAt,
        };
      }
    }
  }

  const needsOptimisticLiveReply =
    optimisticRun !== null && live.activeRunIds.length === 0 && live.liveReplies.length === 0;

  return {
    chat: {
      ...live,
      messages:
        optimisticMessages.length > 0
          ? [...merged.messages, ...optimisticMessages]
          : merged.messages,
      earlier: merged.earlier,
      ...(optimisticOutbox.length > 0 && {
        outbox: [...(live.outbox ?? []), ...optimisticOutbox],
      }),
      ...(needsOptimisticLiveReply && optimisticRun !== null
        ? {
            active: true,
            activeRunIds: [optimisticRun.runId],
            liveReplies: [
              {
                runId: optimisticRun.runId,
                text: "",
                startedAt: optimisticRun.startedAt,
              },
            ],
          }
        : {}),
    },
    acknowledgedRequestIds,
  };
}

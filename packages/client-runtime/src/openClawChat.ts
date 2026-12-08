import { Atom } from "effect/reactivity";
import { isOpenClawIndependentChatKey, openClawSourceMessage } from "@t3tools/contracts";
import type {
  OpenClawAgent,
  OpenClawAgentRef,
  OpenClawDirectoryAgent,
  OpenClawChat,
  OpenClawChatUpdate,
  OpenClawSessions,
  EnvironmentId,
  ThreadId,
  OpenClawSessionRef,
} from "@t3tools/contracts";
import {
  isRecentSidebarActivity,
  selectSidebarProjectThreadPage,
} from "./state/sidebarPresentation.ts";

export const OPENCLAW_TOOL_SECTIONS = [
  "files",
  "usage",
  "plugins",
  "automations",
  "memory",
  "skills",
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

export function openClawProjectName(agent: typeof OpenClawAgent.Type) {
  return agent.id === "main" && agent.name === "main" ? "OpenClaw" : agent.name;
}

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
) {
  const main = sessions.find((session) => session.key === mainKey);
  const preferences = new Map(sidebar.map((item) => [item.key, item]));
  return [
    {
      key: mainKey,
      title: "main",
      sessionId: main?.sessionId ?? null,
      active: main?.active ?? mainStatus === "running",
      unread: main?.unread ?? mainStatus === "unread",
      updatedAt: main?.updatedAt ?? 0,
      lastActivityAt: main?.lastActivityAt,
    },
    ...sessions.filter(
      (session) => session.key !== mainKey && isOpenClawIndependentChatKey(session.key),
    ),
  ]
    .map((session) => {
      const preference = preferences.get(session.key);
      return {
        ...session,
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
}

export function makeOpenClawComposerRequests() {
  const requests = new Map<string, { text: string; requestId: string; sending: boolean }>();
  return {
    begin(key: string, text: string, newId: () => string) {
      const previous = requests.get(key);
      if (previous?.sending) return null;
      const requestId = previous?.text === text ? previous.requestId : newId();
      requests.set(key, { text, requestId, sending: true });
      return requestId;
    },
    finish(key: string, requestId: string, delivered: boolean) {
      const previous = requests.get(key);
      if (previous?.requestId !== requestId) return;
      if (delivered) requests.delete(key);
      else requests.set(key, { ...previous, sending: false });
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
  if (!next.text) return null;
  if (previous?.text === next.text) return previous;
  return { ...next, sessionId: previous ? previous.sessionId : next.sessionId };
}

export function prepareOpenClawDraft(
  draft: OpenClawMessageDraft | null | undefined,
  session: Pick<typeof OpenClawChat.Type, "sessionId"> | null | undefined,
) {
  if (!draft || !session || !draft.text.trim()) return null;
  if (draft.sessionId !== session.sessionId) return { kind: "review" } as const;
  return {
    kind: "send" as const,
    requestId: draft.requestId,
    text: draft.text.trim(),
    ...(draft.sessionId === null ? {} : { sessionId: draft.sessionId }),
  };
}

export function reduceOpenClawChat(
  current: typeof OpenClawChat.Type | null,
  update: typeof OpenClawChatUpdate.Type,
): typeof OpenClawChat.Type | null {
  if (update.kind === "snapshot") return update.chat;
  if (!current) return null;
  const prior = current.liveReplies.find((reply) => reply.runId === update.runId);
  const text = ((update.replace ? "" : (prior?.text ?? "")) + update.text).slice(-128_000);
  const next = { runId: update.runId, text };
  return {
    ...current,
    active: true,
    activeRunIds: current.activeRunIds.includes(update.runId)
      ? current.activeRunIds
      : [...current.activeRunIds, update.runId],
    liveReplies: prior
      ? current.liveReplies.map((reply) => (reply === prior ? next : reply))
      : [...current.liveReplies, next],
  };
}

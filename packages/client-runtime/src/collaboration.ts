import { Atom } from "effect/reactivity";
import * as DateTime from "effect/DateTime";
import { openClawComposerTargets } from "@t3tools/shared/openClawComposer";
import { scopedThreadKey } from "./environment/scoped.ts";
import type {
  CollaborationAgentRef,
  CollaborationMember,
  CollaborationProposal,
  CollaborationRoom,
  CollaborationRoomSnapshot,
  CollaborationRoomUpdate,
  ComposerContextRecord,
  EnvironmentId,
  ProjectId,
  ThreadId,
  OpenClawProjectSession,
  OpenClawAgentAvatar,
  OpenClawDirectory,
} from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "./state/models.ts";
import type { SidebarThreadStatus } from "./state/sidebarPresentation.ts";
import { sortActiveThreadsByOrderKey, sortSettledThreads } from "./state/threadSort.ts";
import { sortInboxThreadsByReturn, sortWorkingThreadsBySend } from "./state/threadInbox.ts";

export { resolveCollaborationMentions } from "@t3tools/shared/collaborationMentions";

export const MAX_COLLABORATION_MEMBERS = 16;

export function collaborationAgentKey(agent: CollaborationAgentRef): string {
  return JSON.stringify([agent.environmentId, agent.bindingId, agent.agentId]);
}

export function defaultCollaborationRoomTitle(
  agentNames: readonly string[],
  fallback = "Bot chat",
): string {
  const names = agentNames.map((name) => name.trim()).filter((name) => name.length > 0);
  if (names.length === 0) return fallback.slice(0, 180);
  if (names.length === 1) return names[0]!.slice(0, 180);
  if (names.length === 2) return `${names[0]}, ${names[1]}`.slice(0, 180);
  return `${names[0]}, ${names[1]} +${names.length - 2}`.slice(0, 180);
}

export function findWorkerCollaborationRoom(
  rooms: readonly CollaborationRoom[],
  threadId: ThreadId,
): CollaborationRoom | null {
  const matching = rooms
    .filter((room) => room.workerThreadId === threadId)
    .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
  return matching.find((room) => !room.archived) ?? matching[0] ?? null;
}

export function collaborationRoomRunning(room: CollaborationRoom): boolean {
  return !room.archived && room.members.some((member) => member.state === "running");
}

export type ScopedOpenClawProjectSession = OpenClawProjectSession & {
  readonly environmentId: EnvironmentId;
  readonly avatar?: OpenClawAgentAvatar;
  readonly agentName?: string;
};

export interface ProjectBotConversationData {
  readonly sessions: ReadonlyArray<ScopedOpenClawProjectSession>;
  readonly rooms: ReadonlyArray<CollaborationRoom & { readonly environmentId: EnvironmentId }>;
}

export function projectBotSessionsFromDirectory(
  environmentId: EnvironmentId,
  directory: typeof OpenClawDirectory.Type | undefined,
): ScopedOpenClawProjectSession[] {
  const agents = new Map(directory?.agents.map((agent) => [agent.id, agent]));
  return (directory?.projectSessions ?? []).map((session) => {
    const agent =
      session.bindingId === directory?.bindingId ? agents.get(session.agentId) : undefined;
    return {
      ...session,
      environmentId,
      ...(agent ? { agentName: agent.name } : {}),
      ...(agent?.avatar ? { avatar: agent.avatar } : {}),
    };
  });
}

export function projectBotSessionKey(session: ScopedOpenClawProjectSession): string {
  return `openclaw:${session.environmentId}:${session.id}`;
}

const iso = (at: number) => DateTime.formatIso(DateTime.makeUnsafe(at));

export interface SidebarBotSession {
  readonly kind: "openclaw";
  readonly id: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly latestUserMessageAt: string;
  readonly latestUserAuthoredMessageAt: string;
  readonly settledAt: string | null;
  readonly unsettledAt: string | null;
  readonly session: ScopedOpenClawProjectSession;
}

export type SidebarConversation = EnvironmentThreadShell | SidebarBotSession;

export function isSidebarBotSession(row: SidebarConversation): row is SidebarBotSession {
  return "kind" in row && row.kind === "openclaw";
}

export function isSidebarThreadSession(row: SidebarConversation): row is EnvironmentThreadShell {
  return !isSidebarBotSession(row);
}

export function sidebarBotSession(session: ScopedOpenClawProjectSession): SidebarBotSession {
  const latestUserMessageAt = iso(session.sidebar?.latestUserMessageAt ?? session.createdAt);
  return {
    kind: "openclaw",
    id: session.id,
    environmentId: session.environmentId,
    projectId: session.projectId,
    title: session.title,
    createdAt: iso(session.createdAt),
    updatedAt: iso(session.sidebar?.updatedAt ?? session.createdAt),
    latestUserMessageAt,
    latestUserAuthoredMessageAt: latestUserMessageAt,
    settledAt: session.sidebar?.settledAt == null ? null : iso(session.sidebar.settledAt),
    unsettledAt: session.sidebar?.unsettledAt == null ? null : iso(session.sidebar.unsettledAt),
    session,
  };
}

export function sidebarConversationKey(row: SidebarConversation): string {
  return isSidebarBotSession(row)
    ? projectBotSessionKey(row.session)
    : scopedThreadKey({ environmentId: row.environmentId, threadId: row.id });
}

export function sidebarBotSessionActive(row: SidebarBotSession, nowMs: number): boolean {
  return (
    openClawProjectSessionRunning(row.session) ||
    row.session.status === "needs_you" ||
    row.session.activity === "unread" ||
    row.session.activity === "failed" ||
    Math.max(Date.parse(row.updatedAt), Date.parse(row.unsettledAt ?? row.updatedAt)) >=
      nowMs - 60 * 60_000
  );
}

export function sidebarBotSessionStatus(
  session: ScopedOpenClawProjectSession,
): SidebarThreadStatus {
  if (session.status === "needs_you") return "input";
  if (session.status === "failed") return "failed";
  if (openClawProjectSessionRunning(session)) return "working";
  return "ready";
}

type FolderDot = "attention" | "failed" | "unread" | "working";

export function mergeSidebarFolderDot(
  normal: FolderDot | null,
  bots: readonly SidebarBotSession[],
): FolderDot | null {
  const dots = new Set<FolderDot | null>([normal]);
  for (const { session } of bots) {
    const status = sidebarBotSessionStatus(session);
    if (status === "input") dots.add("attention");
    else if (status === "failed") dots.add("failed");
    else if (session.activity === "unread") dots.add("unread");
    else if (status === "working") dots.add("working");
  }
  const priority: FolderDot[] = ["attention", "failed", "unread", "working"];
  return priority.find((dot) => dots.has(dot)) ?? null;
}

export function mergeSidebarActiveConversations(
  threads: readonly EnvironmentThreadShell[],
  bots: readonly SidebarBotSession[],
  workingShelf: boolean,
  observedReturnAt?: (thread: EnvironmentThreadShell) => number | undefined,
): SidebarConversation[] {
  if (bots.length === 0) return [...threads];
  const rows: SidebarConversation[] = [...threads, ...bots];
  const ordered = workingShelf
    ? sortInboxThreadsByReturn(rows, (row) =>
        isSidebarBotSession(row) ? Date.parse(row.updatedAt) : observedReturnAt?.(row),
      )
    : sortActiveThreadsByOrderKey(rows);
  // The thread list may have a pending drag order that has not reached its server yet.
  let threadIndex = 0;
  return ordered.map((row) => (isSidebarBotSession(row) ? row : threads[threadIndex++]!));
}

export function mergeSidebarWorkingConversations(
  threads: readonly EnvironmentThreadShell[],
  bots: readonly SidebarBotSession[],
): SidebarConversation[] {
  return bots.length === 0
    ? [...threads]
    : sortWorkingThreadsBySend<SidebarConversation>([...threads, ...bots]);
}

export function mergeSidebarSettledConversations(
  threads: readonly EnvironmentThreadShell[],
  bots: readonly SidebarBotSession[],
): SidebarConversation[] {
  return bots.length === 0
    ? [...threads]
    : sortSettledThreads<SidebarConversation>([...threads, ...bots]);
}

export function openClawProjectSessionRunning(session: OpenClawProjectSession): boolean {
  return session.status === "running" || session.status === "pending";
}

export function linkedBotRunningThreadKeys(data: ProjectBotConversationData): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const session of data.sessions) {
    if (openClawProjectSessionRunning(session)) {
      keys.add(
        scopedThreadKey({ environmentId: session.environmentId, threadId: session.sourceThreadId }),
      );
    }
  }
  for (const room of data.rooms) {
    if (room.workerThreadId && collaborationRoomRunning(room)) {
      keys.add(
        scopedThreadKey({ environmentId: room.environmentId, threadId: room.workerThreadId }),
      );
    }
  }
  return keys;
}

export function linkedBotConversationRunning(
  sourceThreadId: ThreadId,
  sessions: readonly OpenClawProjectSession[],
  rooms: readonly CollaborationRoom[],
): boolean {
  return (
    sessions.some(
      (session) =>
        session.sourceThreadId === sourceThreadId && openClawProjectSessionRunning(session),
    ) ||
    rooms.some((room) => room.workerThreadId === sourceThreadId && collaborationRoomRunning(room))
  );
}

export function filterCollaborationRooms(
  rooms: readonly CollaborationRoom[],
  options: {
    readonly query?: string | undefined;
    readonly archived?: boolean | undefined;
    readonly projectId?: ProjectId | "none" | "all" | undefined;
  } = {},
): CollaborationRoom[] {
  const term = (options.query ?? "").trim().toLowerCase();
  const archived = options.archived ?? false;
  const projectFilter = options.projectId ?? "all";
  return rooms
    .filter((room) => {
      if (room.archived !== archived) return false;
      if (projectFilter === "none" && room.projectId !== null) return false;
      if (projectFilter !== "all" && projectFilter !== "none" && room.projectId !== projectFilter) {
        return false;
      }
      if (!term) return true;
      const haystack = [
        room.title,
        room.lastMessage ?? "",
        ...room.members.flatMap((member) => [member.name, member.agent.agentId]),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    })
    .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
}

export function toggleCollaborationMentionIds(
  selected: readonly string[],
  targets: readonly string[],
): string[] {
  const targetIds = new Set(targets);
  return targets.every((id) => selected.includes(id))
    ? selected.filter((id) => !targetIds.has(id))
    : [...new Set([...selected, ...targets])];
}

export function collaborationMemberLabel(
  member: CollaborationMember,
  members: readonly CollaborationMember[],
  hostLabel?: string,
): string {
  if (!members.some((other) => other.id !== member.id && other.name === member.name))
    return member.name;
  return `${member.name} (${hostLabel ?? member.agent.environmentId}, ${member.agent.agentId})`;
}

export function collaborationMentionIdsForDraft(
  text: string,
  records: readonly ComposerContextRecord[],
  members: readonly CollaborationMember[],
  selectedIds: readonly string[] = [],
): string[] {
  const targets = openClawComposerTargets(text, records);
  const everyone = targets.some((target) => target.memberId === "all");
  const explicit = new Set([
    ...selectedIds,
    ...targets.flatMap((target) =>
      target.memberId && target.memberId !== "all" ? [target.memberId] : [],
    ),
  ]);
  return members
    .filter((member) => member.mode !== "paused" && (everyone || explicit.has(member.id)))
    .map((member) => member.id);
}

export function partitionCollaborationProposals(
  proposals: readonly CollaborationProposal[],
  workerThreadId?: ThreadId | null,
): {
  readonly pending: CollaborationProposal[];
  readonly resolved: CollaborationProposal[];
} {
  const scoped =
    workerThreadId == null
      ? proposals
      : proposals.filter((proposal) => proposal.workerThreadId === workerThreadId);
  const pending = scoped
    .filter((proposal) => proposal.state === "pending")
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  const resolved = scoped
    .filter((proposal) => proposal.state !== "pending")
    .sort(
      (left, right) =>
        (right.resolvedAt ?? right.createdAt) - (left.resolvedAt ?? left.createdAt) ||
        left.id.localeCompare(right.id),
    );
  return { pending, resolved };
}

export interface CollaborationRoomDraft {
  readonly text: string;
  readonly mentionIds: readonly string[];
  readonly records?: readonly ComposerContextRecord[];
  readonly requestId: string;
}

type DraftUpdate = {
  readonly draft: CollaborationRoomDraft | null;
  readonly expectedRequest?: string;
};

const roomDrafts = Atom.make<ReadonlyMap<string, CollaborationRoomDraft>>(new Map()).pipe(
  Atom.keepAlive,
);

const roomDraftFamily = Atom.family((key: string) =>
  Atom.writable(
    (get) => get(roomDrafts).get(key) ?? null,
    (context, update: DraftUpdate) => {
      const current = context.get(roomDrafts);
      if (update.expectedRequest && current.get(key)?.requestId !== update.expectedRequest) return;
      if ((current.get(key) ?? null) === update.draft) return;
      const next = new Map(current);
      if (update.draft) next.set(key, update.draft);
      else next.delete(key);
      context.set(roomDrafts, next);
    },
  ),
);

export function collaborationRoomDraft(environmentId: EnvironmentId, roomId: string) {
  return roomDraftFamily(JSON.stringify([environmentId, roomId]));
}

export function editCollaborationRoomDraft(
  previous: CollaborationRoomDraft | null | undefined,
  next: {
    readonly text: string;
    readonly mentionIds: readonly string[];
    readonly records?: readonly ComposerContextRecord[];
    readonly requestId: string;
  },
): CollaborationRoomDraft | null {
  if (!next.text && next.mentionIds.length === 0) return null;
  if (
    previous &&
    previous.text === next.text &&
    previous.mentionIds.length === next.mentionIds.length &&
    previous.mentionIds.every((id, index) => id === next.mentionIds[index]) &&
    previous.records === next.records
  ) {
    return previous;
  }
  return next;
}

export function reduceCollaborationRoom(
  current: CollaborationRoomSnapshot | null,
  update: CollaborationRoomUpdate,
): CollaborationRoomSnapshot | null {
  if (!("kind" in update)) return update;
  if (!current) return null;
  const recorded = new Set(current.messages.map((message) => message.id));
  return {
    ...current,
    liveReplies: update.liveReplies.filter((reply) => !recorded.has(reply.id)),
  };
}

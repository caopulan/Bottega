import { Atom } from "effect/reactivity";
import { deadlineAfter } from "./clock.ts";
import * as DateTime from "effect/DateTime";
import { openClawComposerTargets } from "@renaissancemind/shared/openClawComposer";
import { scopedThreadKey } from "./environment/scoped.ts";
import {
  collaborationRecipients,
  defaultCollaborationSettings,
  openClawAgentDisplayName,
  openClawProjectSessions,
} from "@renaissancemind/contracts";
import type {
  ChatAttachment,
  CollaborationAgentRef,
  CollaborationLiveReply,
  CollaborationSettings,
  CollaborationReplies,
  CollaborationMessage,
  CollaborationDirectory,
  CollaborationMember,
  CollaborationMemberMode,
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
} from "@renaissancemind/contracts";
import type { EnvironmentThreadShell } from "./state/models.ts";
import { isRecentSidebarActivity, type SidebarThreadStatus } from "./state/sidebarPresentation.ts";
import { sortActiveThreadsByOrderKey, sortSettledThreads } from "./state/threadSort.ts";
import { sortInboxThreadsByReturn, sortWorkingThreadsBySend } from "./state/threadInbox.ts";
import type { CollaborationOptimisticMessageMeta } from "./openClawTranscript.ts";

export {
  collaborationMemberLabel,
  resolveCollaborationMentions,
} from "@renaissancemind/shared/collaborationMentions";

export const MAX_COLLABORATION_MEMBERS = 16;

export function collaborationAgentKey(agent: CollaborationAgentRef): string {
  return JSON.stringify([agent.environmentId, agent.bindingId, agent.agentId]);
}

export function projectBotSelection<
  T extends {
    readonly agent: CollaborationAgentRef;
    readonly key: string;
    readonly nativeProjectSessions: boolean;
    readonly ready: boolean;
  },
>(
  available: readonly T[],
  selection: readonly CollaborationAgentRef[] | null,
  projectId: ProjectId | null,
) {
  const selectedAgents =
    selection ?? (available.length === 1 ? available.map((item) => item.agent) : []);
  const keys = new Set(selectedAgents.map(collaborationAgentKey));
  const selectedEntries = available.filter((entry) => keys.has(entry.key));
  const singleProjectBotMode =
    projectId !== null &&
    selectedAgents.length <= 1 &&
    (selectedAgents.length === 0 || selectedEntries[0]?.nativeProjectSessions === true);
  const singleProjectBot = singleProjectBotMode ? (selectedEntries[0]?.agent ?? null) : null;
  const canSubmit =
    selectedAgents.length > 0 &&
    selectedEntries.length === selectedAgents.length &&
    (!singleProjectBotMode || selectedEntries[0]?.ready === true);
  return { selectedAgents, selectedEntries, singleProjectBotMode, singleProjectBot, canSubmit };
}

export function nativeProjectSessionInput(
  bot: CollaborationAgentRef,
  requestId: string,
  project: {
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot: string;
    readonly environmentId: EnvironmentId;
  },
  hostLabel?: string,
) {
  const remote = bot.environmentId !== project.environmentId;
  return {
    kind: "create" as const,
    bindingId: bot.bindingId,
    agentId: bot.agentId,
    requestId,
    project: {
      projectId: project.id,
      environmentId: project.environmentId,
      ...(remote && {
        title: project.title.slice(0, 200),
        workspaceRoot: project.workspaceRoot,
        ...(hostLabel && { hostLabel: hostLabel.slice(0, 200) }),
      }),
    },
  };
}

export function newCollaborationSettings(
  agents: readonly CollaborationAgentRef[],
  draft: CollaborationSettings | null,
) {
  const defaults = {
    ...defaultCollaborationSettings,
    replies: agents.length === 1 ? { kind: "all" as const } : { kind: "mentions" as const },
  };
  if (!draft) return defaults;
  const { replies } = draft;
  return replies.kind === "lead" &&
    !agents.some((agent) => collaborationAgentKey(agent) === collaborationAgentKey(replies.agent))
    ? { ...draft, replies: defaults.replies }
    : draft;
}

export function roomReplyOptions(
  members: readonly { agent: CollaborationAgentRef; name: string }[],
  labels: { all: string; mentions: string; lead: (name: string) => string },
): readonly { value: string; label: string; replies: CollaborationReplies }[] {
  return [
    { value: "all", label: labels.all, replies: { kind: "all" } },
    { value: "mentions", label: labels.mentions, replies: { kind: "mentions" } },
    ...members.map((member) => ({
      value: collaborationAgentKey(member.agent),
      label: labels.lead(member.name),
      replies: { kind: "lead" as const, agent: member.agent },
    })),
  ];
}

export function roomReplyValue(replies: CollaborationReplies) {
  return replies.kind === "lead" ? collaborationAgentKey(replies.agent) : replies.kind;
}

export function roomMemberModeOptions(
  labels: {
    mention: string;
    follow: string;
    silent: string;
    paused: string;
  },
  currentMode?: CollaborationMemberMode,
): readonly { value: CollaborationMemberMode; label: string }[] {
  return [
    { value: "mention", label: labels.mention },
    { value: "follow", label: labels.follow },
    ...(currentMode === "silent" ? [{ value: "silent" as const, label: labels.silent }] : []),
    { value: "paused", label: labels.paused },
  ];
}

export function collaborationMemberRoleBadge(
  room: CollaborationRoom,
  member: CollaborationMember,
  labels: { lead: string; follow: string; silent: string },
): string | undefined {
  if (member.mode === "paused") return undefined;
  if (
    room.settings?.replies.kind === "lead" &&
    collaborationAgentKey(room.settings.replies.agent) === collaborationAgentKey(member.agent)
  ) {
    return labels.lead;
  }
  if (member.mode === "follow") return labels.follow;
  if (member.mode === "silent") return labels.silent;
  return undefined;
}

export function roomDiscussionTimeline(snapshot: CollaborationRoomSnapshot, latest: boolean) {
  type Part =
    | { kind: "messages"; messages: CollaborationMessage[] }
    | { kind: "proposal"; proposal: CollaborationProposal };
  const parts: Part[] = [];
  const first = snapshot.messages[0]?.at;
  const last = snapshot.messages.at(-1)?.at;
  const proposals = snapshot.proposals
    .filter(
      (p) =>
        (latest && p.state === "pending") ||
        ((snapshot.earlier === null || first === undefined || p.createdAt >= first) &&
          (latest || (last !== undefined && p.createdAt <= last))),
    )
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  let index = 0;
  for (const message of snapshot.messages) {
    while (proposals[index] && proposals[index]!.createdAt < message.at) {
      parts.push({ kind: "proposal", proposal: proposals[index++]! });
    }
    const group = parts.at(-1);
    if (group?.kind === "messages") group.messages.push(message);
    else parts.push({ kind: "messages", messages: [message] });
  }
  for (const proposal of proposals.slice(index)) parts.push({ kind: "proposal", proposal });
  return parts;
}

export function canStopCollaborationRoom(
  room: CollaborationRoom,
  host: EnvironmentId,
  localStop: boolean,
  progress: readonly CollaborationLiveReply[],
) {
  const running = room.members.filter((member) => member.state === "running");
  return (
    !!room.settings &&
    running.length > 0 &&
    running.every((member) =>
      member.agent.environmentId === host
        ? localStop
        : progress.some((reply) => reply.author.memberId === member.id && reply.canStop === true),
    )
  );
}

const pendingRoomSends = new Map<string, { signature: string; id: string }>();
export function roomSendIdentity(
  scope: string,
  payload: {
    body: string;
    revision: number | undefined;
    mentions: readonly string[];
    uploads: readonly { id: string }[];
    quote: string | undefined;
  },
  newId: () => string,
) {
  const signature = JSON.stringify([
    payload.body,
    payload.revision,
    payload.mentions,
    payload.uploads.map((upload) => upload.id),
    payload.quote,
  ]);
  const previous = pendingRoomSends.get(scope);
  if (previous?.signature === signature) return previous.id;
  const id = newId();
  pendingRoomSends.set(scope, { signature, id });
  return id;
}
export function acknowledgeRoomSend(scope: string, id: string) {
  if (pendingRoomSends.get(scope)?.id === id) pendingRoomSends.delete(scope);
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

export interface SidebarBotAvatar {
  readonly id: string;
  readonly agentId: string;
  readonly name: string;
  readonly avatar?: OpenClawAgentAvatar | undefined;
}

type BotAvatarIdentity = Pick<SidebarBotAvatar, "name" | "avatar">;

export type ScopedCollaborationRoom = CollaborationRoom & {
  readonly environmentId: EnvironmentId;
  readonly avatars?: readonly SidebarBotAvatar[];
};

export function collaborationRoomAvatars(
  room: CollaborationRoom & { readonly avatars?: readonly SidebarBotAvatar[] },
  agentAvatars?: ReadonlyMap<string, BotAvatarIdentity>,
): readonly SidebarBotAvatar[] {
  return (
    room.avatars ??
    room.members.map((member) => {
      const identity = agentAvatars?.get(collaborationAgentKey(member.agent));
      return {
        id: member.id,
        agentId: member.agent.agentId,
        name: identity?.name ?? member.name,
        avatar: identity?.avatar,
      };
    })
  );
}

export interface ProjectBotConversationData {
  readonly sessions: ReadonlyArray<ScopedOpenClawProjectSession>;
  readonly rooms: ReadonlyArray<ScopedCollaborationRoom>;
}

export function collaborationAgentAvatars(
  sources: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly claw: typeof OpenClawDirectory.Type | undefined;
  }>,
) {
  const avatars = new Map<string, BotAvatarIdentity>();
  for (const { environmentId, claw } of sources) {
    if (!claw?.bindingId) continue;
    for (const agent of claw.agents) {
      avatars.set(
        collaborationAgentKey({ environmentId, bindingId: claw.bindingId, agentId: agent.id }),
        { name: openClawAgentDisplayName(agent), avatar: agent.avatar },
      );
    }
  }
  return avatars;
}

export function projectBotConversationsFromDirectories(
  sources: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly claw: typeof OpenClawDirectory.Type | undefined;
    readonly collaboration: CollaborationDirectory | undefined;
  }>,
): ProjectBotConversationData {
  const avatars = collaborationAgentAvatars(sources);
  const sessions: ScopedOpenClawProjectSession[] = [];
  const rooms: ScopedCollaborationRoom[] = [];
  for (const { environmentId, claw, collaboration } of sources) {
    const agents = new Map(claw?.agents.map((agent) => [agent.id, agent]));
    for (const session of openClawProjectSessions(claw)) {
      const agent = session.bindingId === claw?.bindingId ? agents.get(session.agentId) : undefined;
      sessions.push({
        ...session,
        environmentId,
        ...(agent ? { agentName: openClawAgentDisplayName(agent) } : {}),
        ...(agent?.avatar ? { avatar: agent.avatar } : {}),
      });
    }
    for (const room of collaboration?.rooms ?? []) {
      rooms.push({
        ...room,
        environmentId,
        avatars: collaborationRoomAvatars(room, avatars),
      });
    }
  }
  return { sessions, rooms };
}

export function projectBotSessionKey(session: ScopedOpenClawProjectSession): string {
  return `openclaw:${session.environmentId}:${session.id}`;
}

export function projectBotRoomKey(room: ScopedCollaborationRoom): string {
  return `collaboration:${room.environmentId}:${room.id}`;
}

const iso = (at: number) => DateTime.formatIso(DateTime.makeUnsafe(at));

interface SidebarBotSessionBase {
  readonly id: string;
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly agentLabel: string;
  readonly avatars: readonly SidebarBotAvatar[];
  readonly status: SidebarThreadStatus;
  readonly unread: boolean;
  readonly unavailable: boolean;
  readonly settlementSupported: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly latestUserMessageAt: string;
  readonly latestUserAuthoredMessageAt: string;
  readonly settledAt: string | null;
  readonly unsettledAt: string | null;
}

export type SidebarBotSession = SidebarBotSessionBase &
  (
    | { readonly kind: "openclaw"; readonly session: ScopedOpenClawProjectSession }
    | { readonly kind: "room"; readonly room: ScopedCollaborationRoom }
  );

export type SidebarConversation = EnvironmentThreadShell | SidebarBotSession;

export function isSidebarBotSession(row: SidebarConversation): row is SidebarBotSession {
  return "kind" in row && (row.kind === "openclaw" || row.kind === "room");
}

export function isSidebarThreadSession(row: SidebarConversation): row is EnvironmentThreadShell {
  return !isSidebarBotSession(row);
}

function sidebarTimes(
  createdAt: number,
  updatedAt: number,
  sidebar: OpenClawProjectSession["sidebar"],
) {
  const latestUserMessageAt = iso(sidebar?.latestUserMessageAt ?? updatedAt);
  return {
    createdAt: iso(createdAt),
    updatedAt: iso(sidebar?.updatedAt ?? updatedAt),
    latestUserMessageAt,
    latestUserAuthoredMessageAt: latestUserMessageAt,
    settledAt: sidebar?.settledAt == null ? null : iso(sidebar.settledAt),
    unsettledAt: sidebar?.unsettledAt == null ? null : iso(sidebar.unsettledAt),
    settlementSupported: sidebar !== undefined,
  };
}

export function projectSidebarBotSessions(data: ProjectBotConversationData): SidebarBotSession[] {
  const sessions: SidebarBotSession[] = data.sessions.map((session) => {
    const agentName = openClawAgentDisplayName({ id: session.agentId, name: session.agentName });
    return {
      kind: "openclaw",
      id: session.id,
      key: projectBotSessionKey(session),
      environmentId: session.projectEnvironmentId ?? session.environmentId,
      projectId: session.projectId,
      title: session.title,
      agentLabel: agentName,
      avatars: [
        {
          id: session.agentId,
          agentId: session.agentId,
          name: agentName,
          avatar: session.avatar,
        },
      ],
      status:
        session.status === "needs_you"
          ? "input"
          : session.status === "failed"
            ? "failed"
            : openClawProjectSessionRunning(session)
              ? "working"
              : "ready",
      unread: session.activity === "unread",
      unavailable: session.status === "unavailable",
      ...sidebarTimes(session.createdAt, session.createdAt, session.sidebar),
      session,
    };
  });
  for (const room of data.rooms) {
    if (room.archived || room.workerThreadId !== null || room.projectId === null) continue;
    sessions.push({
      kind: "room",
      id: room.id,
      key: projectBotRoomKey(room),
      environmentId: room.environmentId,
      projectId: room.projectId,
      title: room.title,
      agentLabel: room.members.map((member) => member.name).join(", "),
      avatars: collaborationRoomAvatars(room),
      status: collaborationRoomRunning(room) ? "working" : "ready",
      unread: false,
      unavailable:
        room.members.length > 0 &&
        room.members.every(
          (member) => member.state === "offline" || member.state === "unavailable",
        ),
      ...sidebarTimes(room.createdAt, room.updatedAt, room.sidebar),
      room,
    });
  }
  return sessions;
}

export function sidebarConversationKey(row: SidebarConversation): string {
  return isSidebarBotSession(row)
    ? row.key
    : scopedThreadKey({ environmentId: row.environmentId, threadId: row.id });
}

export function sidebarBotSessionActive(row: SidebarBotSession, nowMs: number): boolean {
  return (
    row.status === "working" ||
    row.status === "input" ||
    row.status === "failed" ||
    row.unread ||
    isRecentSidebarActivity(
      Math.max(Date.parse(row.updatedAt), Date.parse(row.unsettledAt ?? row.updatedAt)),
      nowMs,
    )
  );
}

type FolderDot = "attention" | "failed" | "unread" | "working";

export function mergeSidebarFolderDot(
  normal: FolderDot | null,
  bots: readonly SidebarBotSession[],
): FolderDot | null {
  const dots = new Set<FolderDot | null>([normal]);
  for (const row of bots) {
    if (row.status === "input") dots.add("attention");
    else if (row.status === "failed") dots.add("failed");
    else if (row.unread) dots.add("unread");
    else if (row.status === "working") dots.add("working");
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

function openClawProjectSessionRunning(session: OpenClawProjectSession): boolean {
  return session.status === "running" || session.status === "pending";
}

export function linkedBotRunningThreadKeys(data: ProjectBotConversationData): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const session of data.sessions) {
    if (session.sourceThreadId && openClawProjectSessionRunning(session)) {
      keys.add(
        scopedThreadKey({
          environmentId: session.projectEnvironmentId ?? session.environmentId,
          threadId: session.sourceThreadId,
        }),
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

export interface CollaborationHistoryState {
  readonly roomId: string;
  readonly retainedMessages: readonly CollaborationMessage[];
  readonly earlier: number | null;
  readonly visitedCursors: readonly number[];
}

export interface CollaborationHistoryPage {
  readonly messages: readonly CollaborationMessage[];
  readonly earlier: number | null;
}

export function mergeCollaborationMessages(
  older: readonly CollaborationMessage[],
  newer: readonly CollaborationMessage[],
): readonly CollaborationMessage[] {
  if (older.length === 0) return newer;
  if (newer.length === 0) return older;
  const byId = new Map<string, CollaborationMessage>();
  for (const message of older) byId.set(message.id, message);
  for (const message of newer) byId.set(message.id, message);
  return [...byId.values()].sort(
    (left, right) =>
      left.ordinal - right.ordinal || left.at - right.at || left.id.localeCompare(right.id),
  );
}

export function mergeCollaborationRoomHistory(
  snapshot: CollaborationRoomSnapshot,
  history: CollaborationHistoryState | null | undefined,
): {
  readonly messages: readonly CollaborationMessage[];
  readonly earlier: number | null;
} {
  if (!history || history.roomId !== snapshot.room.id) {
    return { messages: snapshot.messages, earlier: snapshot.earlier };
  }
  return {
    messages: mergeCollaborationMessages(history.retainedMessages, snapshot.messages),
    earlier: history.earlier,
  };
}

export function prependCollaborationHistoryPage(
  history: CollaborationHistoryState | null | undefined,
  snapshot: CollaborationRoomSnapshot,
  cursor: number,
  page: CollaborationHistoryPage,
): { readonly state: CollaborationHistoryState; readonly added: number } {
  const activeHistory = history?.roomId === snapshot.room.id ? history : null;
  const before = mergeCollaborationMessages(
    activeHistory?.retainedMessages ?? [],
    snapshot.messages,
  );
  const retainedMessages = mergeCollaborationMessages(page.messages, before);
  const priorVisited = activeHistory?.visitedCursors ?? [];
  const visitedCursors = priorVisited.includes(cursor) ? priorVisited : [...priorVisited, cursor];
  const earlier =
    page.earlier !== null && !visitedCursors.includes(page.earlier) ? page.earlier : null;
  return {
    state: {
      roomId: snapshot.room.id,
      retainedMessages,
      earlier,
      visitedCursors,
    },
    added: Math.max(0, retainedMessages.length - before.length),
  };
}

const COLLABORATION_EMPTY_PAGE_CONTINUATION_LIMIT = 5;
const COLLABORATION_REPLY_LOOKUP_PAGE_LIMIT = 50;

export async function loadCollaborationEarlierHistory(input: {
  readonly history: CollaborationHistoryState | null | undefined;
  readonly snapshot: CollaborationRoomSnapshot;
  readonly readPage: (
    cursor: number,
    signal?: AbortSignal,
  ) => Promise<CollaborationHistoryPage | null>;
  readonly signal?: AbortSignal | undefined;
}): Promise<
  | { readonly status: "loaded"; readonly state: CollaborationHistoryState | null }
  | { readonly status: "cancelled" }
  | { readonly status: "failed" }
> {
  let current = input.history?.roomId === input.snapshot.room.id ? input.history : null;
  let cursor = current ? current.earlier : input.snapshot.earlier;
  if (cursor === null) return { status: "loaded", state: current };
  for (let hop = 0; hop < COLLABORATION_EMPTY_PAGE_CONTINUATION_LIMIT && cursor !== null; hop++) {
    const page = await input.readPage(cursor, input.signal).catch((error: unknown) => {
      if (input.signal?.aborted) return null;
      throw error;
    });
    if (input.signal?.aborted) return { status: "cancelled" };
    if (!page) return { status: "failed" };
    const merged = prependCollaborationHistoryPage(current, input.snapshot, cursor, page);
    current = merged.state;
    if (merged.added > 0 || current.earlier === null) {
      return { status: "loaded", state: current };
    }
    cursor = current.earlier;
  }
  return { status: "loaded", state: current };
}

export async function loadCollaborationHistoryUntilMessage(input: {
  readonly targetMessageId: string;
  readonly history: CollaborationHistoryState | null | undefined;
  readonly snapshot: CollaborationRoomSnapshot;
  readonly readPage: (
    cursor: number,
    signal?: AbortSignal,
  ) => Promise<CollaborationHistoryPage | null>;
  readonly signal?: AbortSignal | undefined;
}): Promise<
  | { readonly status: "found"; readonly state: CollaborationHistoryState | null }
  | { readonly status: "missing"; readonly state: CollaborationHistoryState | null }
  | { readonly status: "cancelled" }
> {
  let current = input.history?.roomId === input.snapshot.room.id ? input.history : null;
  if (
    mergeCollaborationRoomHistory(input.snapshot, current).messages.some(
      (message) => message.id === input.targetMessageId,
    )
  ) {
    return { status: "found", state: current };
  }
  let cursor = current ? current.earlier : input.snapshot.earlier;
  for (let step = 0; step < COLLABORATION_REPLY_LOOKUP_PAGE_LIMIT && cursor !== null; step++) {
    const page = await input.readPage(cursor, input.signal).catch((error: unknown) => {
      if (input.signal?.aborted) return null;
      throw error;
    });
    if (input.signal?.aborted) return { status: "cancelled" };
    if (!page) return { status: "missing", state: current };
    const merged = prependCollaborationHistoryPage(current, input.snapshot, cursor, page);
    current = merged.state;
    if (
      page.messages.some((message) => message.id === input.targetMessageId) ||
      mergeCollaborationRoomHistory(input.snapshot, current).messages.some(
        (message) => message.id === input.targetMessageId,
      )
    ) {
      return { status: "found", state: current };
    }
    cursor = current.earlier;
  }
  return { status: "missing", state: current };
}

export interface CollaborationOptimisticSend {
  readonly requestId: string;
  readonly roomId: string;
  readonly text: string;
  readonly mentions: readonly string[];
  readonly attachments: readonly ChatAttachment[];
  readonly replyToId?: string | undefined;
  readonly replyPreview?: string | undefined;
  readonly expectedSettingsVersion?: number | undefined;
  readonly createdAt: number;
  readonly baselineMaxOrdinal: number;
  readonly status: "sending" | "sent" | "failed";
  readonly error: string | null;
}

export function createCollaborationOptimisticSend(input: {
  readonly requestId: string;
  readonly roomId: string;
  readonly text: string;
  readonly mentions: readonly string[];
  readonly attachments: readonly ChatAttachment[];
  readonly replyToId?: string | undefined;
  readonly replyPreview?: string | undefined;
  readonly expectedSettingsVersion?: number | undefined;
  readonly baselineMaxOrdinal: number;
}): CollaborationOptimisticSend {
  return {
    ...input,
    createdAt: deadlineAfter(0),
    status: "sending",
    error: null,
  };
}

export interface PresentedCollaborationRoom {
  readonly snapshot: CollaborationRoomSnapshot;
  readonly optimisticMeta: ReadonlyMap<string, CollaborationOptimisticMessageMeta>;
  readonly optimisticActiveMemberIds: readonly string[];
  readonly acknowledgedRequestIds: readonly string[];
}

export function presentCollaborationRoom(
  snapshot: CollaborationRoomSnapshot,
  history: CollaborationHistoryState | null | undefined,
  optimisticSends: readonly CollaborationOptimisticSend[],
): PresentedCollaborationRoom {
  const merged = mergeCollaborationRoomHistory(snapshot, history);
  if (optimisticSends.length === 0) {
    return {
      snapshot: { ...snapshot, messages: merged.messages, earlier: merged.earlier },
      optimisticMeta: new Map(),
      optimisticActiveMemberIds: [],
      acknowledgedRequestIds: [],
    };
  }

  const claimedMessageIds = new Set<string>();
  const acknowledgedRequestIds: string[] = [];
  const optimisticMessages: CollaborationMessage[] = [];
  const optimisticMeta = new Map<string, CollaborationOptimisticMessageMeta>();
  const optimisticActiveMemberIds = new Set<string>();
  const maxOrdinal = merged.messages.reduce(
    (highest, message) => Math.max(highest, message.ordinal),
    0,
  );

  for (const [index, entry] of optimisticSends.entries()) {
    if (entry.roomId !== snapshot.room.id) {
      acknowledgedRequestIds.push(entry.requestId);
      continue;
    }
    const match = merged.messages.find(
      (message) =>
        message.ordinal > entry.baselineMaxOrdinal &&
        !claimedMessageIds.has(message.id) &&
        message.author.kind === "user" &&
        message.text.replace(/\r\n?/g, "\n").trim() === entry.text.replace(/\r\n?/g, "\n").trim() &&
        (message.replyToId ?? undefined) === entry.replyToId &&
        (message.uploads?.length ?? 0) === entry.attachments.length,
    );
    if (match) {
      claimedMessageIds.add(match.id);
      acknowledgedRequestIds.push(entry.requestId);
      continue;
    }

    const id = `optimistic:${entry.requestId}`;
    optimisticMessages.push({
      id,
      roomId: snapshot.room.id,
      ordinal: maxOrdinal + index + 1,
      at: entry.createdAt,
      author: { kind: "user", name: "You" },
      kind: "chat",
      text: entry.text,
      mentions: entry.mentions,
      ...(entry.attachments.length > 0 && { uploads: entry.attachments }),
      ...(entry.replyToId && { replyToId: entry.replyToId }),
    });
    optimisticMeta.set(id, {
      delivery:
        entry.status === "failed"
          ? {
              status: "failed",
              error: entry.error,
              requestId: entry.requestId,
            }
          : { status: "sending" },
      ...(entry.replyPreview && { replyPreview: entry.replyPreview }),
    });
    if (entry.status !== "failed") {
      for (const memberId of collaborationRecipients(
        snapshot.room,
        entry.mentions,
        entry.expectedSettingsVersion !== undefined,
      )) {
        optimisticActiveMemberIds.add(memberId);
      }
    }
  }

  return {
    snapshot: {
      ...snapshot,
      messages:
        optimisticMessages.length > 0
          ? [...merged.messages, ...optimisticMessages]
          : merged.messages,
      earlier: merged.earlier,
    },
    optimisticMeta,
    optimisticActiveMemberIds: [...optimisticActiveMemberIds],
    acknowledgedRequestIds,
  };
}

import { Atom } from "effect/reactivity";
import type {
  CollaborationAgentRef,
  CollaborationMember,
  CollaborationProposal,
  CollaborationRoom,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";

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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsToken(text: string, token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  const pattern = new RegExp(`(?:^|\\s)@${escapeRegExp(trimmed)}(?=$|\\s|[.,!?;:)])`, "i");
  return pattern.test(text);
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

export function resolveCollaborationMentions(
  text: string,
  members: readonly CollaborationMember[],
  selectedIds: Iterable<string> = [],
): string[] {
  const explicit = new Set(selectedIds);
  const mentionAll = mentionsToken(text, "all");
  const resolved: string[] = [];
  for (const member of members) {
    const includedByAll = mentionAll && member.mode !== "paused" && member.mode !== "silent";
    if (
      includedByAll ||
      explicit.has(member.id) ||
      mentionsToken(text, member.name) ||
      mentionsToken(text, member.agent.agentId)
    ) {
      resolved.push(member.id);
      if (resolved.length >= MAX_COLLABORATION_MEMBERS) break;
    }
  }
  return resolved;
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
    readonly requestId: string;
  },
): CollaborationRoomDraft | null {
  if (!next.text && next.mentionIds.length === 0) return null;
  if (
    previous &&
    previous.text === next.text &&
    previous.mentionIds.length === next.mentionIds.length &&
    previous.mentionIds.every((id, index) => id === next.mentionIds[index])
  ) {
    return previous;
  }
  return next;
}

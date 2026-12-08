import { scopedProjectKey, scopeProjectRef } from "@renaissancemind/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/models";
import {
  filterSidebarV2VisibleThreads,
  resolveSidebarThreadStatus,
} from "@renaissancemind/client-runtime/state/sidebar-presentation";
import { resolveThreadActivityTimestamp } from "@renaissancemind/client-runtime/state/thread-sort";
import {
  isBotExecutionThread,
  type EnvironmentId,
  type ProjectCustomGroup,
} from "@renaissancemind/contracts";

export const TASK_ACTIVITY_WINDOW_MS = 30 * 60_000;

export interface TaskSession {
  readonly thread: EnvironmentThreadShell;
  readonly activityMs: number;
  readonly kind: "attention" | "working" | "recent";
}

const sessionPriority = { attention: 2, working: 1, recent: 0 };

export function indexTaskSessions(
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
) {
  const byProject = new Map<string, TaskSession[]>();
  for (const thread of filterSidebarV2VisibleThreads(threads, null, delegatedUnderParent)) {
    if (thread.deletedAt || (isBotExecutionThread(thread.id) && !thread.pinnedAt)) continue;
    const key = scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId));
    const status = resolveSidebarThreadStatus(thread);
    const working = status === "working" || status === "preparing";
    const activityMs = Math.max(
      Date.parse(resolveThreadActivityTimestamp(thread) ?? thread.createdAt),
      Date.parse(thread.pendingUserInputAt ?? "") || 0,
    );
    const attention =
      status === "approval" ||
      status === "input" ||
      status === "request" ||
      status === "failed" ||
      status === "limited";
    const item: TaskSession = {
      thread,
      activityMs,
      kind: attention ? "attention" : working ? "working" : "recent",
    };
    const existing = byProject.get(key);
    if (existing) existing.push(item);
    else byProject.set(key, [item]);
  }
  for (const sessions of byProject.values()) {
    sessions.sort(
      (a, b) =>
        sessionPriority[b.kind] - sessionPriority[a.kind] ||
        b.activityMs - a.activityMs ||
        a.thread.id.localeCompare(b.thread.id),
    );
  }
  return byProject;
}

export interface TaskBoard {
  readonly project: EnvironmentProject;
  readonly sessions: readonly TaskSession[];
}

const deviceHues = [265, 165, 304, 242, 112, 202, 283, 345];

/** Use the full device catalog so filtering or a change in activity never changes a card's color. */
export function taskDeviceHues(ids: readonly EnvironmentId[]) {
  const slots = new Set<number>();
  const hues = new Map<EnvironmentId, number>();
  for (const id of [...new Set(ids)].sort()) {
    let hash = 2166136261;
    for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    let slot = (hash >>> 0) % deviceHues.length;
    while (slots.has(slot)) slot++;
    slots.add(slot);
    // Rotate the palette for additional slots rather than repeating a visible device color.
    const cycle = Math.floor(slot / deviceHues.length);
    hues.set(id, (deviceHues[slot % deviceHues.length]! + cycle * 137.508) % 360);
  }
  return hues;
}

export function buildTaskBoards(
  projects: readonly EnvironmentProject[],
  sessionsByProject: ReadonlyMap<string, readonly TaskSession[]>,
  nowFor: (environmentId: EnvironmentId) => number,
): TaskBoard[] {
  return projects.flatMap((project) => {
    const key = scopedProjectKey(scopeProjectRef(project.environmentId, project.id));
    const cutoff = nowFor(project.environmentId) - TASK_ACTIVITY_WINDOW_MS;
    const sessions = (sessionsByProject.get(key) ?? []).filter(
      (session) => session.kind === "working" || session.activityMs >= cutoff,
    );
    return project.isScratch && sessions.length === 0 ? [] : [{ project, sessions }];
  });
}

interface TaskGroup {
  tag: ProjectCustomGroup | null;
  sessionCount: number;
  boards: TaskBoard[];
}

export function selectTaskOverview(
  boards: readonly TaskBoard[],
  deviceFilter: EnvironmentId | null,
  tagFilter: string | null,
  compareDevices: (a: EnvironmentId, b: EnvironmentId) => number,
) {
  const deviceCounts = new Map<EnvironmentId, number>(
    boards.map(({ project }) => [project.environmentId, 0]),
  );
  const activeDevice =
    deviceFilter !== null && deviceCounts.has(deviceFilter) ? deviceFilter : null;
  const groups = new Map<string | null, TaskGroup>();
  for (const board of boards) {
    if (activeDevice !== null && board.project.environmentId !== activeDevice) continue;
    const tag = board.project.customGroup ?? null;
    const id = tag?.id ?? null;
    let group = groups.get(id);
    if (!group) {
      group = { tag, sessionCount: 0, boards: [] };
      groups.set(id, group);
    }
    group.boards.push(board);
    group.sessionCount += board.sessions.length;
  }
  const orderedGroups = [...groups.values()].sort(
    (a, b) =>
      b.sessionCount - a.sessionCount ||
      (a.tag && b.tag
        ? a.tag.name.localeCompare(b.tag.name) || a.tag.id.localeCompare(b.tag.id)
        : Number(!a.tag) - Number(!b.tag)),
  );
  const activeTag = tagFilter !== null && groups.has(tagFilter) ? tagFilter : null;
  for (const { project, sessions } of boards) {
    if (activeTag !== null && project.customGroup?.id !== activeTag) continue;
    deviceCounts.set(
      project.environmentId,
      (deviceCounts.get(project.environmentId) ?? 0) + sessions.length,
    );
  }
  const deviceIds = [...deviceCounts]
    .sort(([a, aCount], [b, bCount]) => bCount - aCount || compareDevices(a, b))
    .map(([id]) => id);
  const deviceRank = new Map(deviceIds.map((id, index) => [id, index]));
  const activeBoards: TaskBoard[] = [];
  const idleBoards: TaskBoard[] = [];
  const ungroupedIdleBoards: TaskBoard[] = [];
  const titles = new Map<string, EnvironmentProject>();
  const duplicateTitles = new Set<EnvironmentProject>();
  let sessionCount = 0;
  for (const group of orderedGroups) {
    if (activeTag !== null && group.tag?.id !== activeTag) continue;
    sessionCount += group.sessionCount;
    group.boards.sort((a, b) => {
      const firstA = a.sessions[0];
      const firstB = b.sessions[0];
      return (
        b.sessions.length - a.sessions.length ||
        (firstB ? sessionPriority[firstB.kind] : -1) -
          (firstA ? sessionPriority[firstA.kind] : -1) ||
        (firstB?.activityMs ?? 0) - (firstA?.activityMs ?? 0) ||
        Number(Boolean(b.project.pinnedAt)) - Number(Boolean(a.project.pinnedAt)) ||
        deviceRank.get(a.project.environmentId)! - deviceRank.get(b.project.environmentId)! ||
        a.project.title.localeCompare(b.project.title) ||
        a.project.id.localeCompare(b.project.id)
      );
    });
    for (const board of group.boards) {
      const project = board.project;
      const titleKey = JSON.stringify([project.environmentId, project.title]);
      const previous = titles.get(titleKey);
      if (previous) {
        duplicateTitles.add(previous);
        duplicateTitles.add(project);
      } else {
        titles.set(titleKey, project);
      }
      if (board.sessions.length > 0) activeBoards.push(board);
      else if (group.tag) idleBoards.push(board);
      else ungroupedIdleBoards.push(board);
    }
  }
  return {
    activeDevice,
    activeTag,
    deviceIds,
    selectableTags: orderedGroups.flatMap(({ tag }) => tag ?? []),
    activeBoards,
    idleBoards: idleBoards.concat(ungroupedIdleBoards),
    duplicateTitles,
    sessionCount,
  };
}

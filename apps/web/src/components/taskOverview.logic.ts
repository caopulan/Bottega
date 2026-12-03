import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  filterSidebarV2VisibleThreads,
  resolveSidebarThreadStatus,
} from "@t3tools/client-runtime/state/sidebar-presentation";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  isBotExecutionThread,
  type EnvironmentId,
  type ProjectCustomGroup,
} from "@t3tools/contracts";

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

function boardPriority(board: TaskBoard) {
  const first = board.sessions[0];
  return first ? sessionPriority[first.kind] : -1;
}

interface TaskTagSection {
  readonly tag: ProjectCustomGroup | null;
  readonly boards: TaskBoard[];
  sessionCount: number;
}

interface TaskDevice {
  readonly environmentId: EnvironmentId;
  readonly tags: readonly TaskTagSection[];
  readonly sessionCount: number;
}

export function groupTaskBoards(
  projects: readonly EnvironmentProject[],
  sessionsByProject: ReadonlyMap<string, readonly TaskSession[]>,
  nowFor: (environmentId: EnvironmentId) => number,
): TaskDevice[] {
  const devices = new Map<EnvironmentId, Map<string | null, TaskTagSection>>();
  for (const project of projects) {
    const key = scopedProjectKey(scopeProjectRef(project.environmentId, project.id));
    const cutoff = nowFor(project.environmentId) - TASK_ACTIVITY_WINDOW_MS;
    const sessions = (sessionsByProject.get(key) ?? []).filter(
      (s) => s.kind === "working" || s.activityMs >= cutoff,
    );
    if (project.isScratch && sessions.length === 0) continue;
    let tags = devices.get(project.environmentId);
    if (!tags) {
      tags = new Map();
      devices.set(project.environmentId, tags);
    }
    const tag = project.customGroup ?? null;
    const tagId = tag?.id ?? null;
    let section = tags.get(tagId);
    if (!section) {
      section = { tag, boards: [], sessionCount: 0 };
      tags.set(tagId, section);
    }
    section.boards.push({ project, sessions });
    section.sessionCount += sessions.length;
  }
  return [...devices].map(([environmentId, groups]) => {
    const tags = [...groups.values()].sort(
      (a, b) =>
        b.sessionCount - a.sessionCount ||
        (a.tag && b.tag ? a.tag.name.localeCompare(b.tag.name) : Number(!a.tag) - Number(!b.tag)),
    );
    for (const { boards } of tags) {
      boards.sort(
        (a, b) =>
          b.sessions.length - a.sessions.length ||
          boardPriority(b) - boardPriority(a) ||
          (b.sessions[0]?.activityMs ?? 0) - (a.sessions[0]?.activityMs ?? 0) ||
          Number(Boolean(b.project.pinnedAt)) - Number(Boolean(a.project.pinnedAt)) ||
          a.project.title.localeCompare(b.project.title),
      );
    }
    return {
      environmentId,
      tags,
      sessionCount: tags.reduce((count, tag) => count + tag.sessionCount, 0),
    };
  });
}

export function selectTaskOverview(
  devices: readonly TaskDevice[],
  deviceFilter: EnvironmentId | null,
  tagFilter: string | null,
) {
  const activeDevice = devices.some((d) => d.environmentId === deviceFilter) ? deviceFilter : null;
  const matchingDevices = devices.filter(
    (d) => activeDevice === null || d.environmentId === activeDevice,
  );
  const tagsById = new Map<string, { tag: ProjectCustomGroup; sessionCount: number }>();
  for (const device of matchingDevices) {
    for (const { tag, sessionCount } of device.tags) {
      if (!tag) continue;
      const existing = tagsById.get(tag.id);
      if (existing) existing.sessionCount += sessionCount;
      else tagsById.set(tag.id, { tag, sessionCount });
    }
  }
  const selectableTags = [...tagsById.values()]
    .sort((a, b) => b.sessionCount - a.sessionCount || a.tag.name.localeCompare(b.tag.name))
    .map(({ tag }) => tag);
  const activeTag = tagFilter !== null && tagsById.has(tagFilter) ? tagFilter : null;
  const rankedDevices = devices
    .map((device) => {
      if (activeTag === null) return device;
      const tags = device.tags.filter((section) => section.tag?.id === activeTag);
      return {
        ...device,
        tags,
        sessionCount: tags.reduce((count, tag) => count + tag.sessionCount, 0),
      };
    })
    .sort((a, b) => b.sessionCount - a.sessionCount);
  const matching = rankedDevices
    .filter((device) => activeDevice === null || device.environmentId === activeDevice)
    .map((device) => {
      const titleCounts = new Map<string, number>();
      for (const section of device.tags) {
        for (const { project } of section.boards) {
          titleCounts.set(project.title, (titleCounts.get(project.title) ?? 0) + 1);
        }
      }
      return { ...device, titleCounts };
    });

  // Keep idle boards below every active board, including those on another device or under another tag.
  const sections = [true, false].flatMap((hasActivity) =>
    matching.flatMap((device) => {
      const tags = device.tags.flatMap(({ tag, boards }) => {
        const visible = boards.filter((board) =>
          hasActivity ? board.sessions.length > 0 : board.sessions.length === 0,
        );
        return visible.length > 0 ? [{ tag, boards: visible }] : [];
      });
      return tags.length > 0
        ? [
            {
              environmentId: device.environmentId,
              hasActivity,
              tags,
              titleCounts: device.titleCounts,
              showTagNames: device.tags.length > 1,
              projectCount: tags.reduce((count, tag) => count + tag.boards.length, 0),
            },
          ]
        : [];
    }),
  );
  return {
    activeDevice,
    activeTag,
    selectableTags,
    deviceIds: rankedDevices.map((device) => device.environmentId),
    sections,
    projectCount: sections.reduce((count, section) => count + section.projectCount, 0),
    sessionCount: matching.reduce((count, device) => count + device.sessionCount, 0),
  };
}

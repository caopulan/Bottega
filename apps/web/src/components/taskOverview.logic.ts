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
}

export function groupTaskBoards(
  projects: readonly EnvironmentProject[],
  sessionsByProject: ReadonlyMap<string, readonly TaskSession[]>,
  nowFor: (environmentId: EnvironmentId) => number,
) {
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
      section = { tag, boards: [] };
      tags.set(tagId, section);
    }
    section.boards.push({ project, sessions });
  }
  return [...devices].map(([environmentId, tags]) => ({
    environmentId,
    tags: [...tags.values()]
      .map(({ tag, boards }) => ({
        tag,
        boards: boards.sort(
          (a, b) =>
            boardPriority(b) - boardPriority(a) ||
            (b.sessions[0]?.activityMs ?? 0) - (a.sessions[0]?.activityMs ?? 0) ||
            Number(Boolean(b.project.pinnedAt)) - Number(Boolean(a.project.pinnedAt)) ||
            a.project.title.localeCompare(b.project.title),
        ),
      }))
      .sort((a, b) =>
        a.tag && b.tag ? a.tag.name.localeCompare(b.tag.name) : Number(!a.tag) - Number(!b.tag),
      ),
  }));
}

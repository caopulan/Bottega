import { isBotExecutionThread, type EnvironmentId } from "@renaissancemind/contracts";
import type { EnvironmentThreadShell } from "./models.ts";
import { threadRuntimeIsWorking } from "./models.ts";
import { isShownUnderParent, movedThreadCopyKeys } from "./threadShell.ts";
import { threadKey } from "./entities.ts";
import {
  resolveThreadActivityTimestamp,
  getThreadSortTimestamp,
  toSortableTimestamp,
  type ThreadSortInput,
} from "./threadSort.ts";
import type { SidebarProjectSortOrder } from "@renaissancemind/contracts/settings";
import { hasUnseenRunFailure } from "./threadSettled.ts";

type ThreadStatusInput = Pick<EnvironmentThreadShell, "latestRun"> & {
  readonly lastVisitedAt?: string | null | undefined;
};

export type SidebarSection = "pinned" | "active" | "working" | "snoozed" | "settled";

export function resolveSidebarThreadSection(input: {
  readonly snoozed: boolean;
  readonly settled: boolean;
  readonly pinned: boolean;
}): SidebarSection {
  if (input.snoozed) return "snoozed";
  if (input.settled) return "settled";
  if (input.pinned) return "pinned";
  return "active";
}

export function filterSidebarV2VisibleThreads<
  T extends Pick<EnvironmentThreadShell, "archivedAt" | "environmentId" | "id" | "lineage"> & {
    projectId: string;
    readonly handoff?: EnvironmentThreadShell["handoff"];
  },
>(
  threads: readonly T[],
  scopedProjectKeys: ReadonlySet<string> | null,
  delegatedUnderParent: ReadonlySet<string>,
): T[] {
  const listed = threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      !isShownUnderParent(
        { environmentId: thread.environmentId, threadId: thread.id },
        thread.lineage,
        delegatedUnderParent,
      ) &&
      (scopedProjectKeys === null ||
        scopedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`)),
  );
  const movedCopies = movedThreadCopyKeys(listed);
  return listed.filter(
    (thread) =>
      !movedCopies.has(threadKey({ environmentId: thread.environmentId, threadId: thread.id })),
  );
}

export function hasUnseenCompletion(
  thread: Pick<ThreadStatusInput, "latestRun" | "lastVisitedAt">,
): boolean {
  if (!thread.latestRun?.completedAt) return false;
  if (thread.latestRun.status === "interrupted" || thread.latestRun.status === "cancelled") {
    return false;
  }
  const completedAt = Date.parse(thread.latestRun.completedAt);
  if (Number.isNaN(completedAt)) return false;
  if (!thread.lastVisitedAt) return false;

  const lastVisitedAt = Date.parse(thread.lastVisitedAt);
  if (Number.isNaN(lastVisitedAt)) return true;
  return completedAt > lastVisitedAt;
}

export function isRecentSidebarActivity(activityMs: number, nowMs: number): boolean {
  return activityMs >= nowMs - 60 * 60_000;
}

export function isSidebarThreadActive(
  thread: Pick<
    EnvironmentThreadShell,
    "latestUserMessageAt" | "latestRun" | "updatedAt" | "remoteWorking"
  > &
    Parameters<typeof threadRuntimeIsWorking>[0],
  lastVisitedAt: string | undefined,
  nowMs: number,
): boolean {
  const activityAt = resolveThreadActivityTimestamp(thread);
  return (
    thread.remoteWorking === true ||
    threadRuntimeIsWorking(thread) ||
    hasUnseenCompletion({ latestRun: thread.latestRun, lastVisitedAt }) ||
    (activityAt !== null && isRecentSidebarActivity(Date.parse(activityAt), nowMs))
  );
}

export type SidebarThreadStatus =
  | "approval"
  | "input"
  | "request"
  | "preparing"
  | "working"
  | "waiting"
  | "failed"
  | "limited"
  | "ready";

export function shouldHighlightThreadStatus(
  thread: { readonly silent?: boolean | undefined },
  status: SidebarThreadStatus,
): boolean {
  return (
    thread.silent !== true || status === "approval" || status === "input" || status === "request"
  );
}

type SidebarThreadStatusInput = Pick<
  EnvironmentThreadShell,
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "remoteWorking"
> &
  Parameters<typeof threadRuntimeIsWorking>[0] & {
    readonly linkedBotRunning?: boolean | undefined;
  };

export function resolveSidebarThreadStatus(thread: SidebarThreadStatusInput): SidebarThreadStatus {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return "input";
  }
  // A guest is waiting on the owner; the agent's own requests come first.
  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    return "request";
  }
  if (thread.runtime?.status === "preparing") {
    return "preparing";
  }
  if (threadRuntimeIsWorking(thread)) {
    return "working";
  }
  if (thread.runtime?.status === "idle") {
    return "waiting";
  }
  if (thread.runtime?.status === "failed") {
    return thread.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  return thread.remoteWorking ? "working" : "ready";
}

/** Sidebar row status: a failure the user has already opened settles to ready, like Done. */
export function resolveSidebarRowStatus(
  thread: ThreadStatusInput & SidebarThreadStatusInput,
): SidebarThreadStatus {
  if (thread.linkedBotRunning) return "working";
  const status = resolveSidebarThreadStatus(thread);
  // A runtime failure without a failed run has nothing to date it, so it stays.
  if (status !== "failed" || thread.latestRun?.status !== "failed") return status;
  return hasUnseenRunFailure(thread) ? status : "ready";
}

export function resolveSidebarFolderDot(
  threads: ReadonlyArray<
    ThreadStatusInput & SidebarThreadStatusInput & { readonly silent?: boolean }
  >,
): "attention" | "failed" | "unread" | "working" | null {
  const highlightedThreads = threads.filter((thread) =>
    shouldHighlightThreadStatus(thread, resolveSidebarRowStatus(thread)),
  );
  const statuses = new Set(highlightedThreads.map(resolveSidebarRowStatus));
  if (
    statuses.has("input") ||
    statuses.has("approval") ||
    statuses.has("request") ||
    statuses.has("limited")
  ) {
    return "attention";
  }
  if (statuses.has("failed")) return "failed";
  // Rows show Done only for ready threads, so the dot follows the same rule.
  const hasUnread = highlightedThreads.some(
    (thread) => resolveSidebarRowStatus(thread) === "ready" && hasUnseenCompletion(thread),
  );
  if (hasUnread) return "unread";
  if (statuses.has("working") || statuses.has("preparing")) return "working";
  return null;
}

export function groupSidebarThreadsByProject<
  TGroup extends {
    readonly isScratch?: boolean | undefined;
    readonly memberProjectRefs: ReadonlyArray<{
      readonly environmentId: EnvironmentId;
      readonly projectId: string;
    }>;
  },
  TThread extends Pick<EnvironmentThreadShell, "environmentId" | "projectId">,
>(input: {
  groups: readonly TGroup[];
  pinnedThreads: readonly TThread[];
  activeThreads: readonly TThread[];
  isActive: (thread: TThread) => boolean;
  keepEmpty: (group: TGroup) => boolean;
}) {
  const { groups, pinnedThreads, activeThreads, isActive, keepEmpty } = input;
  const folders = groups.map((group) => ({ group, threads: [] as TThread[] }));
  const folderByProject = new Map<string, (typeof folders)[number]>();
  for (const folder of folders) {
    for (const ref of folder.group.memberProjectRefs) {
      folderByProject.set(`${ref.environmentId}:${ref.projectId}`, folder);
    }
  }
  const rootPinnedThreads: TThread[] = [];
  const rootActiveThreads: TThread[] = [];
  for (const thread of pinnedThreads) {
    const folder = folderByProject.get(`${thread.environmentId}:${thread.projectId}`);
    if (folder && !folder.group.isScratch) folder.threads.push(thread);
    else rootPinnedThreads.push(thread);
  }
  for (const thread of activeThreads) {
    const folder = folderByProject.get(`${thread.environmentId}:${thread.projectId}`);
    if (!folder || (folder.group.isScratch && isActive(thread))) rootActiveThreads.push(thread);
    else folder.threads.push(thread);
  }
  const visibleFolders = folders.filter(
    (folder) => folder.threads.length > 0 || keepEmpty(folder.group),
  );
  return {
    rootPinnedThreads,
    rootActiveThreads,
    folders: [
      ...visibleFolders.filter((folder) => !folder.group.isScratch),
      ...visibleFolders.filter((folder) => folder.group.isScratch),
    ],
  };
}

export function nextSidebarHistoryLimit(limit = 0): number {
  return limit + 10;
}

export function selectSidebarProjectThreadPage<T>(input: {
  threads: readonly T[];
  isDefaultVisible: (thread: T) => boolean;
  isOpenThread: (thread: T) => boolean;
  historyLimit: number;
}) {
  const { threads, isDefaultVisible, isOpenThread, historyLimit } = input;
  const defaultThreads = new Set<T>();
  const history: T[] = [];
  for (const thread of threads) {
    if (isDefaultVisible(thread)) defaultThreads.add(thread);
    else history.push(thread);
  }
  const visibleHistory = history.slice(0, historyLimit);
  const openThread = history.find(isOpenThread);
  // Keep the open thread accessible within the requested number of history rows.
  if (
    visibleHistory.length > 0 &&
    openThread !== undefined &&
    !visibleHistory.includes(openThread)
  ) {
    visibleHistory[visibleHistory.length - 1] = openThread;
  }
  const visible = new Set([...defaultThreads, ...visibleHistory]);
  return {
    threads: threads.filter((thread) => visible.has(thread)),
    visibleHistoryCount: visibleHistory.length,
    hiddenHistoryCount: history.length - visibleHistory.length,
  };
}

export type SidebarSessionFrame =
  | "approval"
  | "input"
  | "request"
  | "failed"
  | "working"
  | "waiting"
  | "woke"
  | "done";

export function resolveSidebarSessionFrame(input: {
  readonly status: SidebarThreadStatus;
  readonly woke: boolean;
  readonly unread: boolean;
  readonly silent?: boolean;
}): SidebarSessionFrame | undefined {
  if (!shouldHighlightThreadStatus(input, input.status)) return undefined;
  switch (input.status) {
    case "approval":
    case "limited":
      return "approval";
    case "input":
    case "request":
    case "failed":
    case "working":
    case "waiting":
      return input.status;
    case "preparing":
      return undefined;
    case "ready":
      return input.woke ? "woke" : input.unread ? "done" : undefined;
  }
}

export function sidebarStatusHasFlow(kind: SidebarSessionFrame | "attention" | undefined): boolean {
  return kind !== undefined && kind !== "working" && kind !== "waiting";
}

type SidebarProject = {
  id: string;
  title: string;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
};

type ScopedSidebarProject = SidebarProject & {
  environmentId: string;
};

type ScopedSidebarThread = ThreadSortInput & {
  environmentId: string;
  projectId: string;
  archivedAt: string | null;
};

type LogicalSidebarProject = SidebarProject & {
  projectKey: string;
  memberProjectRefs: readonly {
    environmentId: string;
    projectId: string;
  }[];
};

function getProjectSortTimestamp(
  project: SidebarProject,
  projectThreads: readonly ThreadSortInput[],
  sortOrder: Exclude<SidebarProjectSortOrder, "manual">,
): number {
  if (projectThreads.length > 0) {
    return projectThreads.reduce(
      (latest, thread) => Math.max(latest, getThreadSortTimestamp(thread, sortOrder)),
      Number.NEGATIVE_INFINITY,
    );
  }

  if (sortOrder === "created_at") {
    return toSortableTimestamp(project.createdAt) ?? Number.NEGATIVE_INFINITY;
  }
  return toSortableTimestamp(project.updatedAt ?? project.createdAt) ?? Number.NEGATIVE_INFINITY;
}

function sortProjectsByActivity<TProject extends SidebarProject>(
  projects: readonly TProject[],
  sortOrder: SidebarProjectSortOrder,
  getProjectThreads: (project: TProject) => readonly ThreadSortInput[],
  compareTies: (left: TProject, right: TProject) => number,
): TProject[] {
  if (sortOrder === "manual") {
    return [...projects];
  }

  // Project timestamps scan all threads; compute once per project instead of per comparison.
  return projects
    .map((project) => ({
      project,
      timestamp: getProjectSortTimestamp(project, getProjectThreads(project), sortOrder),
    }))
    .sort((left, right) => {
      const byTimestamp =
        right.timestamp === left.timestamp ? 0 : right.timestamp > left.timestamp ? 1 : -1;
      return byTimestamp || compareTies(left.project, right.project);
    })
    .map(({ project }) => project);
}

export function sortLogicalProjectsForSidebar<
  TProject extends LogicalSidebarProject,
  TThread extends ScopedSidebarThread,
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
): TProject[] {
  const groupKeyByProjectRef = new Map(
    projects.flatMap((project) =>
      project.memberProjectRefs.map(
        (projectRef) =>
          [`${projectRef.environmentId}\0${projectRef.projectId}`, project.projectKey] as const,
      ),
    ),
  );
  const threadsByProjectKey = new Map<string, TThread[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const projectKey = groupKeyByProjectRef.get(`${thread.environmentId}\0${thread.projectId}`);
    if (!projectKey) continue;
    const existing = threadsByProjectKey.get(projectKey);
    if (existing) {
      existing.push(thread);
    } else {
      threadsByProjectKey.set(projectKey, [thread]);
    }
  }

  return sortProjectsByActivity(
    projects,
    sortOrder,
    (project) => threadsByProjectKey.get(project.projectKey) ?? [],
    (left, right) =>
      left.title.localeCompare(right.title) || left.projectKey.localeCompare(right.projectKey),
  );
}

export function sortSidebarV2ProjectGroups<
  TProject extends LogicalSidebarProject,
  TThread extends ScopedSidebarThread &
    Pick<EnvironmentThreadShell, "environmentId" | "id" | "lineage"> & {
      readonly pinnedAt?: string | null;
    },
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
  delegatedUnderParent: ReadonlySet<string>,
): TProject[] {
  return sortLogicalProjectsForSidebar(
    projects,
    filterSidebarV2VisibleThreads(threads, null, delegatedUnderParent).filter(
      (thread) => !isBotExecutionThread(thread.id) || thread.pinnedAt != null,
    ),
    sortOrder,
  );
}

export function sortScopedProjectsForSidebar<
  TProject extends ScopedSidebarProject,
  TThread extends ScopedSidebarThread,
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
): TProject[] {
  const scopedKey = (environmentId: string, projectId: string) =>
    `${environmentId}\u0000${projectId}`;
  const threadsByProject = new Map<string, TThread[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) {
      continue;
    }
    const key = scopedKey(thread.environmentId, thread.projectId);
    const existing = threadsByProject.get(key) ?? [];
    existing.push(thread);
    threadsByProject.set(key, existing);
  }

  return sortProjectsByActivity(
    projects,
    sortOrder,
    (project) => threadsByProject.get(scopedKey(project.environmentId, project.id)) ?? [],
    (left, right) =>
      left.title.localeCompare(right.title) ||
      left.environmentId.localeCompare(right.environmentId) ||
      left.id.localeCompare(right.id),
  );
}

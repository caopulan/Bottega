import {
  groupSidebarThreadsByProject,
  isSidebarThreadActive,
  resolveSidebarFolderDot,
  selectSidebarProjectThreadPage,
} from "@t3tools/client-runtime/state/sidebar-presentation";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { scopedThreadKey } from "../../lib/scopedEntities";
import type { HomeProjectScope } from "./homeThreadList";
import {
  threadListV2ListItemsAreEqual,
  type ThreadListV2ListItem,
  type ThreadListV2ThreadListItem,
} from "../threads/threadListV2";

export type HomeProjectFolderStatus = "attention" | "failed" | "unread" | "working";

export interface HomeProjectFolderListItem {
  readonly type: "v2-project-folder";
  readonly key: string;
  readonly project: HomeProjectScope;
  readonly collapsed: boolean;
  readonly hiddenCount: number;
  readonly status: HomeProjectFolderStatus | null;
}

export const PROJECT_HISTORY_PAGE_COUNT = 10;

export interface HomeProjectHistoryListItem {
  readonly type: "v2-project-history";
  readonly key: string;
  readonly projectKey: string;
  readonly hiddenCount: number;
  readonly expanded: boolean;
}

export type HomeSidebarListItem =
  | ThreadListV2ListItem
  | HomeProjectFolderListItem
  | HomeProjectHistoryListItem;

export const resolveHomeProjectFolderStatus = resolveSidebarFolderDot;

export function buildHomeProjectFolderItems(input: {
  readonly items: ReadonlyArray<ThreadListV2ListItem>;
  readonly projects: ReadonlyArray<HomeProjectScope>;
  readonly collapsedProjectKeys: ReadonlySet<string>;
  readonly selectedProjectKey: string | null;
  readonly selectedThreadKey: string | null;
  readonly searching: boolean;
  readonly now: string;
  readonly historyLimits?: ReadonlyMap<string, number>;
  readonly parkedHistoryRows?: ReadonlyArray<ThreadListV2ThreadListItem>;
  readonly unloadedHistoryCounts?: ReadonlyMap<string, number>;
}): HomeSidebarListItem[] {
  if (input.searching || input.projects.length === 0) return [...input.items];

  const firstShelfIndex = input.items.findIndex(
    (item) =>
      item.type === "v2-working-shelf" ||
      item.type === "v2-snoozed-shelf" ||
      item.type === "v2-settled-shelf",
  );
  const activeEnd = firstShelfIndex < 0 ? input.items.length : firstShelfIndex;
  const activeItems = input.items.slice(0, activeEnd);
  const shelves = input.items.slice(activeEnd);
  const rows = activeItems.filter(
    (item): item is ThreadListV2ThreadListItem => item.type === "v2-thread",
  );
  const rowByThread = new Map(rows.map((row) => [row.item.thread, row]));
  const projectGroups = [
    ...pickableProjectGroups(input.projects),
    ...input.projects.filter((project) => project.archived),
  ].map((project) => ({
    project,
    isScratch: project.representative.isScratch,
    memberProjectRefs: project.projectRefs,
  }));
  const isOpen = (thread: EnvironmentThreadShell) =>
    scopedThreadKey(thread.environmentId, thread.id) === input.selectedThreadKey;
  const isActive = (thread: EnvironmentThreadShell) =>
    isSidebarThreadActive(thread, thread.lastVisitedAt ?? undefined, Date.parse(input.now));
  const grouped = groupSidebarThreadsByProject({
    groups: projectGroups,
    pinnedThreads: rows.filter((row) => row.item.pinned).map((row) => row.item.thread),
    activeThreads: rows.filter((row) => !row.item.pinned).map((row) => row.item.thread),
    isActive,
    keepEmpty: ({ project }) =>
      input.selectedProjectKey === project.key || (project.pinned && !project.archived),
  });
  const result: HomeSidebarListItem[] = [
    ...activeItems.filter((item) => item.type !== "v2-thread"),
    ...grouped.rootPinnedThreads.map((thread) => rowByThread.get(thread)!),
    ...grouped.rootActiveThreads.map((thread) => rowByThread.get(thread)!),
  ];
  for (const {
    group: { project },
    threads,
  } of grouped.folders) {
    const collapsed = input.collapsedProjectKeys.has(project.key);
    const historyLimit = input.historyLimits?.get(project.key) ?? 0;
    const pinned = project.pinned && !project.representative.isScratch;
    const members = new Set(
      project.projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
    );
    const parked = (input.parkedHistoryRows ?? []).filter((row) =>
      members.has(`${row.item.thread.environmentId}:${row.item.thread.projectId}`),
    );
    const folderRows = [...threads.map((thread) => rowByThread.get(thread)!), ...parked];
    const page =
      pinned && !collapsed
        ? selectSidebarProjectThreadPage({
            threads: folderRows,
            isDefaultVisible: (row) =>
              row.item.variant === "card" &&
              (row.item.pinned || isOpen(row.item.thread) || isActive(row.item.thread)),
            isOpenThread: (row) => isOpen(row.item.thread),
            historyLimit,
          })
        : null;
    const visible = collapsed
      ? folderRows.filter((row) => isOpen(row.item.thread))
      : (page?.threads ?? folderRows);
    const visibleKeys = new Set(visible.map((row) => row.key));
    const hidden = collapsed ? folderRows.filter((row) => !visibleKeys.has(row.key)) : [];
    result.push({
      type: "v2-project-folder",
      key: `v2-project-folder:${project.key}`,
      project,
      collapsed,
      hiddenCount: hidden.length,
      status: resolveSidebarFolderDot(hidden.map((row) => row.item.thread)),
    });
    for (const row of visible)
      result.push({ ...row, projectFolderKey: project.key, showTrailingDivider: false });
    const hiddenCount =
      (page?.hiddenHistoryCount ?? 0) + (input.unloadedHistoryCounts?.get(project.key) ?? 0);
    if (page !== null && (hiddenCount > 0 || historyLimit > 0)) {
      result.push({
        type: "v2-project-history",
        key: `v2-project-history:${project.key}`,
        projectKey: project.key,
        hiddenCount,
        expanded: historyLimit > 0,
      });
    }
  }
  result.push(...shelves);
  const rowsBySection = new Map<string, ThreadListV2ThreadListItem[]>();
  for (const item of result) {
    if (item.type !== "v2-thread" || item.item.variant !== "card") continue;
    const key = `${item.projectFolderKey ?? "root"}:${item.item.pinned ? "pinned" : "active"}`;
    const rows = rowsBySection.get(key) ?? [];
    rows.push(item);
    rowsBySection.set(key, rows);
  }
  const rowsWithMoves = new Map<string, ThreadListV2ThreadListItem>();
  for (const rows of rowsBySection.values()) {
    for (const [index, row] of rows.entries()) {
      const before = rows[index - 1]?.item.thread;
      const after = rows[index + 1]?.item.thread;
      rowsWithMoves.set(row.key, {
        ...row,
        canMoveUp: row.canMoveUp && before !== undefined,
        canMoveDown: row.canMoveDown && after !== undefined,
        ...(before ? { moveUpTarget: scopedThreadKey(before.environmentId, before.id) } : {}),
        ...(after ? { moveDownTarget: scopedThreadKey(after.environmentId, after.id) } : {}),
      });
    }
  }
  return result.map((item) => rowsWithMoves.get(item.key) ?? item);
}

export function homeSidebarItemsAreEqual(
  previous: HomeSidebarListItem,
  item: HomeSidebarListItem,
): boolean {
  if (item.type === "v2-project-folder") {
    return (
      previous.type === "v2-project-folder" &&
      previous.key === item.key &&
      previous.project === item.project &&
      previous.collapsed === item.collapsed &&
      previous.hiddenCount === item.hiddenCount &&
      previous.status === item.status
    );
  }
  if (item.type === "v2-project-history") {
    return (
      previous.type === "v2-project-history" &&
      previous.key === item.key &&
      previous.hiddenCount === item.hiddenCount &&
      previous.expanded === item.expanded
    );
  }
  return (
    previous.type !== "v2-project-folder" &&
    previous.type !== "v2-project-history" &&
    threadListV2ListItemsAreEqual(previous, item)
  );
}

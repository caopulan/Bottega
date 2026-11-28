import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import type { HomeProjectScope } from "./homeThreadList";
import {
  resolveThreadListV2RowStatus,
  threadHasUnseenCompletion,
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

export type HomeSidebarListItem = ThreadListV2ListItem | HomeProjectFolderListItem;

export function resolveHomeProjectFolderStatus(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): HomeProjectFolderStatus | null {
  const statuses = new Set(threads.map(resolveThreadListV2RowStatus));
  if (
    statuses.has("approval") ||
    statuses.has("input") ||
    statuses.has("request") ||
    statuses.has("limited")
  ) {
    return "attention";
  }
  if (statuses.has("failed")) return "failed";
  if (
    threads.some(
      (thread) =>
        resolveThreadListV2RowStatus(thread) === "ready" && threadHasUnseenCompletion(thread),
    )
  ) {
    return "unread";
  }
  return statuses.has("working") ? "working" : null;
}

export function buildHomeProjectFolderItems(input: {
  readonly items: ReadonlyArray<ThreadListV2ListItem>;
  readonly projects: ReadonlyArray<HomeProjectScope>;
  readonly collapsedProjectKeys: ReadonlySet<string>;
  readonly selectedProjectKey: string | null;
  readonly selectedThreadKey: string | null;
  readonly searching: boolean;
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
  const projectByProjectKey = new Map(
    input.projects.flatMap((project) =>
      project.projectRefs.map(
        (ref) => [scopedProjectKey(ref.environmentId, ref.projectId), project] as const,
      ),
    ),
  );
  const rowsByProject = new Map<string, ThreadListV2ThreadListItem[]>();
  const result: HomeSidebarListItem[] = [];

  for (const item of activeItems) {
    if (item.type !== "v2-thread") {
      result.push(item);
      continue;
    }
    const project = projectByProjectKey.get(
      scopedProjectKey(item.item.thread.environmentId, item.item.thread.projectId),
    );
    if (project === undefined || project.representative.isScratch) {
      result.push(item);
      continue;
    }
    const rows = rowsByProject.get(project.key) ?? [];
    rows.push(item);
    rowsByProject.set(project.key, rows);
  }

  const orderedProjects = [
    ...input.projects.filter((project) => !project.archived),
    ...input.projects.filter((project) => project.archived),
  ];
  for (const project of orderedProjects) {
    if (project.representative.isScratch) continue;
    const rows = rowsByProject.get(project.key) ?? [];
    const keepEmpty =
      input.selectedProjectKey === project.key || (project.pinned && !project.archived);
    if (rows.length === 0 && !keepEmpty) continue;
    const collapsed = input.collapsedProjectKeys.has(project.key);
    const hiddenRows = collapsed
      ? rows.filter(
          (row) =>
            scopedThreadKey(row.item.thread.environmentId, row.item.thread.id) !==
            input.selectedThreadKey,
        )
      : [];
    result.push({
      type: "v2-project-folder",
      key: `v2-project-folder:${project.key}`,
      project,
      collapsed,
      hiddenCount: hiddenRows.length,
      status: resolveHomeProjectFolderStatus(hiddenRows.map((row) => row.item.thread)),
    });
    const hiddenKeys = new Set(hiddenRows.map((row) => row.key));
    for (const row of rows) {
      if (!hiddenKeys.has(row.key)) {
        result.push({ ...row, projectFolderKey: project.key, showTrailingDivider: false });
      }
    }
  }

  result.push(...shelves);
  return result.map((item, index) => {
    if (item.type !== "v2-thread" && item.type !== "v2-pending") return item;
    const next = result[index + 1];
    const showTrailingDivider =
      next?.type === "v2-thread" || (next?.type === "v2-pending" && !next.showPendingDivider);
    return item.showTrailingDivider === showTrailingDivider
      ? item
      : { ...item, showTrailingDivider };
  });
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
  return previous.type !== "v2-project-folder" && threadListV2ListItemsAreEqual(previous, item);
}

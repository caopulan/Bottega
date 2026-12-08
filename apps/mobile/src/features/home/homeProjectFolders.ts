import {
  groupSidebarThreadsByProject,
  isSidebarThreadActive,
  resolveSidebarFolderDot,
  selectSidebarProjectThreadPage,
} from "@t3tools/client-runtime/state/sidebar-presentation";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type {
  CollaborationRoom,
  EnvironmentId,
  ScopedProjectRef,
  ProjectId,
} from "@t3tools/contracts";
import {
  collaborationRoomRunning,
  openClawProjectSessionRunning,
  isSidebarBotSession,
  mergeSidebarActiveConversations,
  mergeSidebarSettledConversations,
  mergeSidebarWorkingConversations,
  sidebarBotSession,
  sidebarBotSessionActive,
  isSidebarThreadSession,
  mergeSidebarFolderDot,
  sidebarConversationKey,
  type SidebarBotSession,
  type SidebarConversation,
  type ProjectBotConversationData,
} from "@t3tools/client-runtime/collaboration";

import { scopedThreadKey } from "../../lib/scopedEntities";
import type { HomeProjectScope } from "./homeThreadList";
import {
  threadListV2ListItemsAreEqual,
  threadListInboxReturns,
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

export type HomeBotConversationListItem =
  | {
      readonly type: "v2-bot-direct";
      readonly key: string;
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly row: SidebarBotSession;
      readonly section: "active" | "working" | "settled";
      readonly selected: boolean;
      readonly projectFolderKey?: string;
      readonly project: HomeProjectScope | undefined;
    }
  | {
      readonly type: "v2-bot-room";
      readonly key: string;
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly parentThreadKey?: string;
      readonly room: CollaborationRoom;
    };

export type HomeSidebarListItem =
  | ThreadListV2ListItem
  | HomeProjectFolderListItem
  | HomeProjectHistoryListItem
  | HomeBotConversationListItem;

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
  readonly botConversations?: ProjectBotConversationData;
  readonly flat?: boolean;
  readonly collapsedRoomParents?: ReadonlySet<string>;
  readonly selectedBotKey?: string | null;
  readonly projectRefs?: readonly ScopedProjectRef[] | null;
  readonly searchQuery?: string;
  readonly settledLimit?: number;
  readonly settledShelfExpanded?: boolean;
  readonly workingShelfExpanded?: boolean;
  readonly shelfPreferencesLoading?: boolean;
}): HomeSidebarListItem[] {
  const projectByRef = new Map<string, HomeProjectScope>(
    input.projects.flatMap((project) =>
      project.projectRefs.map((ref) => [`${ref.environmentId}:${ref.projectId}`, project] as const),
    ),
  );
  const scopedRefs =
    input.projectRefs &&
    new Set<string>(input.projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`));
  const sessions = (input.botConversations?.sessions ?? [])
    .filter((session) => {
      const key = `${session.environmentId}:${session.projectId}`;
      return projectByRef.has(key) && (!scopedRefs || scopedRefs.has(key));
    })
    .map(sidebarBotSession);
  const settledBots = sessions.filter((row) => row.settledAt !== null);
  const workingBots = sessions.filter(
    (row) => row.settledAt === null && input.flat && openClawProjectSessionRunning(row.session),
  );
  const activeBots = sessions.filter((row) => row.settledAt === null && !workingBots.includes(row));
  const rooms = (input.botConversations?.rooms ?? []).filter((room) => !room.archived);
  const isOpen = (row: SidebarConversation) =>
    sidebarConversationKey(row) ===
    (isSidebarBotSession(row) ? input.selectedBotKey : input.selectedThreadKey);
  const directRow = (
    row: SidebarBotSession,
    section: "active" | "working" | "settled",
    folderKey?: string,
  ): HomeBotConversationListItem => ({
    type: "v2-bot-direct",
    key: sidebarConversationKey(row),
    environmentId: row.environmentId,
    projectId: row.projectId,
    row,
    section,
    selected: isOpen(row),
    project: projectByRef.get(`${row.environmentId}:${row.projectId}`),
    ...(folderKey ? { projectFolderKey: folderKey } : {}),
  });
  const roomRow = (
    room: (typeof rooms)[number],
    projectId: ProjectId,
    parentThreadKey?: string,
  ): HomeBotConversationListItem => ({
    type: "v2-bot-room",
    key: `v2-bot-room:${room.environmentId}:${room.id}`,
    environmentId: room.environmentId,
    projectId,
    ...(parentThreadKey ? { parentThreadKey } : {}),
    room,
  });
  const rowsAfterThread = (row: ThreadListV2ListItem): HomeSidebarListItem[] => {
    if (row.type !== "v2-thread") return [row];
    const thread = row.item.thread;
    const key = scopedThreadKey(thread.environmentId, thread.id);
    const room = rooms.find(
      (entry) => entry.environmentId === thread.environmentId && entry.workerThreadId === thread.id,
    );
    return [
      row,
      ...(room && !input.collapsedRoomParents?.has(key)
        ? [roomRow(room, room.projectId ?? thread.projectId, key)]
        : []),
    ];
  };
  if (input.searching) {
    const term = (input.searchQuery ?? "").trim().toLowerCase();
    return [
      ...input.items.flatMap(rowsAfterThread),
      ...sessions
        .filter(
          (row) =>
            term &&
            `${row.title} ${row.session.agentName ?? row.session.agentId}`
              .toLowerCase()
              .includes(term),
        )
        .map((row) => directRow(row, row.settledAt !== null ? "settled" : "active")),
    ];
  }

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
  const rowByThread = new Map(
    [...rows, ...(input.parkedHistoryRows ?? [])].map((row) => [row.item.thread, row]),
  );
  const pinnedThreads = rows.filter((row) => row.item.pinned).map((row) => row.item.thread);
  const activeThreads = mergeSidebarActiveConversations(
    rows.filter((row) => !row.item.pinned).map((row) => row.item.thread),
    activeBots,
    input.flat === true,
    threadListInboxReturns.returnedAt,
  );
  const isActive = (row: SidebarConversation) =>
    isSidebarBotSession(row)
      ? sidebarBotSessionActive(row, Date.parse(input.now))
      : isSidebarThreadActive(row, row.lastVisitedAt ?? undefined, Date.parse(input.now));
  const appendConversation = (
    row: SidebarConversation,
    folderKey?: string,
  ): HomeSidebarListItem[] => {
    if (isSidebarBotSession(row)) return [directRow(row, "active", folderKey)];
    const item = rowByThread.get(row)!;
    return rowsAfterThread(
      folderKey ? { ...item, projectFolderKey: folderKey, showTrailingDivider: false } : item,
    );
  };
  const result: HomeSidebarListItem[] = activeItems.filter((item) => item.type !== "v2-thread");
  if (input.flat || input.projects.length === 0) {
    for (const row of [...pinnedThreads, ...activeThreads]) result.push(...appendConversation(row));
    for (const room of rooms) {
      if (
        room.workerThreadId === null &&
        room.projectId &&
        projectByRef.has(`${room.environmentId}:${room.projectId}`)
      )
        result.push(roomRow(room, room.projectId));
    }
  } else {
    const projectGroups = [
      ...pickableProjectGroups(input.projects),
      ...input.projects.filter((project) => project.archived),
    ].map((project) => ({
      project,
      isScratch: project.representative.isScratch,
      memberProjectRefs: project.projectRefs,
    }));
    const grouped = groupSidebarThreadsByProject({
      groups: projectGroups,
      pinnedThreads,
      activeThreads,
      isActive,
      keepEmpty: ({ project }) =>
        input.selectedProjectKey === project.key ||
        (project.pinned && !project.archived) ||
        project.projectRefs.some((ref) =>
          rooms.some(
            (room) => room.environmentId === ref.environmentId && room.projectId === ref.projectId,
          ),
        ),
    });
    for (const row of [...grouped.rootPinnedThreads, ...grouped.rootActiveThreads])
      result.push(...appendConversation(row));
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
      const folderRows = [...threads, ...parked.map((row) => row.item.thread)];
      const page =
        pinned && !collapsed
          ? selectSidebarProjectThreadPage({
              threads: folderRows,
              isDefaultVisible: (row) =>
                isSidebarBotSession(row)
                  ? isOpen(row) || isActive(row)
                  : rowByThread.get(row)!.item.variant === "card" &&
                    (rowByThread.get(row)!.item.pinned || isOpen(row) || isActive(row)),
              isOpenThread: isOpen,
              historyLimit,
            })
          : null;
      const visible = collapsed ? folderRows.filter(isOpen) : (page?.threads ?? folderRows);
      const hidden = collapsed ? folderRows.filter((row) => !visible.includes(row)) : [];
      const standaloneRooms = rooms.filter(
        (room) =>
          room.projectId !== null &&
          room.workerThreadId === null &&
          members.has(`${room.environmentId}:${room.projectId}`),
      );
      const linkedRoomRunning = rooms.some(
        (room) =>
          room.projectId !== null &&
          members.has(`${room.environmentId}:${room.projectId}`) &&
          collaborationRoomRunning(room),
      );
      const hiddenBots = hidden.filter(isSidebarBotSession);
      const hiddenThreads = hidden.filter(isSidebarThreadSession);

      result.push({
        type: "v2-project-folder",
        key: `v2-project-folder:${project.key}`,
        project,
        collapsed,
        hiddenCount: hidden.length + (collapsed ? standaloneRooms.length : 0),
        status:
          mergeSidebarFolderDot(resolveSidebarFolderDot(hiddenThreads), hiddenBots) ??
          (collapsed && linkedRoomRunning ? "working" : null),
      });
      for (const row of visible) result.push(...appendConversation(row, project.key));
      if (!collapsed)
        for (const room of standaloneRooms)
          if (room.projectId) result.push(roomRow(room, room.projectId));
      const hiddenCount =
        (page?.hiddenHistoryCount ?? 0) + (input.unloadedHistoryCounts?.get(project.key) ?? 0);
      if (page !== null && (hiddenCount > 0 || historyLimit > 0))
        result.push({
          type: "v2-project-history",
          key: `v2-project-history:${project.key}`,
          projectKey: project.key,
          hiddenCount,
          expanded: historyLimit > 0,
        });
    }
  }
  const rowsForShelf = (kind: "v2-working-shelf" | "v2-snoozed-shelf" | "v2-settled-shelf") => {
    const start = shelves.findIndex((item) => item.type === kind);
    if (start < 0) return [];
    const rows: ThreadListV2ThreadListItem[] = [];
    for (const row of shelves.slice(start + 1)) {
      if (row.type !== "v2-thread") break;
      rows.push(row);
    }
    return rows;
  };
  const workingHeader = shelves.find((item) => item.type === "v2-working-shelf");
  const workingRows = rowsForShelf("v2-working-shelf");
  const workingExpanded = input.workingShelfExpanded ?? workingHeader?.expanded ?? false;
  const workingCount = (workingHeader?.count ?? 0) + workingBots.length;
  if (workingCount > 0) {
    result.push({
      type: "v2-working-shelf",
      key: "v2-working-shelf",
      count: workingCount,
      expanded: workingExpanded,
      disabled: workingHeader?.disabled ?? input.shelfPreferencesLoading === true,
    });
    const visibleBots = workingExpanded ? workingBots : workingBots.filter(isOpen);
    const workingByThread = new Map(workingRows.map((row) => [row.item.thread, row]));
    for (const row of mergeSidebarWorkingConversations(
      workingRows.map((item) => item.item.thread),
      visibleBots,
    ))
      result.push(
        ...(isSidebarBotSession(row)
          ? [directRow(row, "working")]
          : rowsAfterThread(workingByThread.get(row)!)),
      );
  }
  const snoozedHeader = shelves.find((item) => item.type === "v2-snoozed-shelf");
  if (snoozedHeader)
    result.push(snoozedHeader, ...rowsForShelf("v2-snoozed-shelf").flatMap(rowsAfterThread));
  const settledHeader = shelves.find((item) => item.type === "v2-settled-shelf");
  const settledRows = rowsForShelf("v2-settled-shelf");
  const settledExpanded = input.settledShelfExpanded ?? settledHeader?.expanded ?? false;
  const settledCount = (settledHeader?.count ?? 0) + settledBots.length;
  if (settledCount > 0) {
    result.push({
      type: "v2-settled-shelf",
      key: "v2-settled-shelf",
      count: settledCount,
      expanded: settledExpanded,
      disabled: settledHeader?.disabled ?? input.shelfPreferencesLoading === true,
    });
    const settledByThread = new Map(settledRows.map((row) => [row.item.thread, row]));
    const merged = mergeSidebarSettledConversations(
      settledRows.map((item) => item.item.thread),
      settledBots,
    );
    const selected = merged.find(isOpen);
    const visible = settledExpanded
      ? merged.slice(0, input.settledLimit ?? Infinity)
      : merged.filter(isOpen);
    if (selected && !visible.includes(selected)) visible.push(selected);
    for (const row of visible)
      result.push(
        ...(isSidebarBotSession(row)
          ? [directRow(row, "settled")]
          : rowsAfterThread(settledByThread.get(row)!)),
      );
  }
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

export function homeSidebarHiddenSettledCount(items: readonly HomeSidebarListItem[]): number {
  const index = items.findIndex((item) => item.type === "v2-settled-shelf");
  const header = items[index];
  return header?.type === "v2-settled-shelf"
    ? Math.max(
        0,
        header.count -
          items
            .slice(index + 1)
            .filter((item) => item.type === "v2-thread" || item.type === "v2-bot-direct").length,
      )
    : 0;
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
  if (item.type === "v2-bot-direct") {
    return (
      previous.type === "v2-bot-direct" &&
      previous.key === item.key &&
      previous.row.session === item.row.session &&
      previous.section === item.section &&
      previous.projectFolderKey === item.projectFolderKey &&
      previous.selected === item.selected &&
      previous.project === item.project
    );
  }
  if (item.type === "v2-bot-room") {
    return (
      previous.type === "v2-bot-room" && previous.key === item.key && previous.room === item.room
    );
  }
  return (
    previous.type !== "v2-project-folder" &&
    previous.type !== "v2-project-history" &&
    previous.type !== "v2-bot-direct" &&
    previous.type !== "v2-bot-room" &&
    threadListV2ListItemsAreEqual(previous, item)
  );
}

import { StackActions, useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useActiveNewTask } from "../../state/active-new-task";
import { ThreadUndoNotice } from "../home/ThreadUndoNotice";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { buildCustomProjectGroups } from "@renaissancemind/client-runtime/state/custom-project-groups";
import {
  useAppearancePreferences,
  useAndroidFloatingTabs,
} from "../settings/appearance/AppearancePreferencesProvider";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/shell";
import { threadSearchMatchKey } from "@renaissancemind/client-runtime/state/thread-search";
import {
  exitThreadSelection,
  IDLE_THREAD_SELECTION,
  type ThreadSelectionState,
} from "@renaissancemind/client-runtime/state/thread-selection";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import type { LegendListRef } from "@legendapp/list/react-native";
import { THREAD_LIST_ROW_LAYOUT } from "./threadListAnimations";
import { useAtomValue } from "@effect/atom-react";
import { use, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { GestureDetector, useNativeGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { FLOATING_TABS } from "../layout/workspace/floating-workspace-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import { useProjects, useServerConfigs } from "../../state/entities";
import { steadyNavigationThreadShellsAtom } from "../../state/threads";
import { useThreadSearch } from "../../state/queries";
import { useThreadListV2ShelfPreferences } from "./use-thread-list-v2-shelf-preferences";
import { useThreadListNow } from "./use-thread-list-now";
import { usePendingThreadOrder } from "../../state/thread-order";
import { threadListEnvironmentsAtom } from "../../state/presentation";
import { threadRowPermissionsAtom } from "../../state/thread-row-permissions-atom";
import { DEFAULT_THREAD_ROW_PERMISSIONS } from "../../state/thread-row-permissions";
import {
  useLaunchingThreads,
  usePendingNewTasks,
  type PendingNewTask,
} from "../../state/use-pending-new-tasks";
import { useQueuedThreadKeys } from "../../state/use-thread-outbox";
import { useWorkspaceState } from "../../state/workspace";
import { useSavedRemoteConnections } from "../../state/use-remote-environment-registry";
import { useThreadListV2, useThreadListV2SnoozePresets } from "./useThreadListV2";
import { useSidebarRowThreadKey } from "./useSidebarRowThreadKey";
import { useThreadJumpShortcuts } from "../keyboard/threadKeyboardShortcuts";
import { requestThreadMessageJump } from "./threadMessageJump";
import { useThreadListSearchMatches } from "./useThreadListSearchMatches";
import { useHomeListOptions } from "../home/home-list-options";
import { homeListFilterEnvironments } from "../home/home-list-filter-menu";
import {
  buildHomeProjectScopes,
  type HomeProjectScope,
  sortHomeProjectScopes,
} from "../home/homeThreadList";
import { readEnvironmentScope } from "../../state/session";
import { appAtomRegistry } from "../../state/atom-registry";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { getProjectScopeSelectionTarget } from "./new-task-project-selection";
import { useAtomValueWhileVisible } from "../home/home-route-visibility";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "../home/thread-swipe-actions";
import { usePendingTaskListActions } from "../home/usePendingTaskListActions";
import { useThreadListActions } from "../home/useThreadListActions";
import { useFabScroll } from "../home/FabScrollContext";
import { WorkspaceListHeader } from "../layout/workspace/WorkspaceListHeader";
import { WorkspaceSidebarColumn } from "../layout/workspace/WorkspaceSidebarColumn";
import {
  ThreadListV2PendingRow,
  ThreadListV2Row,
  ThreadListV2SettledShelfHeader,
  ThreadListV2ShowMoreRow,
  ThreadListV2SnoozedShelfHeader,
  ThreadListV2WorkingShelfHeader,
} from "./thread-list-v2-items";
import { useThreadRowProviderInstanceResolver } from "./thread-provider-instance";
import type { ThreadPrPresentation } from "../../state/thread-pr-presentation";
import { ThreadPrDemandProvider } from "../../state/thread-pr-demand";
import { showMoreOlderSettled } from "../../state/olderSettledShelf";
import {
  THREAD_LIST_V2_SETTLED_INITIAL_COUNT,
  THREAD_LIST_V2_SETTLED_PAGE_COUNT,
} from "./threadListV2";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { CustomProjectGroupFilter } from "../home/CustomProjectGroupFilter";
import { ScrolledProjectLogos } from "../home/ScrolledProjectLogos";
import { BotSidebar } from "../bots/BotSidebar";
import { ProjectBotConversationRow } from "../bots/ProjectBotConversationRow";
import {
  useProjectBotConversations,
  useSelectedProjectBotKey,
} from "../bots/useProjectBotConversations";
import { offersOpenClawBots, AuthOrchestrationOperateScope } from "@renaissancemind/contracts";
import { linkedBotRunningThreadKeys } from "@renaissancemind/client-runtime/collaboration";
import { HomeProjectFolderRow, HomeProjectHistoryRow } from "../home/HomeProjectFolderRow";
import {
  buildHomeProjectFolderItems,
  homeSidebarItemsAreEqual,
  homeSidebarHiddenSettledCount,
  type HomeSidebarListItem,
} from "../home/homeProjectFolders";
import { useHomeProjectFolderPreferences } from "../home/useHomeProjectFolderPreferences";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { useThreadListSelection } from "./ThreadListSelectionBar";

type SidebarListItem =
  | HomeSidebarListItem
  | {
      readonly type: "v2-show-more";
      readonly key: string;
      readonly hiddenCount: number;
      readonly state?: "loading" | "failed";
    };

interface ThreadNavigationSidebarProps {
  readonly width: number;
  readonly visible: boolean;
  readonly selectedThreadKey: string | null;
  readonly onOpenSettings: () => void;
  readonly onOpenEnvironmentSettings: () => void;
  readonly onNewThreadOnBranch: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadInProject: (project: EnvironmentProject) => void;
  readonly onOpenPendingTask: (pendingTask: PendingNewTask) => void;
  readonly onSearchQueryChange: (query: string) => void;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onOpenThreadPullRequests: (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => void;
  readonly onRequestVisibility: () => void;
  readonly searchQuery: string;
}

export function ThreadNavigationSidebar(props: ThreadNavigationSidebarProps) {
  return (
    <ThreadPrDemandProvider visible={props.visible}>
      <WorkspaceSidebarColumn width={props.width}>
        <ThreadNavigationSidebarPane {...props} />
      </WorkspaceSidebarColumn>
    </ThreadPrDemandProvider>
  );
}

function ThreadNavigationSidebarPane(props: ThreadNavigationSidebarProps) {
  const gt = useGT();
  const messages = useMessages();
  const floatingTabsEnabled = useAndroidFloatingTabs();
  const { themeVariables: materialTheme } = useAppearancePreferences();
  const drawerColor = materialTheme["--color-drawer"];

  const insets = useSafeAreaInsets();
  const { fabClearance, fabSize } = useAndroidControlSizing();
  const navigation = useNavigation();
  const projects = useProjects();
  const serverConfigs = useServerConfigs();
  const botConversations = useProjectBotConversations(
    [...serverConfigs]
      .filter(([, config]) => offersOpenClawBots(config))
      .map(([environmentId]) => environmentId),
  );
  const selectedBotKey = useSelectedProjectBotKey(botConversations);
  const linkedBotRunning = linkedBotRunningThreadKeys(botConversations);
  const [collapsedRoomParents, setCollapsedRoomParents] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const threads = useAtomValueWhileVisible(steadyNavigationThreadShellsAtom, tabActive);
  const selectedThreadKey = useSidebarRowThreadKey(props.selectedThreadKey);
  const { environments: workspaceEnvironments, state: catalogState } = useWorkspaceState();
  const { savedConnectionsById } = useSavedRemoteConnections();
  const openSwipeableRef = useRef<SwipeableMethods | null>(null);
  const sidebarScrollGesture = useNativeGesture();
  const threadListActions = useThreadListActions();
  const {
    archiveThread,
    confirmDeleteThread,
    settleThread,
    snoozeThread,
    unsnoozeThread,
    unsettleThread,
    pinThread,
    unpinThread,
    setThreadAutoSettle,
    moveThread,
    renameThread,
    regenerateThreadTitle,
  } = threadListActions;
  const [selection, setSelection] = useState<ThreadSelectionState>(IDLE_THREAD_SELECTION);
  const pendingTasks = usePendingNewTasks();
  const launchingThreads = useLaunchingThreads(threads);
  const activeNewTask = useActiveNewTask();
  const queuedThreadKeys = useQueuedThreadKeys();
  const selectDetail = useSelectWorkspaceDetail();
  const { confirmDeletePendingTask } = usePendingTaskListActions((params) =>
    selectDetail({ name: "Thread", params }),
  );
  const environments = homeListFilterEnvironments(workspaceEnvironments);
  const availableEnvironmentIds = new Set(
    environments.map((environment) => environment.environmentId),
  );
  const { options, setSelectedCustomGroupId } = useHomeListOptions(availableEnvironmentIds);
  const customGroups = buildCustomProjectGroups(
    projects.filter(
      (project) =>
        options.selectedEnvironmentId === null ||
        project.environmentId === options.selectedEnvironmentId,
    ),
  );
  const selectedCustomGroupId = customGroups.some(
    (group) => group.id === options.selectedCustomGroupId,
  )
    ? options.selectedCustomGroupId
    : null;
  const searchEnvironmentIds =
    options.selectedEnvironmentId === null
      ? workspaceEnvironments
          .filter((environment) => environment.connectionState === "connected")
          .map((environment) => environment.environmentId)
      : workspaceEnvironments.some(
            (environment) =>
              environment.environmentId === options.selectedEnvironmentId &&
              environment.connectionState === "connected",
          )
        ? [options.selectedEnvironmentId]
        : [];
  const projectScopes = useMemo(
    () =>
      buildHomeProjectScopes(
        {
          projects,
          environmentId: options.selectedEnvironmentId,
          projectGroupingMode: options.projectGroupingMode,
          customGroupId: selectedCustomGroupId,
        },
        messages,
      ),
    [
      projects,
      options.selectedEnvironmentId,
      options.projectGroupingMode,
      selectedCustomGroupId,
      messages,
    ],
  );
  const orderedProjectScopes = useMemo(
    () =>
      sortHomeProjectScopes({
        scopes: projectScopes,
        threads,
        projectSortOrder: options.projectSortOrder,
      }),
    [projectScopes, threads, options.projectSortOrder],
  );
  const projectTitleByProjectKey = useMemo(
    () =>
      new Map(
        projectScopes.flatMap((scope) =>
          scope.projectRefs.map(
            (projectRef) =>
              [
                scopedProjectKey(projectRef.environmentId, projectRef.projectId),
                scope.title,
              ] as const,
          ),
        ),
      ),
    [projectScopes],
  );
  const selectedProjectRefs =
    selectedCustomGroupId === null ? null : projectScopes.flatMap((scope) => scope.projectRefs);
  const threadSearch = useThreadSearch(
    searchEnvironmentIds,
    props.searchQuery,
    selectedProjectRefs === null
      ? {}
      : { projectIds: selectedProjectRefs.map((ref) => ref.projectId) },
  );
  // This map reaches LegendList's extraData, which re-renders every row whenever it changes
  // identity; the hook keeps it stable.
  const threadSearchMatchByKey = useThreadListSearchMatches(threads, threadSearch);
  const projectByKey = useMemo(() => {
    const map = new Map<string, EnvironmentProject>();
    for (const project of projects) {
      map.set(scopedProjectKey(project.environmentId, project.id), project);
    }
    return map;
  }, [projects]);

  const [settledVisibleCount, setSettledVisibleCount] = useState(
    THREAD_LIST_V2_SETTLED_INITIAL_COUNT,
  );
  const listActive = tabActive && props.visible;
  const settledResetKey = `${options.selectedEnvironmentId ?? "all"}:${selectedCustomGroupId ?? "all"}:${props.searchQuery.trim()}`;
  const [lastSettledResetKey, setLastSettledResetKey] = useState(settledResetKey);
  const resetSelection = lastSettledResetKey !== settledResetKey;
  if (resetSelection) {
    setLastSettledResetKey(settledResetKey);
    setSettledVisibleCount(THREAD_LIST_V2_SETTLED_INITIAL_COUNT);
  }
  const effectiveSelection =
    (resetSelection || !listActive) && selection.active ? exitThreadSelection() : selection;
  if (effectiveSelection !== selection) {
    setSelection(effectiveSelection);
  }
  const showMoreSettled = () =>
    setSettledVisibleCount((count) => count + THREAD_LIST_V2_SETTLED_PAGE_COUNT);
  const {
    loaded: shelfPreferencesLoaded,
    settledShelfExpanded,
    snoozedShelfExpanded,
    workingShelfEnabled,
    threadSwipeMode,
    workingShelfExpanded,
    toggleSettledShelf,
    toggleSnoozedShelf,
    toggleWorkingShelf,
  } = useThreadListV2ShelfPreferences();
  const now = useThreadListNow(threads);
  const listEnvironments = useAtomValue(threadListEnvironmentsAtom);
  const rowPermissionsByEnvironmentId = useAtomValue(threadRowPermissionsAtom);
  const {
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    snoozePresetsByEnvironmentId,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    titleRegenerationEnvironmentIds,
  } = listEnvironments;
  const { locale: snoozeMenuLocale, presetsByEnvironment: resolvedSnoozePresets } =
    useThreadListV2SnoozePresets(snoozePresetsByEnvironmentId, now);
  const resolveProviderInstance = useThreadRowProviderInstanceResolver(providersByEnvironmentId);
  const pendingOrder = usePendingThreadOrder();
  const {
    collapsedProjectKeys,
    toggleProjectFolder,
    historyLimits,
    showMoreProjectThreads,
    collapseProjectHistory,
  } = useHomeProjectFolderPreferences();
  const searching = props.searchQuery.trim().length > 0;
  const folderProjects = orderedProjectScopes;
  const {
    items: threadListV2Items,
    contentOnlyThreadKeys,
    olderSettledShelf,
    olderSettledFailed,
    parkedHistoryRows,
    unloadedHistoryCounts,
  } = useThreadListV2({
    threads: launchingThreads.map((thread) =>
      linkedBotRunning.has(scopedThreadKey(thread.environmentId, thread.id))
        ? { ...thread, remoteWorking: true, linkedBotRunning: true }
        : thread,
    ),
    pendingTasks,
    environmentId: options.selectedEnvironmentId,
    projectRefs: selectedProjectRefs,
    searchQuery: props.searchQuery,
    searchMatches: threadSearchMatchByKey,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    queuedThreadKeys,
    settledLimit: settledVisibleCount,
    now,
    pendingOrder,
    shelfPreferencesLoaded,
    workingShelfEnabled,
    projectHistory: workingShelfEnabled
      ? undefined
      : { projects: folderProjects, limits: historyLimits, collapsed: collapsedProjectKeys },
    workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded,
    selectedThreadKey,
  });
  const homeListItems = useMemo(
    () =>
      buildHomeProjectFolderItems({
        items: threadListV2Items,
        projects: folderProjects,
        now,
        historyLimits,
        parkedHistoryRows,
        unloadedHistoryCounts,
        collapsedProjectKeys,
        selectedProjectKey: null,
        selectedThreadKey: selectedThreadKey ?? null,
        searching,
        flat: workingShelfEnabled,
        botConversations,
        collapsedRoomParents,
        selectedBotKey,
        searchQuery: props.searchQuery,
        settledLimit: settledVisibleCount,
        settledShelfExpanded,
        workingShelfExpanded,
        shelfPreferencesLoading: !shelfPreferencesLoaded,
        projectRefs: selectedProjectRefs,
      }),
    [
      threadListV2Items,
      folderProjects,
      now,
      historyLimits,
      parkedHistoryRows,
      unloadedHistoryCounts,
      collapsedProjectKeys,
      selectedThreadKey,
      searching,
      workingShelfEnabled,
      botConversations,
      collapsedRoomParents,
      selectedBotKey,
      props.searchQuery,
      settledVisibleCount,
      settledShelfExpanded,
      workingShelfExpanded,
      shelfPreferencesLoaded,
      selectedProjectRefs,
    ],
  );
  const visibleThreads = homeListItems.flatMap((item) =>
    item.type === "v2-thread" ? [item.item.thread] : [],
  );
  const { selectionMode, selectedThreadKeys, startSelection, toggleSelection, selectionBar } =
    useThreadListSelection({
      selection: effectiveSelection,
      onSelectionChange: setSelection,
      visibleThreads,
      active: listActive,
      now,
      listEnvironments,
      rowPermissionsByEnvironmentId,
      resolvedSnoozePresets,
      queuedThreadKeys,
      actions: threadListActions,
      onBeforeEnterSelection: () => openSwipeableRef.current?.close(),
    });
  const listItems: readonly SidebarListItem[] =
    settledShelfExpanded && homeSidebarHiddenSettledCount(homeListItems) > 0
      ? [
          ...homeListItems,
          {
            type: "v2-show-more",
            key: "v2-show-more",
            hiddenCount: homeSidebarHiddenSettledCount(homeListItems),
            ...(olderSettledShelf.loading
              ? { state: "loading" as const }
              : olderSettledFailed
                ? { state: "failed" as const }
                : {}),
          },
        ]
      : homeListItems;

  const listRef = useRef<LegendListRef>(null);
  const updateProjectLogos = useRef<(index: number) => void>(null);
  const onFirstVisibleItemChanged = ({ index }: { index: number }) =>
    updateProjectLogos.current?.(index);
  const folderRows = listItems.flatMap((item, index) =>
    item.type === "v2-project-folder" ? [{ index, item }] : [],
  );
  const handleSwipeableWillOpen = (methods: SwipeableMethods) => {
    if (openSwipeableRef.current !== methods) {
      openSwipeableRef.current?.close();
      openSwipeableRef.current = methods;
    }
  };
  const handleSwipeableClose = (methods: SwipeableMethods) => {
    if (openSwipeableRef.current === methods) {
      openSwipeableRef.current = null;
    }
  };
  // Destructure callback props; capturing all props would invalidate these row-closing handlers on unrelated changes.
  const { onSelectThread, onOpenThreadPullRequests } = props;
  // A row listed for a message match opens the thread at that message, by
  // tap or by shortcut.
  const handleSelectThread = (thread: EnvironmentThreadShell) => {
    const key = threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id });
    const messageId = contentOnlyThreadKeys.has(key)
      ? threadSearchMatchByKey.get(key)?.messageId
      : undefined;
    if (messageId) {
      requestThreadMessageJump(scopedThreadKey(thread.environmentId, thread.id), messageId);
    }
    onSelectThread(thread);
    openSwipeableRef.current?.close();
  };
  const handleOpenThreadPullRequests = (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => {
    onOpenThreadPullRequests(thread, pr);
    openSwipeableRef.current?.close();
  };
  const handleScrollBeginDrag = () => {
    openSwipeableRef.current?.close();
  };
  const onFabScroll = useFabScroll();
  const { swipeEnabled, scrollGateHandlers } = useSwipeableScrollGate({
    onScroll: onFabScroll,
    onScrollBeginDrag: handleScrollBeginDrag,
  });
  // Recycle equality needs project/search data for titles and favicons; keep the minute clock on items to limit updates.
  const listExtraData = {
    snoozeMenuLocale,
    activeNewTask,
    selectedThreadKey: selectedThreadKey ?? "",
    selectionMode,
    selectedThreadKeys,
    projectByKey,
    projectTitleByProjectKey,
    savedConnectionsById,
    listEnvironments,
    rowPermissionsByEnvironmentId,
    threadSearchMatchByKey,
    threadSwipeMode,
    workingShelfEnabled,
  };
  useThreadJumpShortcuts(listItems, handleSelectThread, props.onOpenPendingTask);
  const sidebarItemsAreEqual = (previous: SidebarListItem, item: SidebarListItem): boolean => {
    if (previous.type === "v2-show-more" || item.type === "v2-show-more") {
      return (
        previous.type === "v2-show-more" &&
        item.type === "v2-show-more" &&
        previous.hiddenCount === item.hiddenCount &&
        previous.state === item.state
      );
    }
    return homeSidebarItemsAreEqual(previous, item);
  };
  const resolveProjectFolderTarget = (scope: HomeProjectScope) =>
    getProjectScopeSelectionTarget(
      scope,
      options.selectedEnvironmentId,
      appAtomRegistry.get(connectedEnvironmentIdsAtom),
    );
  const canCreateBotChatInProjectFolder = (scope: HomeProjectScope) => {
    const target = resolveProjectFolderTarget(scope);
    const config = serverConfigs.get(target.environmentId);
    return (
      offersOpenClawBots(config) &&
      config?.openClawCollaboration === true &&
      readEnvironmentScope(target.environmentId, AuthOrchestrationOperateScope)
    );
  };
  const handleNewThreadInProjectFolder = (scope: HomeProjectScope) => {
    props.onNewThreadInProject(resolveProjectFolderTarget(scope));
  };
  const handleNewBotChatInProjectFolder = (scope: HomeProjectScope) => {
    const target = resolveProjectFolderTarget(scope);
    navigation.dispatch(
      StackActions.push("OpenClawWorkspace", {
        environmentId: target.environmentId,
        view: "new-room",
        projectId: target.id,
      }),
    );
  };
  const renderListItem = ({ item }: { readonly item: SidebarListItem }) => {
    switch (item.type) {
      case "v2-project-history":
        return (
          <HomeProjectHistoryRow
            item={item}
            onShowMore={showMoreProjectThreads}
            onCollapse={collapseProjectHistory}
            sidebar
          />
        );
      case "v2-project-folder":
        return (
          <HomeProjectFolderRow
            item={item}
            pane="sidebar"
            onToggle={toggleProjectFolder}
            onNewThread={handleNewThreadInProjectFolder}
            canCreateBotChat={canCreateBotChatInProjectFolder(item.project)}
            onNewBotChat={handleNewBotChatInProjectFolder}
          />
        );
      case "v2-bot-session":
      case "v2-bot-room":
        return (
          <ProjectBotConversationRow
            item={item}
            pane="sidebar"
            fullSwipeWidth={props.width - 20}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            onSwipeableClose={handleSwipeableClose}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      case "v2-pending": {
        const pendingScopeKey = scopedProjectKey(
          item.pendingTask.environmentId,
          item.pendingTask.projectId,
        );
        return (
          <ThreadListV2PendingRow
            pendingTask={item.pendingTask}
            selected={
              activeNewTask?.pendingKey === item.pendingTask.key ||
              (item.pendingTask.kind === "pending" &&
                scopedThreadKey(
                  item.pendingTask.environmentId,
                  item.pendingTask.message.threadId,
                ) === selectedThreadKey)
            }
            project={projectByKey.get(pendingScopeKey) ?? null}
            environmentLabel={
              Object.keys(savedConnectionsById).length > 1
                ? (savedConnectionsById[item.pendingTask.environmentId]?.environmentLabel ?? null)
                : null
            }
            environmentMachine={machineByEnvironmentId.get(item.pendingTask.environmentId)}
            pane="sidebar"
            showPendingDivider={item.showPendingDivider}
            onSelectPendingTask={props.onOpenPendingTask}
            onDeletePendingTask={confirmDeletePendingTask}
            fullSwipeWidth={props.width - 20}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      }
      case "v2-thread": {
        const thread = item.item.thread;
        const threadKey = scopedThreadKey(thread.environmentId, thread.id);
        const botRoom = botConversations.rooms.find(
          (room) =>
            room.environmentId === thread.environmentId &&
            room.workerThreadId === thread.id &&
            !room.archived,
        );
        const botRunning = linkedBotRunning.has(threadKey);
        const scopeKey = scopedProjectKey(thread.environmentId, thread.projectId);
        const rowPermissions =
          rowPermissionsByEnvironmentId.get(thread.environmentId) ?? DEFAULT_THREAD_ROW_PERMISSIONS;
        return (
          <ThreadListV2Row
            selectionMode={selectionMode}
            multiSelected={selectedThreadKeys.has(threadKey)}
            onStartMultiSelect={startSelection}
            onToggleMultiSelect={toggleSelection}
            onNewThreadOnBranch={props.onNewThreadOnBranch}
            thread={thread}
            botActivityRunning={botRunning}
            botRoomDisclosure={
              botRoom
                ? {
                    room: botRoom,
                    collapsed: collapsedRoomParents.has(threadKey),
                    onToggle: () =>
                      setCollapsedRoomParents((previous) => {
                        const next = new Set(previous);
                        if (next.has(threadKey)) next.delete(threadKey);
                        else next.add(threadKey);
                        return next;
                      }),
                    onOpen: () =>
                      selectDetail({
                        name: "OpenClawWorkspace",
                        params: {
                          environmentId: botRoom.environmentId,
                          view: "room",
                          roomId: botRoom.id,
                          title: botRoom.title,
                        },
                      }),
                  }
                : undefined
            }
            variant={item.item.variant}
            projectFolder={item.projectFolderKey !== undefined}
            animationVisible={props.visible}
            hasQueuedMessages={item.hasQueuedMessages}
            snoozed={item.item.snoozed}
            pinned={item.item.pinned}
            wokeAt={item.item.wokeAt}
            snoozePresetMinute={item.snoozePresetMinute}
            resolvedSnoozePresets={
              item.snoozePresetMinute === undefined
                ? undefined
                : resolvedSnoozePresets.get(thread.environmentId)
            }
            snoozeWakeLabelText={item.snoozeWakeLabelText}
            timeLabel={item.timeLabel}
            project={projectByKey.get(scopeKey) ?? null}
            providerInstance={resolveProviderInstance(thread)}
            providers={providersByEnvironmentId.get(thread.environmentId)}
            environmentLabel={
              Object.keys(savedConnectionsById).length > 1
                ? (savedConnectionsById[thread.environmentId]?.environmentLabel ?? null)
                : null
            }
            environmentMachine={machineByEnvironmentId.get(thread.environmentId)}
            searchMatch={
              // Only rows listed for their messages show one and open at it.
              contentOnlyThreadKeys.has(
                threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
              )
                ? threadSearchMatchByKey.get(
                    threadSearchMatchKey({
                      environmentId: thread.environmentId,
                      threadId: thread.id,
                    }),
                  )
                : undefined
            }
            searchQuery={threadSearch.query}
            pane="sidebar"
            selected={
              !activeNewTask &&
              scopedThreadKey(thread.environmentId, thread.id) === selectedThreadKey
            }
            fullSwipeWidth={props.width - 20}
            onSelectThread={handleSelectThread}
            onOpenThreadPullRequests={handleOpenThreadPullRequests}
            onDeleteThread={confirmDeleteThread}
            threadSwipeMode={threadSwipeMode}
            onArchiveThread={archiveThread}
            onRenameThread={renameThread}
            onRegenerateThreadTitle={regenerateThreadTitle}
            titleRegenerationSupported={titleRegenerationEnvironmentIds.has(thread.environmentId)}
            canOperateThread={rowPermissions.canOperateThread}
            triageOnly={rowPermissions.triageOnly}
            canShareWithGuest={rowPermissions.canShareWithGuest}
            canMoveThreads={rowPermissions.canMoveThreads}
            canMoveWorkspace={rowPermissions.canMoveWorkspace}
            settlementSupported={settlementEnvironmentIds.has(thread.environmentId)}
            onSettleThread={settleThread}
            snoozeSupported={snoozeEnvironmentIds.has(thread.environmentId)}
            snoozePresets={snoozePresetsByEnvironmentId.get(thread.environmentId)}
            pinningSupported={pinningEnvironmentIds.has(thread.environmentId)}
            autoSettleOptOutSupported={autoSettleOptOutEnvironmentIds.has(thread.environmentId)}
            reorderSupported={
              item.item.pinned
                ? pinReorderEnvironmentIds.has(thread.environmentId)
                : !workingShelfEnabled && activeReorderEnvironmentIds.has(thread.environmentId)
            }
            canMoveUp={item.canMoveUp}
            canMoveDown={item.canMoveDown}
            onSnoozeThread={snoozeThread}
            onUnsnoozeThread={unsnoozeThread}
            onUnsettleThread={unsettleThread}
            onPinThread={pinThread}
            onUnpinThread={unpinThread}
            onSetThreadAutoSettle={setThreadAutoSettle}
            onMoveThread={(source, direction) => {
              const target =
                direction === "up"
                  ? item.moveUpTarget
                  : direction === "down"
                    ? item.moveDownTarget
                    : undefined;
              void moveThread(
                source,
                target === undefined
                  ? direction
                  : {
                      targetId: target,
                      placement: direction === "up" ? "before" : "after",
                      section: item.item.pinned ? "pinned" : "active",
                    },
              );
            }}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      }
      case "v2-working-shelf":
        return (
          <ThreadListV2WorkingShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleWorkingShelf}
            pane="sidebar"
          />
        );
      case "v2-snoozed-shelf":
        return (
          <ThreadListV2SnoozedShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleSnoozedShelf}
            pane="sidebar"
          />
        );
      case "v2-settled-shelf":
        return (
          <ThreadListV2SettledShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleSettledShelf}
            pane="sidebar"
          />
        );
      case "v2-show-more":
        return (
          <ThreadListV2ShowMoreRow
            pane="sidebar"
            hiddenCount={item.hiddenCount}
            {...(item.state === undefined ? {} : { state: item.state })}
            onPress={() =>
              showMoreOlderSettled(olderSettledShelf, olderSettledFailed, showMoreSettled)
            }
          />
        );
    }
  };
  const projectNavigation = (
    <>
      <CustomProjectGroupFilter
        groups={customGroups}
        projects={projects}
        threads={threads}
        selectedGroupId={selectedCustomGroupId}
        onSelect={(id) => {
          setSelectedCustomGroupId(id);
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }}
      />
      <ScrolledProjectLogos
        ref={updateProjectLogos}
        folders={folderRows}
        onReveal={(key, animated) =>
          void listRef.current?.scrollToKey({ key, animated, viewPosition: 0 })
        }
      />
    </>
  );
  const header = (
    <WorkspaceListHeader
      accessibilityLabel={gt("{appName}, Threads", { appName: "Bottega" })}
      onOpenEnvironments={props.onOpenEnvironmentSettings}
      onOpenSettings={props.onOpenSettings}
      search={{
        value: props.searchQuery,
        onChangeText: props.onSearchQueryChange,
        placeholder: gt("Search", { $context: "search field placeholder" }),
        accessibilityLabel: gt("Search threads"),
      }}
      sidebar={{
        width: props.width,
        visible: props.visible,
        onRequestVisibility: props.onRequestVisibility,
      }}
    />
  );
  const showAddEnvironment =
    !catalogState.isLoadingConnections &&
    !catalogState.hasReadyEnvironment &&
    !catalogState.hasConnectingEnvironment;
  const listEmpty = (
    <View>
      <Text
        className={
          Platform.OS === "android"
            ? "px-4 py-4 text-center text-sm text-drawer-foreground-muted"
            : "px-2 py-4 text-sm text-drawer-foreground-muted"
        }
      >
        {catalogState.isLoadingConnections
          ? gt("Loading threads…")
          : showAddEnvironment
            ? gt("No environments connected")
            : props.searchQuery.trim().length > 0
              ? threadSearch.isPending
                ? gt("Searching thread messages…")
                : threadSearch.failed
                  ? gt("Couldn't search thread messages")
                  : gt("No matching threads")
              : selectedCustomGroupId !== null
                ? gt("No threads in {group}", {
                    group:
                      customGroups.find((group) => group.id === selectedCustomGroupId)?.name ??
                      selectedCustomGroupId,
                  })
                : gt("No threads yet")}
      </Text>
      {showAddEnvironment ? (
        <View className={Platform.OS === "android" ? "self-center" : "px-2"}>
          <Button
            tone="primary"
            size="compact"
            icon="plus"
            label={gt("Add environment")}
            onPress={props.onOpenEnvironmentSettings}
          />
        </View>
      ) : null}
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <>
        {header}
        {projectNavigation}
        <View className="flex-1">
          <SwipeableScrollGateProvider enabled={swipeEnabled}>
            <GestureDetector gesture={sidebarScrollGesture}>
              <AnimatedLegendList
                ref={listRef}
                onFirstVisibleItemChanged={onFirstVisibleItemChanged}
                renderScrollComponent={NativeScrollView}
                itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                data={listItems}
                drawDistance={500}
                estimatedItemSize={40}
                extraData={listExtraData}
                getItemType={(item) => item.type}
                itemsAreEqual={sidebarItemsAreEqual}
                keyExtractor={(item) => item.key}
                renderItem={renderListItem}
                ListHeaderComponent={<BotSidebar sidebar search={props.searchQuery} />}
                automaticallyAdjustsScrollIndicatorInsets
                // The column lays the list under its bar, glass or solid; UIKit insets it past both.
                contentInsetAdjustmentBehavior="automatic"
                contentContainerStyle={[
                  styles.threadListContent,
                  {
                    paddingBottom: Math.max(insets.bottom, 16) + 16,
                    paddingTop: 6,
                  },
                ]}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                {...scrollGateHandlers}
                recycleItems
                scrollEventThrottle={16}
                showsVerticalScrollIndicator={false}
                style={styles.threadList}
                ListEmptyComponent={listEmpty}
              />
            </GestureDetector>
          </SwipeableScrollGateProvider>
          <ThreadUndoNotice visible={props.visible} selectionBar={selectionBar} />
        </View>
      </>
    );
  }

  // Android: the bar floats below the list.
  return (
    <View testID="thread-navigation-sidebar" className="flex-1 bg-header">
      <View
        className="flex-1"
        style={{
          marginHorizontal: 4,
          paddingBottom: insets.bottom,
          backgroundColor: drawerColor,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          overflow: "hidden",
        }}
      >
        {listItems.length === 0 ? (
          <>
            <BotSidebar sidebar search={props.searchQuery} />
            <View className="flex-1 items-center justify-center">{listEmpty}</View>
          </>
        ) : (
          <SwipeableScrollGateProvider enabled={swipeEnabled}>
            <GestureDetector gesture={sidebarScrollGesture}>
              {/* oxlint-disable-next-line bottega/require-registered-list-scroll -- The Android sidebar has no native header to register with. */}
              <AnimatedLegendList
                ref={listRef}
                onFirstVisibleItemChanged={onFirstVisibleItemChanged}
                itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                data={listItems}
                drawDistance={500}
                estimatedItemSize={40}
                extraData={listExtraData}
                getItemType={(item) => item.type}
                itemsAreEqual={sidebarItemsAreEqual}
                keyExtractor={(item) => item.key}
                renderItem={renderListItem}
                ListHeaderComponent={<BotSidebar sidebar search={props.searchQuery} />}
                contentContainerStyle={{
                  paddingBottom: floatingTabsEnabled
                    ? FLOATING_TABS.bottom + FLOATING_TABS.edge + fabSize
                    : Math.max(insets.bottom, 16) + fabClearance - insets.bottom,
                  paddingTop: 6,
                }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                {...scrollGateHandlers}
                recycleItems
                scrollEventThrottle={16}
                showsVerticalScrollIndicator={false}
                style={styles.threadList}
                ListEmptyComponent={listEmpty}
              />
            </GestureDetector>
          </SwipeableScrollGateProvider>
        )}
      </View>
      {projectNavigation}
      {header}
      <ThreadUndoNotice visible={props.visible} selectionBar={selectionBar} />
    </View>
  );
}

const styles = StyleSheet.create({
  threadList: {
    flex: 1,
  },
  threadListContent: {
    paddingHorizontal: 8,
  },
});

import type { EnvironmentId, SidebarProjectGroupingMode } from "@renaissancemind/contracts";
import { DEFAULT_SIDEBAR_PROJECT_SORT_ORDER } from "@renaissancemind/contracts";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";
import { createContext, createElement, useContext, useState, type PropsWithChildren } from "react";

import type { ThreadListFilters } from "../../persistence/mobile-preferences";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import type { HomeProjectSortOrder } from "./homeThreadList";

export interface HomeListOptions {
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedCustomGroupId: string | null;
  readonly projectSortOrder: HomeProjectSortOrder;
}

export interface ResolvedHomeListOptions extends HomeListOptions {
  readonly projectGroupingMode: SidebarProjectGroupingMode;
}

function defaultHomeListOptions(filters?: ThreadListFilters): HomeListOptions {
  return {
    selectedEnvironmentId: filters?.environmentId ?? null,
    selectedCustomGroupId: filters?.customGroupId ?? null,
    projectSortOrder:
      DEFAULT_SIDEBAR_PROJECT_SORT_ORDER === "manual"
        ? "updated_at"
        : DEFAULT_SIDEBAR_PROJECT_SORT_ORDER,
  };
}

interface SubmittedThread {
  readonly environmentId: EnvironmentId;
  readonly customGroupId: string | null;
  readonly groupedCustomGroupId: string | null;
  readonly folderKey: string | null;
}

interface HomeListOptionsContextValue {
  readonly revealSubmittedThread: (target: SubmittedThread) => void;
  readonly options: HomeListOptions;
  readonly updateOptions: (patch: Partial<HomeListOptions>) => void;
  readonly projectGroupingMode: SidebarProjectGroupingMode;
}

const HomeListOptionsContext = createContext<HomeListOptionsContextValue | null>(null);

export function HomeListOptionsProvider({
  children,
  projectGroupingMode,
  savedFilters,
}: PropsWithChildren<{
  readonly projectGroupingMode: SidebarProjectGroupingMode;
  readonly savedFilters?: ThreadListFilters | undefined;
}>) {
  const registry = useContext(RegistryContext);
  const [optionsAtom] = useState(() => Atom.make(defaultHomeListOptions(savedFilters)));
  const options = useAtomValue(optionsAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  // Only the scope persists; the sort order is per session. Updates read the
  // registry, so several in one event each build on the last and save it.
  const updateOptions = (patch: Partial<HomeListOptions>) => {
    const current = registry.get(optionsAtom);
    const next = { ...current, ...patch };
    registry.set(optionsAtom, next);
    if (
      next.selectedEnvironmentId !== current.selectedEnvironmentId ||
      next.selectedCustomGroupId !== current.selectedCustomGroupId
    ) {
      void savePreferences({
        threadListFilters: {
          environmentId: next.selectedEnvironmentId,
          projectKey: null,
          customGroupId: next.selectedCustomGroupId,
        },
      });
    }
  };
  // A draft can change machines independently of the list. Only a successful
  // submission should reveal its destination, never a draft edit or a retry.
  const revealSubmittedThread = (target: SubmittedThread) => {
    const { selectedEnvironmentId, selectedCustomGroupId } = registry.get(optionsAtom);
    const clearEnvironment =
      selectedEnvironmentId !== null && selectedEnvironmentId !== target.environmentId;
    // In a single-machine list the project has its own group. All machines
    // can inherit a group from another checkout of the same repository.
    const groupId =
      selectedEnvironmentId === target.environmentId
        ? target.customGroupId
        : target.groupedCustomGroupId;
    const clearGroup = selectedCustomGroupId !== null && selectedCustomGroupId !== groupId;
    if (clearEnvironment || clearGroup) {
      updateOptions({
        ...(clearEnvironment ? { selectedEnvironmentId: null } : {}),
        ...(clearGroup ? { selectedCustomGroupId: null } : {}),
      });
    }

    const preferences = registry.get(mobilePreferencesAtom);
    if (!AsyncResult.isSuccess(preferences)) return;
    const { workingShelfEnabled, threadListWorkingShelfExpanded, collapsedProjectGroups } =
      preferences.value;
    if (workingShelfEnabled) {
      if (!threadListWorkingShelfExpanded)
        void savePreferences({ threadListWorkingShelfExpanded: true });
    } else if (target.folderKey !== null && collapsedProjectGroups?.includes(target.folderKey)) {
      void savePreferences({
        transform: (current) => ({
          collapsedProjectGroups: (current.collapsedProjectGroups ?? []).filter(
            (key) => key !== target.folderKey,
          ),
        }),
      });
    }
  };
  const value = { options, updateOptions, projectGroupingMode, revealSubmittedThread };
  return createElement(HomeListOptionsContext, { value }, children);
}

export function useRevealSubmittedThread() {
  const shared = useContext(HomeListOptionsContext);
  return (target: SubmittedThread) => shared?.revealSubmittedThread(target);
}

export function useHomeListOptions(availableEnvironmentIds: ReadonlySet<EnvironmentId>) {
  const shared = useContext(HomeListOptionsContext);
  const [localOptions, setLocalOptions] = useState<HomeListOptions>(defaultHomeListOptions);
  const options = shared?.options ?? localOptions;
  const updateOptions =
    shared?.updateOptions ??
    ((patch: Partial<HomeListOptions>) => setLocalOptions((current) => ({ ...current, ...patch })));
  const selectedEnvironmentId =
    options.selectedEnvironmentId !== null &&
    availableEnvironmentIds.has(options.selectedEnvironmentId)
      ? options.selectedEnvironmentId
      : null;
  const availableOptions =
    selectedEnvironmentId === options.selectedEnvironmentId
      ? options
      : { ...options, selectedEnvironmentId };
  const resolvedOptions: ResolvedHomeListOptions = {
    ...availableOptions,
    projectGroupingMode: shared?.projectGroupingMode ?? "repository",
  };

  const setSelectedEnvironmentId = (value: EnvironmentId | null) => {
    updateOptions({ selectedEnvironmentId: value });
  };
  const setSelectedCustomGroupId = (value: string | null) => {
    updateOptions({ selectedCustomGroupId: value });
  };
  const setProjectSortOrder = (value: HomeProjectSortOrder) => {
    updateOptions({ projectSortOrder: value });
  };
  return {
    options: resolvedOptions,
    setSelectedEnvironmentId,
    setSelectedCustomGroupId,
    setProjectSortOrder,
  } as const;
}

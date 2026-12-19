import { Debouncer } from "@tanstack/react-pacer";
import { EnvironmentId, PullRequestMergeMethod } from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { create } from "zustand";
import { normalizeProjectPathForComparison } from "@renaissancemind/client-runtime/state/projects";
import { useWindowSessionStore } from "./windowSession";

export const PERSISTED_STATE_KEY = "bottega:ui-state:v1";
const WINDOW_SCOPE_SESSION_KEY = "bottega:window-scope:v1";
const LEGACY_PERSISTED_STATE_KEYS = [
  "bottega:renderer-state:v8",
  "bottega:renderer-state:v7",
  "bottega:renderer-state:v6",
  "bottega:renderer-state:v5",
  "bottega:renderer-state:v4",
  "bottega:renderer-state:v3",
  "codething:renderer-state:v4",
  "codething:renderer-state:v3",
  "codething:renderer-state:v2",
  "codething:renderer-state:v1",
] as const;

export interface PersistedUiState {
  projectExpandedById?: Record<string, boolean>;
  projectOrder?: string[];
  threadLastVisitedAtById?: Record<string, string>;
  collapsedProjectCwds?: string[];
  expandedProjectCwds?: string[];
  projectOrderCwds?: string[];
  defaultAdvertisedEndpointKey?: string | null;
  sidebarProjectScopeKey?: string | null;
  sidebarProjectScopeKeys?: string[];
  sidebarExcludedEnvironmentIds?: string[];
  sidebarCustomGroupId?: string | null;
  pullRequestMergeMethod?: string;
}

export interface UiProjectState {
  projectExpandedById: Record<string, boolean>;
  projectOrder: string[];
  sidebarProjectScopeKeys: string[];
  sidebarExcludedEnvironmentIds: EnvironmentId[];
  sidebarCustomGroupId: string | null;
}

export interface UiThreadState {
  threadLastVisitedAtById: Record<string, string>;
}

export interface UiEndpointState {
  defaultAdvertisedEndpointKey: string | null;
}

export interface UiPullRequestState {
  pullRequestMergeMethod: PullRequestMergeMethod;
}

export interface UiState
  extends UiProjectState, UiThreadState, UiEndpointState, UiPullRequestState {}

const initialState: UiState = {
  projectExpandedById: {},
  projectOrder: [],
  sidebarProjectScopeKeys: [],
  sidebarExcludedEnvironmentIds: [],
  sidebarCustomGroupId: null,
  threadLastVisitedAtById: {},
  defaultAdvertisedEndpointKey: null,
  pullRequestMergeMethod: "merge",
};

const LEGACY_PROJECT_CWD_PREFERENCE_PREFIX = "legacy-project-cwd:";
const LEGACY_PROJECT_EXPANSION_DEFAULT_KEY = "legacy-project-expansion-default";
let legacyKeysCleanedUp = false;

export function legacyProjectCwdPreferenceKey(cwd: string): string {
  return `${LEGACY_PROJECT_CWD_PREFERENCE_PREFIX}${normalizeProjectPathForComparison(cwd)}`;
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return [
    ...new Set(
      value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0),
    ),
  ];
}

function sanitizeBooleanRecord(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object") {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, boolean] => entry[0].length > 0 && typeof entry[1] === "boolean",
    ),
  );
}

function sanitizeOptionalKey(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

const isPullRequestMergeMethod = Schema.is(PullRequestMergeMethod);

function sanitizeTimestampRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] =>
        entry[0].length > 0 &&
        typeof entry[1] === "string" &&
        entry[1].length > 0 &&
        Number.isFinite(Date.parse(entry[1])),
    ),
  );
}

const isEnvironmentId = Schema.is(EnvironmentId);

export function parsePersistedState(parsed: PersistedUiState): UiState {
  const projectExpandedById =
    parsed.projectExpandedById === undefined
      ? (() => {
          const migrated: Record<string, boolean> = {};
          const collapsedProjectCwds = sanitizeStringArray(parsed.collapsedProjectCwds);
          const expandedProjectCwds = sanitizeStringArray(parsed.expandedProjectCwds);
          for (const cwd of collapsedProjectCwds) {
            migrated[legacyProjectCwdPreferenceKey(cwd)] = false;
          }
          for (const cwd of expandedProjectCwds) {
            migrated[legacyProjectCwdPreferenceKey(cwd)] = true;
          }
          if (!Array.isArray(parsed.collapsedProjectCwds) && expandedProjectCwds.length > 0) {
            migrated[LEGACY_PROJECT_EXPANSION_DEFAULT_KEY] = false;
          }
          return migrated;
        })()
      : sanitizeBooleanRecord(parsed.projectExpandedById);
  const projectOrder =
    parsed.projectOrder === undefined
      ? sanitizeStringArray(parsed.projectOrderCwds).map(legacyProjectCwdPreferenceKey)
      : sanitizeStringArray(parsed.projectOrder);

  return {
    projectExpandedById,
    projectOrder,
    threadLastVisitedAtById: sanitizeTimestampRecord(parsed.threadLastVisitedAtById),
    defaultAdvertisedEndpointKey: sanitizeOptionalKey(parsed.defaultAdvertisedEndpointKey),
    sidebarProjectScopeKeys: sanitizeStringArray(
      parsed.sidebarProjectScopeKeys ?? [parsed.sidebarProjectScopeKey],
    ),
    sidebarExcludedEnvironmentIds: sanitizeStringArray(parsed.sidebarExcludedEnvironmentIds).filter(
      isEnvironmentId,
    ),
    sidebarCustomGroupId: sanitizeOptionalKey(parsed.sidebarCustomGroupId),
    pullRequestMergeMethod: isPullRequestMergeMethod(parsed.pullRequestMergeMethod)
      ? parsed.pullRequestMergeMethod
      : initialState.pullRequestMergeMethod,
  };
}

function readWindowScopeOverride(): {
  readonly sidebarProjectScopeKeys: string[];
  readonly sidebarExcludedEnvironmentIds: EnvironmentId[];
  readonly sidebarCustomGroupId: string | null;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(WINDOW_SCOPE_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        sidebarProjectScopeKeys?: unknown;
        sidebarExcludedEnvironmentIds?: unknown;
        sidebarCustomGroupId?: unknown;
      };
      return {
        sidebarProjectScopeKeys: sanitizeStringArray(parsed.sidebarProjectScopeKeys),
        sidebarExcludedEnvironmentIds: sanitizeStringArray(
          parsed.sidebarExcludedEnvironmentIds,
        ).filter(isEnvironmentId),
        sidebarCustomGroupId: sanitizeOptionalKey(parsed.sidebarCustomGroupId),
      };
    }
  } catch {}
  const session = useWindowSessionStore.getState();
  if (
    !session.isPrimary &&
    (session.initialProjectScopeKeys.length > 0 || session.initialCustomGroupId !== null)
  ) {
    return {
      sidebarProjectScopeKeys: [...session.initialProjectScopeKeys],
      sidebarExcludedEnvironmentIds: [],
      sidebarCustomGroupId: session.initialCustomGroupId,
    };
  }
  return null;
}

function writeWindowScopeSession(state: UiState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      WINDOW_SCOPE_SESSION_KEY,
      JSON.stringify({
        sidebarProjectScopeKeys: state.sidebarProjectScopeKeys,
        sidebarExcludedEnvironmentIds: state.sidebarExcludedEnvironmentIds,
        sidebarCustomGroupId: state.sidebarCustomGroupId,
      }),
    );
  } catch {}
}

function readPersistedState(): UiState {
  if (typeof window === "undefined") {
    return initialState;
  }
  let base = initialState;
  try {
    const raw = window.localStorage.getItem(PERSISTED_STATE_KEY);
    if (!raw) {
      for (const legacyKey of LEGACY_PERSISTED_STATE_KEYS) {
        const legacyRaw = window.localStorage.getItem(legacyKey);
        if (!legacyRaw) {
          continue;
        }
        base = parsePersistedState(JSON.parse(legacyRaw) as PersistedUiState);
        break;
      }
    } else {
      base = parsePersistedState(JSON.parse(raw) as PersistedUiState);
    }
  } catch {
    base = initialState;
  }
  const windowScope = readWindowScopeOverride();
  return windowScope ? { ...base, ...windowScope } : base;
}

export function persistState(state: UiState): void {
  if (typeof window === "undefined") {
    return;
  }
  writeWindowScopeSession(state);
  try {
    const isPrimaryWindow = useWindowSessionStore.getState().isPrimary;
    let persistedScopeKeys = state.sidebarProjectScopeKeys;
    let persistedExcludedIds = isPrimaryWindow ? state.sidebarExcludedEnvironmentIds : [];
    let persistedCustomGroupId = state.sidebarCustomGroupId;
    if (!isPrimaryWindow) {
      const existingRaw = window.localStorage.getItem(PERSISTED_STATE_KEY);
      if (existingRaw) {
        const existingParsed = parsePersistedState(JSON.parse(existingRaw) as PersistedUiState);
        persistedScopeKeys = existingParsed.sidebarProjectScopeKeys;
        persistedExcludedIds = existingParsed.sidebarExcludedEnvironmentIds;
        persistedCustomGroupId = existingParsed.sidebarCustomGroupId;
      }
    }
    window.localStorage.setItem(
      PERSISTED_STATE_KEY,
      JSON.stringify({
        projectExpandedById: state.projectExpandedById,
        projectOrder: state.projectOrder,
        threadLastVisitedAtById: state.threadLastVisitedAtById,
        defaultAdvertisedEndpointKey: state.defaultAdvertisedEndpointKey,
        sidebarProjectScopeKeys: persistedScopeKeys,
        sidebarExcludedEnvironmentIds: persistedExcludedIds,
        sidebarCustomGroupId: persistedCustomGroupId,
        // Older clients read only this field.
        sidebarProjectScopeKey:
          persistedScopeKeys.length === 1 ? (persistedScopeKeys[0] ?? null) : null,
        pullRequestMergeMethod: state.pullRequestMergeMethod,
      } satisfies PersistedUiState),
    );
    if (!legacyKeysCleanedUp) {
      legacyKeysCleanedUp = true;
      for (const legacyKey of LEGACY_PERSISTED_STATE_KEYS) {
        window.localStorage.removeItem(legacyKey);
      }
    }
  } catch {}
}

const debouncedPersistState = new Debouncer(persistState, { wait: 500 });

export function markThreadVisited(state: UiState, threadId: string, visitedAt: string): UiState {
  const visitedAtMs = Date.parse(visitedAt);
  if (!Number.isFinite(visitedAtMs)) {
    return state;
  }
  const previousVisitedAt = state.threadLastVisitedAtById[threadId];
  const previousVisitedAtMs = previousVisitedAt ? Date.parse(previousVisitedAt) : NaN;
  if (
    Number.isFinite(previousVisitedAtMs) &&
    Number.isFinite(visitedAtMs) &&
    previousVisitedAtMs >= visitedAtMs
  ) {
    return state;
  }
  return {
    ...state,
    threadLastVisitedAtById: {
      ...state.threadLastVisitedAtById,
      [threadId]: visitedAt,
    },
  };
}

export function markThreadUnread(
  state: UiState,
  threadId: string,
  latestTurnCompletedAt: string | null | undefined,
): UiState {
  if (!latestTurnCompletedAt) {
    return state;
  }
  const latestTurnCompletedAtMs = Date.parse(latestTurnCompletedAt);
  if (Number.isNaN(latestTurnCompletedAtMs)) {
    return state;
  }
  const unreadVisitedAt = new Date(latestTurnCompletedAtMs - 1).toISOString();
  if (state.threadLastVisitedAtById[threadId] === unreadVisitedAt) {
    return state;
  }
  return {
    ...state,
    threadLastVisitedAtById: {
      ...state.threadLastVisitedAtById,
      [threadId]: unreadVisitedAt,
    },
  };
}

function setDefaultAdvertisedEndpointKey(state: UiState, key: string | null): UiState {
  const nextKey = key && key.length > 0 ? key : null;
  if (state.defaultAdvertisedEndpointKey === nextKey) {
    return state;
  }
  return {
    ...state,
    defaultAdvertisedEndpointKey: nextKey,
  };
}

function setSidebarProjectScopeKeys(state: UiState, projectKeys: readonly string[]): UiState {
  const nextKeys = sanitizeStringArray(projectKeys);
  if (
    nextKeys.length === state.sidebarProjectScopeKeys.length &&
    nextKeys.every((key, index) => key === state.sidebarProjectScopeKeys[index])
  ) {
    return state;
  }
  return {
    ...state,
    sidebarProjectScopeKeys: nextKeys,
  };
}

function setSidebarCustomGroupId(state: UiState, customGroupId: string | null): UiState {
  return state.sidebarCustomGroupId === customGroupId
    ? state
    : { ...state, sidebarCustomGroupId: customGroupId };
}

function setPullRequestMergeMethod(state: UiState, method: PullRequestMergeMethod): UiState {
  return state.pullRequestMergeMethod === method
    ? state
    : { ...state, pullRequestMergeMethod: method };
}

export function resolveProjectExpanded(
  projectExpandedById: Readonly<Record<string, boolean>>,
  preferenceKeys: readonly string[],
): boolean {
  for (const key of preferenceKeys) {
    const expanded = projectExpandedById[key];
    if (expanded !== undefined) {
      return expanded;
    }
  }
  return projectExpandedById[LEGACY_PROJECT_EXPANSION_DEFAULT_KEY] ?? true;
}

export function setProjectExpanded(
  state: UiState,
  projectIds: string | readonly string[],
  expanded: boolean,
): UiState {
  const ids = typeof projectIds === "string" ? [projectIds] : projectIds;
  const nextEntries = ids.filter((projectId) => state.projectExpandedById[projectId] !== expanded);
  if (nextEntries.length === 0) {
    return state;
  }
  const projectExpandedById = { ...state.projectExpandedById };
  for (const projectId of nextEntries) {
    projectExpandedById[projectId] = expanded;
  }
  return {
    ...state,
    projectExpandedById,
  };
}

export function reorderProjects(
  state: UiState,
  currentProjectOrder: readonly string[],
  draggedProjectIds: readonly string[],
  targetProjectIds: readonly string[],
): UiState {
  if (draggedProjectIds.length === 0) {
    return state;
  }
  const draggedSet = new Set(draggedProjectIds);
  const targetSet = new Set(targetProjectIds);
  if (draggedProjectIds.every((id) => targetSet.has(id))) {
    return state;
  }

  const originalTargetIndex = currentProjectOrder.findIndex((id) => targetSet.has(id));
  if (originalTargetIndex < 0) {
    return state;
  }

  const projectOrder = [...currentProjectOrder];

  const removed: string[] = [];
  let draggedBeforeTarget = 0;
  for (let i = projectOrder.length - 1; i >= 0; i--) {
    if (draggedSet.has(projectOrder[i]!)) {
      removed.unshift(projectOrder.splice(i, 1)[0]!);
      if (i < originalTargetIndex) {
        draggedBeforeTarget++;
      }
    }
  }
  if (removed.length === 0) {
    return state;
  }

  const insertIndex = originalTargetIndex - Math.max(0, draggedBeforeTarget - 1);
  projectOrder.splice(insertIndex, 0, ...removed);
  return {
    ...state,
    projectOrder,
  };
}

interface UiStateStore extends UiState {
  markThreadVisited: (threadId: string, visitedAt: string) => void;
  markThreadUnread: (threadId: string, latestTurnCompletedAt: string | null | undefined) => void;
  setDefaultAdvertisedEndpointKey: (key: string | null) => void;
  setSidebarProjectScopeKeys: (projectKeys: readonly string[]) => void;
  setSidebarCustomGroupId: (customGroupId: string | null) => void;
  setPullRequestMergeMethod: (method: PullRequestMergeMethod) => void;
  setProjectExpanded: (projectIds: string | readonly string[], expanded: boolean) => void;
  reorderProjects: (
    currentProjectOrder: readonly string[],
    draggedProjectIds: readonly string[],
    targetProjectIds: readonly string[],
  ) => void;
}

export const useUiStateStore = create<UiStateStore>((set) => ({
  ...readPersistedState(),
  markThreadVisited: (threadId, visitedAt) =>
    set((state) => markThreadVisited(state, threadId, visitedAt)),
  markThreadUnread: (threadId, latestTurnCompletedAt) =>
    set((state) => markThreadUnread(state, threadId, latestTurnCompletedAt)),
  setDefaultAdvertisedEndpointKey: (key) =>
    set((state) => setDefaultAdvertisedEndpointKey(state, key)),
  setSidebarProjectScopeKeys: (projectKeys) =>
    set((state) => setSidebarProjectScopeKeys(state, projectKeys)),
  setSidebarCustomGroupId: (customGroupId) =>
    set((state) => setSidebarCustomGroupId(state, customGroupId)),
  setPullRequestMergeMethod: (method) => set((state) => setPullRequestMergeMethod(state, method)),
  setProjectExpanded: (projectIds, expanded) =>
    set((state) => setProjectExpanded(state, projectIds, expanded)),
  reorderProjects: (currentProjectOrder, draggedProjectIds, targetProjectIds) =>
    set((state) =>
      reorderProjects(state, currentProjectOrder, draggedProjectIds, targetProjectIds),
    ),
}));

let applyingExternalStorageSync = false;
useUiStateStore.subscribe((state) => {
  if (applyingExternalStorageSync) return;
  debouncedPersistState.maybeExecute(state);
});

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeunload", () => {
    debouncedPersistState.flush();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== PERSISTED_STATE_KEY || !event.newValue) return;
    try {
      const incoming = parsePersistedState(JSON.parse(event.newValue) as PersistedUiState);
      applyingExternalStorageSync = true;
      useUiStateStore.setState((current) => ({
        ...current,
        projectExpandedById: incoming.projectExpandedById,
        projectOrder: incoming.projectOrder,
        threadLastVisitedAtById: incoming.threadLastVisitedAtById,
        defaultAdvertisedEndpointKey: incoming.defaultAdvertisedEndpointKey,
        pullRequestMergeMethod: incoming.pullRequestMergeMethod,
      }));
    } catch {
    } finally {
      applyingExternalStorageSync = false;
    }
  });
}

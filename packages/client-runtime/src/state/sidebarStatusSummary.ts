import { scopedThreadKey, scopeThreadRef } from "../environment/index.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "./models.ts";
import { effectiveSnoozed, threadWokeAt } from "./threadSettled.ts";
import { resolveThreadActivityTimestamp } from "./threadSort.ts";
import { isBotExecutionThread, type ScopedThreadRef } from "@renaissancemind/contracts";

import {
  filterSidebarV2VisibleThreads,
  hasUnseenCompletion,
  resolveSidebarRowStatus,
  shouldHighlightThreadStatus,
  type SidebarThreadStatus,
} from "./sidebarPresentation.ts";

export type SidebarStatusGroupKind = "working" | "waiting" | "attention" | "failed" | "done";

export const SIDEBAR_STATUS_GROUP_PRIORITY: readonly SidebarStatusGroupKind[] = [
  "attention",
  "failed",
  "working",
  "waiting",
  "done",
];

type GroupedRowStatus = Exclude<SidebarThreadStatus, "ready">;
export type SidebarStatusSubKind = GroupedRowStatus | "goal" | "woke" | "done";

const GROUP_BY_ROW_STATUS = {
  preparing: "working",
  working: "working",
  waiting: "waiting",
  approval: "attention",
  input: "attention",
  request: "attention",
  limited: "attention",
  failed: "failed",
} as const satisfies Record<GroupedRowStatus, SidebarStatusGroupKind>;

export interface SidebarStatusSessionItem {
  readonly thread: EnvironmentThreadShell;
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
  readonly project: EnvironmentProject | null;
  readonly projectDisplayName: string | null;
  readonly group: SidebarStatusGroupKind;
  readonly subStatus: SidebarStatusSubKind;
  readonly activityTimestampMs: number;
}

export interface SidebarStatusGroup {
  readonly kind: SidebarStatusGroupKind;
  readonly items: readonly SidebarStatusSessionItem[];
}

export const SIDEBAR_STATUS_GROUP_ORDER: readonly SidebarStatusGroupKind[] = [
  "working",
  "waiting",
  "attention",
  "failed",
  "done",
];

export type SidebarStatusGroupVisibility = Readonly<Record<SidebarStatusGroupKind, boolean>>;

export function resolveSidebarStatusGroupVisibility(
  overrides?: Readonly<Record<string, boolean>>,
): SidebarStatusGroupVisibility {
  return Object.fromEntries(
    SIDEBAR_STATUS_GROUP_ORDER.map((kind) => [kind, overrides?.[kind] ?? true]),
  ) as SidebarStatusGroupVisibility;
}

/** Stores only categories turned off so future status categories stay visible by default. */
export function setSidebarStatusGroupVisibility(
  overrides: Readonly<Record<string, boolean>> | undefined,
  kind: SidebarStatusGroupKind,
  visible: boolean,
): Record<string, boolean> {
  const { [kind]: _previous, ...rest } = overrides ?? {};
  return visible ? rest : { ...rest, [kind]: false };
}

export function isDefaultSidebarStatusGroupVisibility(
  visibility: SidebarStatusGroupVisibility,
): boolean {
  return SIDEBAR_STATUS_GROUP_ORDER.every((kind) => visibility[kind]);
}

export function filterSidebarStatusGroups(
  groups: readonly SidebarStatusGroup[],
  overrides?: Readonly<Record<string, boolean>>,
): readonly SidebarStatusGroup[] {
  const visibility = resolveSidebarStatusGroupVisibility(overrides);
  return groups.filter((group) => visibility[group.kind]);
}

function classifySidebarStatusSession(input: {
  readonly thread: EnvironmentThreadShell;
  readonly lastVisitedAt: string | undefined;
  readonly now: string;
}): { readonly group: SidebarStatusGroupKind; readonly subStatus: SidebarStatusSubKind } | null {
  const { thread, lastVisitedAt, now } = input;
  const status = resolveSidebarRowStatus({ ...thread, lastVisitedAt });
  if (!shouldHighlightThreadStatus(thread, status)) return null;

  if (status !== "ready") {
    return {
      group: GROUP_BY_ROW_STATUS[status],
      subStatus: status === "working" && thread.goal?.status === "active" ? "goal" : status,
    };
  }

  const wokeAt = threadWokeAt(thread, { now });
  const wakeMs = Date.parse(wokeAt ?? "");
  const visitedMs = Date.parse(lastVisitedAt ?? "");
  const isWoke =
    Number.isFinite(wakeMs) &&
    (!Number.isFinite(visitedMs) || visitedMs < wakeMs) &&
    thread.settledOverride !== "settled";
  if (isWoke) {
    return { group: "attention", subStatus: "woke" };
  }

  if (
    thread.settledOverride !== "settled" &&
    !effectiveSnoozed(thread, { now }) &&
    hasUnseenCompletion({ ...thread, lastVisitedAt })
  ) {
    return { group: "done", subStatus: "done" };
  }

  return null;
}

export function buildSidebarStatusGroups(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectDisplayNameByKey: ReadonlyMap<string, string>;
  readonly now: string;
}): readonly SidebarStatusGroup[] {
  const listedThreads = input.threads.filter(
    (thread) => !isBotExecutionThread(thread.id) || thread.pinnedAt !== null,
  );
  const visibleThreads = filterSidebarV2VisibleThreads(
    listedThreads,
    null,
    input.delegatedUnderParent,
  );

  const buckets = new Map<SidebarStatusGroupKind, SidebarStatusSessionItem[]>(
    SIDEBAR_STATUS_GROUP_ORDER.map((kind) => [kind, []]),
  );

  for (const thread of visibleThreads) {
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    const threadKey = scopedThreadKey(threadRef);
    const lastVisitedAt =
      thread.lastVisitedAt === undefined
        ? input.localLastVisitedAtById[threadKey]
        : (thread.lastVisitedAt ?? undefined);
    const classified = classifySidebarStatusSession({
      thread,
      lastVisitedAt,
      now: input.now,
    });
    if (classified === null) continue;

    const projectKey = `${thread.environmentId}:${thread.projectId}`;
    const project = input.projectByKey.get(projectKey) ?? null;
    const projectDisplayName =
      input.projectDisplayNameByKey.get(projectKey) ?? project?.title ?? null;

    buckets.get(classified.group)?.push({
      thread,
      threadRef,
      threadKey,
      project,
      projectDisplayName,
      group: classified.group,
      subStatus: classified.subStatus,
      activityTimestampMs:
        [resolveThreadActivityTimestamp(thread), thread.updatedAt, thread.createdAt]
          .map((timestamp) => Date.parse(timestamp ?? ""))
          .find(Number.isFinite) ?? 0,
    });
  }

  const groups: SidebarStatusGroup[] = [];
  for (const kind of SIDEBAR_STATUS_GROUP_ORDER) {
    const items = buckets.get(kind);
    if (!items || items.length === 0) continue;
    items.sort(
      (left, right) =>
        right.activityTimestampMs - left.activityTimestampMs ||
        left.thread.title.localeCompare(right.thread.title),
    );
    groups.push({ kind, items });
  }
  return groups;
}

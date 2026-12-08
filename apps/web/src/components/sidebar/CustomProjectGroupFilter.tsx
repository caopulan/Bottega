import type { CustomProjectGroupSummary } from "@renaissancemind/client-runtime/state/custom-project-groups";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/models";
import type { ContextMenuSource } from "@renaissancemind/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { LayoutGridIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { useUiStateStore } from "../../uiStateStore";
import {
  buildSidebarStatusGroups,
  SIDEBAR_STATUS_GROUP_PRIORITY,
  type SidebarStatusGroupKind,
} from "./sidebarStatusSummary";
import { CustomProjectGroupIcon } from "./CustomProjectGroupIcon";

type BadgeKind = SidebarStatusGroupKind;

type GroupStatusCounts = Record<SidebarStatusGroupKind, number>;

const EMPTY_COUNTS: GroupStatusCounts = {
  working: 0,
  waiting: 0,
  attention: 0,
  failed: 0,
  done: 0,
};
const BADGE_CLASS: Record<BadgeKind, string> = {
  attention: "bg-amber-600 text-white",
  failed: "bg-red-600 text-white",
  working: "bg-blue-600 text-white",
  waiting: "bg-zinc-600 text-white",
  done: "bg-emerald-600 text-white",
};
const BADGE_LABEL: Record<BadgeKind, string> = {
  attention: msg("needs attention"),
  failed: msg("failed"),
  working: msg("working"),
  waiting: msg("waiting"),
  done: msg("completed"),
};

function badgeOf(counts: GroupStatusCounts): { kind: BadgeKind; count: number } | null {
  for (const kind of SIDEBAR_STATUS_GROUP_PRIORITY) {
    if (counts[kind] > 0) return { kind, count: counts[kind] };
  }
  return null;
}

function increment(counts: GroupStatusCounts, kind: SidebarStatusGroupKind): void {
  counts[kind] += 1;
}

export function CustomProjectGroupFilter({
  groups,
  threads,
  projects,
  delegatedUnderParent,
  selectedGroupId,
  onSelect,
  onGroupContextMenu,
}: {
  readonly groups: readonly CustomProjectGroupSummary[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly projects: readonly EnvironmentProject[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly selectedGroupId: string | null;
  readonly onSelect: (groupId: string | null) => void;
  readonly onGroupContextMenu: (
    group: CustomProjectGroupSummary,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const nowMinute = useNowMinute();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const statusGroups = buildSidebarStatusGroups({
    threads,
    delegatedUnderParent,
    localLastVisitedAtById,
    projectByKey,
    projectDisplayNameByKey: new Map(),
    now: `${nowMinute}Z`,
  });
  const countsByGroupId = new Map<string, GroupStatusCounts>();
  const allCounts = { ...EMPTY_COUNTS };
  for (const statusGroup of statusGroups) {
    for (const item of statusGroup.items) {
      increment(allCounts, statusGroup.kind);
      const groupId = item.project?.customGroup?.id;
      if (!groupId) continue;
      const counts = countsByGroupId.get(groupId) ?? { ...EMPTY_COUNTS };
      increment(counts, statusGroup.kind);
      countsByGroupId.set(groupId, counts);
    }
  }

  const renderTag = (
    id: string | null,
    label: string,
    icon: ReactNode,
    counts: GroupStatusCounts,
  ) => {
    const selected = selectedGroupId === id;
    const badge = badgeOf(counts);
    return (
      <button
        key={id ?? "all"}
        type="button"
        aria-pressed={selected}
        aria-label={
          badge
            ? gt("{group}, {count} {status}", {
                group: label,
                count: badge.count,
                status: m(BADGE_LABEL[badge.kind]),
              })
            : label
        }
        className={cn(
          "relative flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-xs leading-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          selected
            ? "border-primary/45 bg-primary/10 text-foreground"
            : "border-border/70 bg-sidebar-row-hover/45 text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        )}
        onClick={(event) => {
          onSelect(id);
          event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
        }}
        onContextMenu={(event) => {
          if (id === null) return;
          const group = groups.find((candidate) => candidate.id === id);
          if (!group) return;
          event.preventDefault();
          onGroupContextMenu(
            group,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
      >
        {icon}
        <span className="max-w-32 truncate">{label}</span>
        {badge ? (
          <span
            aria-hidden="true"
            className={cn(
              "absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-3xs font-semibold tabular-nums ring-1 ring-sidebar",
              BADGE_CLASS[badge.kind],
            )}
          >
            {badge.count > 99 ? "99+" : badge.count}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div
      role="toolbar"
      aria-label={gt("Project groups")}
      className="-mt-0.5 -mb-1 flex gap-1.5 overflow-x-auto pt-1.5 pr-1.5 pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {renderTag(
        null,
        gt("All", { $context: "project group filter" }),
        <LayoutGridIcon aria-hidden="true" className="size-3 shrink-0" />,
        allCounts,
      )}
      {groups.map((group) =>
        renderTag(
          group.id,
          group.name,
          <CustomProjectGroupIcon group={group} className="size-3" />,
          countsByGroupId.get(group.id) ?? EMPTY_COUNTS,
        ),
      )}
    </div>
  );
}

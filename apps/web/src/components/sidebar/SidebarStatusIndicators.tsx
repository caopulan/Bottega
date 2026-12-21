import { scopedThreadKey } from "@renaissancemind/client-runtime/environment";
import { sidebarStatusHasFlow } from "@renaissancemind/client-runtime/state/sidebar-presentation";
import type { ScopedThreadRef } from "@renaissancemind/contracts";
import { useRouter } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import {
  AlarmClockIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  FolderIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
  UserRoundIcon,
} from "lucide-react";
import { memo, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useShownThreadRouteTarget } from "../../hooks/useShownThreadRouteTarget";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { cn } from "../../lib/utils";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import { useDelegatedUnderParent, useProjects, useQuietThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { textDirection } from "../../textDirection";
import { useUiStateStore } from "../../uiStateStore";
import { SidebarProjectFavicon } from "../EnvironmentAvatar";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SidebarMenuItem, useSidebar } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  buildSidebarStatusGroups,
  filterSidebarStatusGroups,
  SIDEBAR_STATUS_GROUP_PRIORITY,
  type SidebarStatusGroup,
  type SidebarStatusGroupKind,
  type SidebarStatusSessionItem,
  type SidebarStatusSubKind,
} from "./sidebarStatusSummary";

const GROUP_META = {
  working: {
    title: msg("Working", { $context: "sidebar footer status group heading" }),
    ariaSummary: msg(
      "{count, plural, one {{count} working session} other {{count} working sessions}}",
    ),
    numberClassName: "text-info-foreground",
    dotClassName: "bg-info",
    headerTextClassName: "text-info-foreground",
  },
  waiting: {
    title: msg("Waiting", { $context: "thread status" }),
    ariaSummary: msg(
      "{count, plural, one {{count} waiting session} other {{count} waiting sessions}}",
    ),
    numberClassName: "text-muted-foreground",
    dotClassName: "bg-muted-foreground",
    headerTextClassName: "text-muted-foreground",
  },
  attention: {
    title: msg("Needs attention", { $context: "sidebar footer status group heading" }),
    ariaSummary: msg(
      "{count, plural, one {{count} session needs attention} other {{count} sessions need attention}}",
    ),
    numberClassName: "text-warning-foreground",
    dotClassName: "bg-warning",
    headerTextClassName: "text-warning-foreground",
  },
  failed: {
    title: msg("Failed", { $context: "sidebar footer status group heading" }),
    ariaSummary: msg(
      "{count, plural, one {{count} failed session} other {{count} failed sessions}}",
    ),
    numberClassName: "text-error-foreground",
    dotClassName: "bg-error",
    headerTextClassName: "text-error-foreground",
  },
  done: {
    title: msg("Completed", { $context: "sidebar footer status group heading" }),
    ariaSummary: msg(
      "{count, plural, one {{count} completed session} other {{count} completed sessions}}",
    ),
    numberClassName: "text-success-foreground",
    dotClassName: "bg-success",
    headerTextClassName: "text-success-foreground",
  },
} as const satisfies Record<
  SidebarStatusGroupKind,
  {
    readonly title: string;
    readonly ariaSummary: string;
    readonly numberClassName: string;
    readonly dotClassName: string;
    readonly headerTextClassName: string;
  }
>;

const SUB_STATUS_META = {
  preparing: {
    label: msg("Setting up"),
    className: "text-info-foreground",
    Icon: CircleDashedIcon,
  },
  working: {
    label: msg("Working", { $context: "thread status" }),
    className: "text-info-foreground",
    Icon: CircleDashedIcon,
  },
  waiting: {
    label: msg("Waiting", { $context: "thread status" }),
    className: "text-muted-foreground",
    Icon: CircleDotDashedIcon,
  },
  goal: {
    label: msg("Goal", { $context: "thread status: working on a goal" }),
    className: "text-info-foreground",
    Icon: CircleDashedIcon,
  },
  approval: {
    label: msg("Approval", { $context: "thread status: needs approval" }),
    className: "text-warning-foreground",
    Icon: ShieldQuestionIcon,
  },
  input: {
    label: msg("Input", { $context: "thread status: needs user input" }),
    className: "text-indigo-600 dark:text-indigo-300",
    Icon: MessageCircleQuestionIcon,
  },
  request: {
    label: msg("Request", { $context: "thread status: guest request" }),
    className: "text-guest-foreground",
    Icon: UserRoundIcon,
  },
  limited: {
    label: msg("Limited", { $context: "thread status: usage limited" }),
    className: "text-warning-foreground",
    Icon: CircleAlertIcon,
  },
  woke: {
    label: msg("Woke", { $context: "thread status: woke from snooze" }),
    className: "text-warning-foreground",
    Icon: AlarmClockIcon,
  },
  failed: {
    label: msg("Failed", { $context: "thread status" }),
    className: "text-error-foreground",
    Icon: CircleAlertIcon,
  },
  done: {
    label: msg("Done", { $context: "thread status" }),
    className: "text-success-foreground",
    Icon: CircleCheckIcon,
  },
} as const satisfies Record<
  SidebarStatusSubKind,
  {
    readonly label: string;
    readonly className: string;
    readonly Icon: typeof CircleDashedIcon;
  }
>;

function SidebarStatusSessionRow({
  item,
  isActive,
  onSelect,
}: {
  item: SidebarStatusSessionItem;
  isActive: boolean;
  onSelect: (item: SidebarStatusSessionItem) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const subMeta = SUB_STATUS_META[item.subStatus];
  const SubIcon = subMeta.Icon;

  return (
    <button
      type="button"
      data-testid={`sidebar-status-session-${item.thread.id}`}
      onClick={() => onSelect(item)}
      className={cn(
        "group/status-item flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isActive
          ? "bg-sidebar-row-active text-foreground"
          : "hover:bg-sidebar-row-hover text-foreground",
      )}
    >
      <span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted/45">
        {item.project ? (
          <SidebarProjectFavicon project={item.project} className="size-4" />
        ) : (
          <FolderIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-2xs leading-tight text-muted-foreground">
          {item.projectDisplayName ?? gt("No project")}
        </span>
        <span
          className="truncate text-xs leading-snug font-medium text-foreground"
          dir={textDirection(item.thread.title)}
        >
          {item.thread.title}
        </span>
      </span>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-sm px-1 py-0.5 text-2xs font-medium",
          subMeta.className,
        )}
      >
        <SubIcon aria-hidden className="size-3 shrink-0" />
        <span>{m(subMeta.label)}</span>
      </span>
    </button>
  );
}

function SidebarStatusBadge({
  group,
  activeThreadKey,
  flowEnabled,
  onSelectSession,
}: {
  group: SidebarStatusGroup;
  activeThreadKey: string | null;
  flowEnabled: boolean;
  onSelectSession: (item: SidebarStatusSessionItem) => void;
}) {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const meta = GROUP_META[group.kind];
  const count = group.items.length;
  const displayCount = count > 99 ? "99+" : String(count);
  const hasFlow = flowEnabled && sidebarStatusHasFlow(group.kind);

  const handleSelect = (item: SidebarStatusSessionItem) => {
    setOpen(false);
    onSelectSession(item);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover
        delay={80}
        closeDelay={180}
        render={
          <button
            type="button"
            data-testid={`sidebar-status-badge-${group.kind}`}
            data-status-tone={group.kind}
            data-status-flow={hasFlow ? "" : undefined}
            aria-label={m(meta.ariaSummary, { count })}
            className="sidebar-status-ring relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset active:scale-95"
          />
        }
      >
        {hasFlow && (
          <>
            <span
              aria-hidden
              ref={observeVisibleAnimation}
              className="sidebar-status-ring-beam pointer-events-none absolute -inset-1/2"
            />
            <span
              aria-hidden
              className="sidebar-status-ring-core pointer-events-none absolute inset-[1.75px] rounded-full"
            />
          </>
        )}
        <span
          className={cn(
            "relative z-10 text-3xs leading-none font-semibold tracking-tight tabular-nums select-none",
            meta.numberClassName,
          )}
        >
          {displayCount}
        </span>
      </PopoverTrigger>
      <PopoverPopup
        side="top"
        align="start"
        sideOffset={8}
        padding="none"
        className="w-72 max-w-[calc(100vw-2rem)]"
      >
        <div
          data-testid={`sidebar-status-card-${group.kind}`}
          className="flex flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", meta.dotClassName)} />
              <span className={cn("truncate text-xs font-medium", meta.headerTextClassName)}>
                {m(meta.title)}
              </span>
            </span>
            <span className="rounded-full bg-muted/70 px-1.5 py-0.5 text-3xs leading-none font-medium tabular-nums text-muted-foreground">
              {count}
            </span>
          </div>
          <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto p-1">
            {group.items.map((item) => (
              <SidebarStatusSessionRow
                key={item.threadKey}
                item={item}
                isActive={activeThreadKey === item.threadKey}
                onSelect={handleSelect}
              />
            ))}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function SidebarStatusSummaryBadge({
  groups,
  activeThreadKey,
  flowEnabled,
  onSelectSession,
}: {
  groups: readonly SidebarStatusGroup[];
  activeThreadKey: string | null;
  flowEnabled: boolean;
  onSelectSession: (item: SidebarStatusSessionItem) => void;
}) {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const priorityKind =
    SIDEBAR_STATUS_GROUP_PRIORITY.find((kind) => groups.some((group) => group.kind === kind)) ??
    "working";
  const meta = GROUP_META[priorityKind];
  const totalCount = groups.reduce((sum, group) => sum + group.items.length, 0);
  const displayCount = totalCount > 99 ? "99+" : String(totalCount);
  const hasFlow = flowEnabled && sidebarStatusHasFlow(priorityKind);
  const ariaSummary = groups
    .map((group) => m(GROUP_META[group.kind].ariaSummary, { count: group.items.length }))
    .join(", ");

  const handleSelect = (item: SidebarStatusSessionItem) => {
    setOpen(false);
    onSelectSession(item);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover
        delay={80}
        closeDelay={180}
        render={
          <button
            type="button"
            data-testid="sidebar-status-badge-summary"
            data-status-tone={priorityKind}
            data-status-flow={hasFlow ? "" : undefined}
            aria-label={ariaSummary}
            className="sidebar-status-ring relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset active:scale-95"
          />
        }
      >
        {hasFlow && (
          <>
            <span
              aria-hidden
              ref={observeVisibleAnimation}
              className="sidebar-status-ring-beam pointer-events-none absolute -inset-1/2"
            />
            <span
              aria-hidden
              className="sidebar-status-ring-core pointer-events-none absolute inset-[1.75px] rounded-full"
            />
          </>
        )}
        <span
          className={cn(
            "relative z-10 text-3xs leading-none font-semibold tracking-tight tabular-nums select-none",
            meta.numberClassName,
          )}
        >
          {displayCount}
        </span>
      </PopoverTrigger>
      <PopoverPopup
        side="top"
        align="start"
        sideOffset={8}
        padding="none"
        className="w-72 max-w-[calc(100vw-2rem)]"
      >
        <div
          data-testid="sidebar-status-card-summary"
          className="flex max-h-80 flex-col overflow-y-auto"
        >
          {groups.map((group, index) => {
            const groupMeta = GROUP_META[group.kind];
            return (
              <div key={group.kind} className={cn(index > 0 && "border-t border-border/60")}>
                <div className="flex items-center justify-between gap-2 border-b border-border/40 px-3 py-1.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden
                      className={cn("size-2 shrink-0 rounded-full", groupMeta.dotClassName)}
                    />
                    <span
                      className={cn("truncate text-xs font-medium", groupMeta.headerTextClassName)}
                    >
                      {m(groupMeta.title)}
                    </span>
                  </span>
                  <span className="rounded-full bg-muted/70 px-1.5 py-0.5 text-3xs leading-none font-medium tabular-nums text-muted-foreground">
                    {group.items.length}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 p-1">
                  {group.items.map((item) => (
                    <SidebarStatusSessionRow
                      key={item.threadKey}
                      item={item}
                      isActive={activeThreadKey === item.threadKey}
                      onSelect={handleSelect}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function SidebarStatusEmptyBadge() {
  const gt = useGT();
  const label = gt("No active sessions");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="status"
            data-testid="sidebar-status-badge-empty"
            data-status-tone="waiting"
            aria-label={label}
            className="sidebar-status-ring relative inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full opacity-70"
          />
        }
      >
        <span className="relative z-10 text-3xs leading-none font-semibold tracking-tight tabular-nums select-none text-muted-foreground">
          0
        </span>
      </TooltipTrigger>
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

export const SidebarStatusIndicators = memo(function SidebarStatusIndicators({
  onLocateThread,
}: {
  onLocateThread?: ((threadRef: ScopedThreadRef, tone: SidebarStatusGroupKind) => void) | undefined;
}) {
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  const ringMode = useClientSettings((settings) => settings.sidebarStatusRingMode);
  const ringGroupOverrides = useClientSettings((settings) => settings.sidebarStatusRingGroups);
  const ringFlow = useClientSettings((settings) => settings.sidebarStatusRingFlow);
  const ringShowEmpty = useClientSettings((settings) => settings.sidebarStatusRingShowEmpty);
  const excludedIds = useUiStateStore((state) => state.sidebarExcludedEnvironmentIds);
  const excluded = new Set(excludedIds);
  const allThreads = useQuietThreadShells();
  const threads =
    excluded.size === 0
      ? allThreads
      : allThreads.filter((thread) => !excluded.has(thread.environmentId));
  const delegatedUnderParent = useDelegatedUnderParent();
  const projects = useProjects();
  const projectGroups = useSidebarProjectGroups(null, excluded);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const nowMinute = useNowMinute();
  const snoozeWakeClock = useSnoozeWakeClock(threads);
  const { shownTarget } = useShownThreadRouteTarget();

  const activeThreadKey =
    shownTarget?.kind === "server" ? scopedThreadKey(shownTarget.threadRef) : null;

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const projectDisplayNameByKey = new Map(
    projectGroups.flatMap((group) =>
      group.memberProjects.map(
        (project) => [`${project.environmentId}:${project.id}`, group.displayName] as const,
      ),
    ),
  );

  const nowMs = Math.max(Date.parse(`${nowMinute}:00.000Z`) || 0, snoozeWakeClock);
  const nowIso = new Date(nowMs).toISOString();

  const allGroups = buildSidebarStatusGroups({
    threads,
    delegatedUnderParent,
    localLastVisitedAtById,
    projectByKey,
    projectDisplayNameByKey,
    now: nowIso,
  });

  if (ringMode === "hidden") return null;

  const groups = filterSidebarStatusGroups(allGroups, ringGroupOverrides);

  if (groups.length === 0) {
    if (!ringShowEmpty) return null;
    return (
      <SidebarMenuItem className="flex min-w-0 shrink items-center">
        <span aria-hidden className="mr-1.5 h-4 w-px shrink-0 bg-sidebar-border/70" />
        <div
          data-testid="sidebar-status-indicators"
          className="-mx-1 -my-1 flex min-w-0 items-center gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none]"
        >
          <SidebarStatusEmptyBadge />
        </div>
      </SidebarMenuItem>
    );
  }

  const handleSelectSession = (item: SidebarStatusSessionItem) => {
    if (onLocateThread) {
      onLocateThread(item.threadRef, item.group);
      return;
    }
    if (isMobile) {
      setOpenMobile(false);
    }
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(item.threadRef),
    });
  };

  return (
    <SidebarMenuItem className="flex min-w-0 shrink items-center">
      <span aria-hidden className="mr-1.5 h-4 w-px shrink-0 bg-sidebar-border/70" />
      <div
        data-testid="sidebar-status-indicators"
        className="-mx-1 -my-1 flex min-w-0 items-center gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none]"
      >
        {ringMode === "compact" ? (
          <SidebarStatusSummaryBadge
            groups={groups}
            activeThreadKey={activeThreadKey}
            flowEnabled={ringFlow}
            onSelectSession={handleSelectSession}
          />
        ) : (
          groups.map((group) => (
            <SidebarStatusBadge
              key={group.kind}
              group={group}
              activeThreadKey={activeThreadKey}
              flowEnabled={ringFlow}
              onSelectSession={handleSelectSession}
            />
          ))
        )}
      </div>
    </SidebarMenuItem>
  );
});

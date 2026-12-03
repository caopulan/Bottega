import { useAtomValue } from "@effect/atom-react";
import { toServerClock } from "@t3tools/client-runtime/clock";
import {
  scopeProjectRef,
  scopedProjectKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { getLatestThreadForProject } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArchiveIcon,
  Clock3Icon,
  GitBranchIcon,
  LayersIcon,
  LayoutGridIcon,
  MonitorIcon,
  PinIcon,
  PlusIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { openCommandPalette } from "../commandPaletteBus";
import { useDeadlinePassed } from "../hooks/useDeadline";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useOrderWhileOpen } from "../hooks/useOrderWhileOpen";
import { useClientSettings } from "../hooks/useSettings";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { cn } from "../lib/utils";
import { useDelegatedUnderParent, useProjects, useQuietThreadShells } from "../state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironmentIdentities,
  useEnvironmentMachines,
  usePrimaryEnvironmentId,
} from "../state/environments";
import { useRecentSettledRows } from "../state/olderSettledShelf";
import {
  EMPTY_PROVIDER_ENTRIES,
  sidebarProviderEntriesAtom,
} from "../state/sidebarProviderEntries";
import { textDirection } from "../textDirection";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeElapsed } from "../timestampFormat";
import {
  EnvironmentAvatarIcon,
  SidebarProjectFavicon,
  useEnvironmentAvatar,
} from "./EnvironmentAvatar";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { resolveThreadStatusPill } from "./Sidebar.logic";
import { CustomProjectGroupIcon } from "./sidebar/CustomProjectGroupIcon";
import { SidebarProviderStack } from "./sidebar/SidebarThreadRow";
import { useThreadIntentPrefetch } from "./sidebar/useThreadIntentPrefetch";
import {
  groupTaskBoards,
  indexTaskSessions,
  TASK_ACTIVITY_WINDOW_MS,
  type TaskBoard,
  type TaskSession,
} from "./taskOverview.logic";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

function DeviceIcon({ id }: { id: EnvironmentId }) {
  const avatar = useEnvironmentAvatar(id);
  const machines = useEnvironmentMachines();
  return avatar ? (
    <EnvironmentAvatarIcon avatar={avatar} className="size-4 shrink-0" />
  ) : (
    <EnvironmentMachineIcon
      kind={machines.get(id) ?? "desktop"}
      aria-hidden
      className="size-4 shrink-0"
    />
  );
}

function FilterChip({
  selected,
  onSelect,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        selected
          ? "border-primary/35 bg-primary/10 font-medium text-foreground"
          : "border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SessionRow({
  item,
  current,
  now,
  onSelect,
}: {
  item: TaskSession;
  current: boolean;
  now: number;
  onSelect: () => void;
}) {
  const { thread } = item;
  const messages = useMessages();
  const providers = useAtomValue(sidebarProviderEntriesAtom);
  const prefetch = useThreadIntentPrefetch(scopeThreadRef(thread.environmentId, thread.id));
  const pill = resolveThreadStatusPill({ thread });
  const age = formatRelativeElapsed(Math.max(0, now - item.activityMs), messages);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            {...prefetch}
            onClick={onSelect}
            aria-current={current || undefined}
            className={cn(
              "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              current && "bg-sidebar-row-active",
            )}
          >
            <SidebarProviderStack
              thread={thread}
              providerEntryByInstanceId={
                providers.get(thread.environmentId) ?? EMPTY_PROVIDER_ENTRIES
              }
            />
            <span className="min-w-0 flex-1">
              <span
                className="block truncate text-xs font-medium text-foreground"
                dir={textDirection(thread.title)}
              >
                {thread.title}
              </span>
              {thread.branch && (
                <span className="mt-0.5 flex items-center gap-1 text-2xs text-muted-foreground">
                  <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                  <span className="truncate">{thread.branch}</span>
                </span>
              )}
            </span>
            {pill && item.kind !== "recent" ? (
              <span
                className={cn(
                  "flex shrink-0 items-center gap-1 text-2xs font-medium",
                  pill.colorClass,
                )}
              >
                <span aria-hidden className={cn("size-1.5 rounded-full", pill.dotClass)} />
                {messages(pill.label)}
              </span>
            ) : (
              <span
                aria-label={age.label}
                className="shrink-0 text-2xs tabular-nums text-muted-foreground"
              >
                {age.value}
              </span>
            )}
          </button>
        }
      />
      <TooltipPopup>{thread.title}</TooltipPopup>
    </Tooltip>
  );
}

interface BoardActions {
  openProject: (board: TaskBoard) => void;
  openSession: (item: TaskSession) => void;
  startDraft: (project: EnvironmentProject) => void;
}
function ProjectBoard({
  board,
  now,
  actions,
  activeId,
  duplicateTitle,
}: {
  board: TaskBoard;
  now: number;
  actions: BoardActions;
  activeId: string | null;
  duplicateTitle: boolean;
}) {
  const gt = useGT();
  const { project } = board;
  const name = project.isScratch ? gt("No project") : project.title;
  const sessions = useOrderWhileOpen(board.sessions, (s) => s.thread.id, true);
  const empty = sessions.length === 0;
  const selected = activeId !== null && sessions.some((s) => s.thread.id === activeId);
  return (
    <article
      aria-label={name}
      className={cn(
        "relative min-w-0 self-start overflow-hidden rounded-xl border bg-card text-card-foreground",
        empty ? "border-border/60 bg-card/60" : "border-border shadow-xs",
        selected && "border-primary/45",
        sessions.some((s) => s.kind === "attention") && "border-warning/50",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-1 pe-2",
          empty ? "min-h-12 sm:min-h-16" : "border-b border-border/60 bg-muted/25",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt("Open {project}", { project: name })}
                onClick={() => actions.openProject({ project, sessions })}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 self-stretch px-3 py-2.5 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/55 bg-background/70">
                  <SidebarProjectFavicon project={project} className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold" dir={textDirection(name)}>
                      {name}
                    </span>
                    {project.pinnedAt && (
                      <PinIcon
                        aria-label={gt("Pinned")}
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                    )}
                    {project.archivedAt && (
                      <ArchiveIcon
                        aria-label={gt("Archived")}
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                    )}
                  </span>
                  {(empty || duplicateTitle) && (
                    <span className="block truncate text-2xs text-muted-foreground">
                      {duplicateTitle ? project.workspaceRoot : gt("No recent sessions")}
                    </span>
                  )}
                </span>
                {!empty && (
                  <span className="rounded-md bg-muted px-1.5 text-2xs font-medium tabular-nums text-muted-foreground">
                    {sessions.length}
                  </span>
                )}
              </button>
            }
          />
          <TooltipPopup>{project.workspaceRoot}</TooltipPopup>
        </Tooltip>
        {!project.archivedAt && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt("New thread in {project}", { project: name })}
                  onClick={() => actions.startDraft(project)}
                >
                  <PlusIcon />
                </Button>
              }
            />
            <TooltipPopup>{gt("New thread in {project}", { project: name })}</TooltipPopup>
          </Tooltip>
        )}
      </div>
      {!empty && (
        <div className="max-h-56 overflow-y-auto p-1">
          {sessions.map((item) => (
            <SessionRow
              key={item.thread.id}
              item={item}
              current={activeId === item.thread.id}
              now={now}
              onSelect={() => actions.openSession(item)}
            />
          ))}
        </div>
      )}
    </article>
  );
}

function BoardGrid({
  boards,
  now,
  actions,
  activeId,
  titleCounts,
}: {
  boards: readonly TaskBoard[];
  now: number;
  actions: BoardActions;
  activeId: string | null;
  titleCounts: ReadonlyMap<string, number>;
}) {
  const ordered = useOrderWhileOpen(boards, (board) => board.project.id, true);
  return (
    <div className="grid grid-cols-1 items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {ordered.map((board) => (
        <ProjectBoard
          key={board.project.id}
          board={board}
          now={now}
          actions={actions}
          activeId={activeId}
          duplicateTitle={(titleCounts.get(board.project.title) ?? 0) > 1}
        />
      ))}
    </div>
  );
}

export function TaskOverview({ onClose }: { onClose: () => void }) {
  const gt = useGT();
  const projects = useProjects();
  const index = indexTaskSessions(useQuietThreadShells(), useDelegatedUnderParent());
  const identities = useEnvironmentIdentities();
  const connected = useConnectedEnvironmentIds();
  const primary = usePrimaryEnvironmentId();
  const { shownTarget } = useShownThreadRouteTarget();
  const navigate = useNavigate();
  const newThread = useNewThreadHandler();
  const threadSort = useClientSettings((s) => s.sidebarThreadSortOrder);
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const [deviceFilter, setDeviceFilter] = useState<EnvironmentId | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const recent = useRecentSettledRows(
    identities.map(({ environmentId }) => ({ environmentId, projectIds: null })),
    now - TASK_ACTIVITY_WINDOW_MS,
  );
  const devices = groupTaskBoards(projects, index, (id) => toServerClock(id, now));
  const labels = new Map(identities.map((i) => [i.environmentId, i.label]));
  const deviceLabel = (id: EnvironmentId) => labels.get(id) ?? id;
  const orderedDevices = useOrderWhileOpen(
    devices.toSorted(
      (a, b) =>
        Number(b.environmentId === primary) - Number(a.environmentId === primary) ||
        Number(connected.includes(b.environmentId)) - Number(connected.includes(a.environmentId)) ||
        deviceLabel(a.environmentId).localeCompare(deviceLabel(b.environmentId)),
    ),
    (d) => d.environmentId,
    true,
  );
  const tags = new Map(
    devices.flatMap((d) => d.tags.flatMap(({ tag }) => (tag ? [[tag.id, tag] as const] : []))),
  );
  const allBoards = devices.flatMap((d) => d.tags.flatMap((s) => s.boards));
  let nextTick = now + 60_000 - (now % 60_000);
  for (const board of allBoards) {
    const envNow = toServerClock(board.project.environmentId, now);
    for (const session of board.sessions) {
      if (session.kind !== "working")
        nextTick = Math.min(
          nextTick,
          now + session.activityMs + TASK_ACTIVITY_WINDOW_MS + 1 - envNow,
        );
    }
  }
  const tick = useDeadlinePassed(nextTick);
  if (tick) setNow(Date.now);
  const activeDevice = devices.some((d) => d.environmentId === deviceFilter) ? deviceFilter : null;
  const deviceGroups = orderedDevices.filter(
    (d) => activeDevice === null || d.environmentId === activeDevice,
  );
  const selectableTags = [...tags.values()]
    .filter((tag) => deviceGroups.some((d) => d.tags.some((t) => t.tag?.id === tag.id)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const activeTag = selectableTags.some((tag) => tag.id === tagFilter) ? tagFilter : null;
  const visibleDevices = deviceGroups
    .map((device) => ({
      ...device,
      tags: device.tags.filter((section) => activeTag === null || section.tag?.id === activeTag),
    }))
    .filter((device) => device.tags.length > 0);
  const visibleBoards = visibleDevices.flatMap((d) => d.tags.flatMap((s) => s.boards));
  const visibleSessions = visibleBoards.reduce((total, board) => total + board.sessions.length, 0);
  const openSession = (item: TaskSession) => {
    onClose();
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(item.thread.environmentId, item.thread.id)),
    });
  };
  const startDraft = (project: EnvironmentProject) => {
    onClose();
    void newThread(scopeProjectRef(project.environmentId, project.id));
  };
  const actions: BoardActions = {
    openSession,
    startDraft,
    openProject: (board) => {
      const { project } = board;
      if (board.sessions[0]) return openSession(board.sessions[0]);
      const sameProject =
        index.get(scopedProjectKey(scopeProjectRef(project.environmentId, project.id))) ?? [];
      const time = new Date(toServerClock(project.environmentId, now)).toISOString();
      const latest = getLatestThreadForProject(
        sameProject
          .map((s) => s.thread)
          .filter((t) => t.settledOverride !== "settled" && !effectiveSnoozed(t, { now: time })),
        project.id,
        threadSort,
      );
      if (latest) {
        onClose();
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(scopeThreadRef(latest.environmentId, latest.id)),
        });
      } else if (project.archivedAt) {
        onClose();
        void navigate({
          to: "/settings/projects",
          search: {
            project: deriveLogicalProjectKeyFromSettings(project, grouping),
            machine: project.environmentId,
          },
        });
      } else startDraft(project);
    },
  };

  return (
    <>
      <header className="shrink-0 border-b border-border/70 bg-background/35 px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="flex items-center gap-3">
          <LayoutGridIcon aria-hidden className="size-5 text-foreground" />
          <h2 className="min-w-0 flex-1 text-lg font-semibold tracking-tight">
            {gt("Task overview")}
          </h2>
          <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
            <Clock3Icon aria-hidden className="size-3.5" />
            {gt("Last 30 minutes")}
          </span>
          <span className="hidden sm:inline-flex">
            <Kbd variant="outline">Esc</Kbd>
          </span>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt("Close", { $context: "button, closes the dialog" })}
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
        {(devices.length > 1 || tags.size > 0) && (
          <div className="mt-3 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            {devices.length > 1 && (
              <div
                role="group"
                aria-label={gt("Devices")}
                className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]"
              >
                <FilterChip selected={activeDevice === null} onSelect={() => setDeviceFilter(null)}>
                  <MonitorIcon aria-hidden className="size-3.5" />
                  {gt("All devices")}
                </FilterChip>
                {orderedDevices.map((d) => (
                  <FilterChip
                    key={d.environmentId}
                    selected={activeDevice === d.environmentId}
                    onSelect={() => {
                      setDeviceFilter(d.environmentId);
                      setTagFilter(null);
                    }}
                  >
                    <DeviceIcon id={d.environmentId} />
                    {deviceLabel(d.environmentId)}
                  </FilterChip>
                ))}
              </div>
            )}
            {selectableTags.length > 0 && (
              <div
                role="group"
                aria-label={gt("Project groups")}
                className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]"
              >
                {devices.length > 1 && (
                  <span aria-hidden className="me-1 hidden h-4 w-px shrink-0 bg-border sm:inline" />
                )}
                <FilterChip selected={activeTag === null} onSelect={() => setTagFilter(null)}>
                  <TagIcon aria-hidden className="size-3.5" />
                  {gt("All tags")}
                </FilterChip>
                {selectableTags.map((tag) => (
                  <FilterChip
                    key={tag.id}
                    selected={activeTag === tag.id}
                    onSelect={() => setTagFilter(tag.id)}
                  >
                    <CustomProjectGroupIcon group={tag} className="size-3.5" />
                    {tag.name}
                  </FilterChip>
                ))}
              </div>
            )}
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
        {visibleDevices.map((device) => {
          const sections = device.tags;
          const boards = sections.flatMap((s) => s.boards);
          const titleCounts = new Map<string, number>();
          for (const { project } of boards)
            titleCounts.set(project.title, (titleCounts.get(project.title) ?? 0) + 1);
          const envNow = toServerClock(device.environmentId, now);
          const activeId =
            shownTarget?.kind === "server" &&
            shownTarget.threadRef.environmentId === device.environmentId
              ? shownTarget.threadRef.threadId
              : null;
          return (
            <section
              key={device.environmentId}
              aria-label={deviceLabel(device.environmentId)}
              className="space-y-3"
            >
              {devices.length > 1 && (
                <div className="flex min-w-0 items-center gap-2.5 border-b border-border/70 pb-2">
                  <DeviceIcon id={device.environmentId} />
                  <h3 className="truncate text-sm font-semibold">
                    {deviceLabel(device.environmentId)}
                  </h3>
                  {!connected.includes(device.environmentId) && (
                    <span className="text-xs text-muted-foreground">{gt("Offline")}</span>
                  )}
                  <span className="ms-auto shrink-0 text-xs text-muted-foreground">
                    {gt("{count, plural, one {{count} project} other {{count} projects}}", {
                      count: boards.length,
                    })}
                  </span>
                </div>
              )}
              {sections.map(({ tag, boards: groupBoards }) => (
                <section key={tag?.id ?? ""} className="space-y-2">
                  {(device.tags.length > 1 || tag) && (
                    <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      {tag ? (
                        <CustomProjectGroupIcon group={tag} className="size-3.5" />
                      ) : (
                        <LayersIcon aria-hidden className="size-3.5" />
                      )}
                      {tag?.name ?? gt("Ungrouped")}
                    </h4>
                  )}
                  <BoardGrid
                    boards={groupBoards}
                    actions={actions}
                    activeId={activeId}
                    now={envNow}
                    titleCounts={titleCounts}
                  />
                </section>
              ))}
            </section>
          );
        })}
        {allBoards.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <LayoutGridIcon aria-hidden className="size-8 text-icon-muted" />
            <p className="text-sm text-muted-foreground">{gt("No projects yet")}</p>
            <Button size="sm" onClick={() => openCommandPalette({ open: "add-project" })}>
              {gt("Add project")}
            </Button>
          </div>
        )}
      </div>
      <footer className="flex shrink-0 items-center gap-2 border-t border-border/65 px-4 py-2 text-2xs text-muted-foreground sm:px-6">
        <span>
          {gt("{count, plural, one {{count} project} other {{count} projects}}", {
            count: visibleBoards.length,
          })}
        </span>
        <span aria-hidden>·</span>
        <span>
          {gt("{count, plural, one {{count} active session} other {{count} active sessions}}", {
            count: visibleSessions,
          })}
        </span>
        {recent.loading && (
          <span role="status" className="ms-auto">
            {gt("Loading")}
          </span>
        )}
        {recent.failed && (
          <Button size="xs" variant="ghost-muted" onClick={recent.retry}>
            {gt("Could not load older threads. Retry")}
          </Button>
        )}
      </footer>
    </>
  );
}

import { useAtomValue } from "@effect/atom-react";
import { toServerClock } from "@renaissancemind/client-runtime/clock";
import {
  scopeProjectRef,
  scopedProjectKey,
  scopeThreadRef,
} from "@renaissancemind/client-runtime/environment";
import type { EnvironmentProject } from "@renaissancemind/client-runtime/state/models";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@renaissancemind/client-runtime/state/project-grouping";
import { effectiveSnoozed } from "@renaissancemind/client-runtime/state/thread-settled";
import { getLatestThreadForProject } from "@renaissancemind/client-runtime/state/thread-sort";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArchiveIcon,
  Clock3Icon,
  GitBranchIcon,
  LayoutGridIcon,
  MonitorIcon,
  PinIcon,
  PlusIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";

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
import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "./EnvironmentAvatar";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectFavicon } from "./ProjectFavicon";
import { resolveThreadStatusPill } from "./Sidebar.logic";
import { CustomProjectGroupIcon } from "./sidebar/CustomProjectGroupIcon";
import { SidebarProviderStack } from "./sidebar/SidebarThreadRow";
import { useThreadIntentPrefetch } from "./sidebar/useThreadIntentPrefetch";
import {
  buildTaskBoards,
  indexTaskSessions,
  selectTaskOverview,
  taskDeviceHues,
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
    <EnvironmentAvatarIcon avatar={avatar} className="size-3.5 shrink-0" />
  ) : (
    <EnvironmentMachineIcon
      kind={machines.get(id) ?? "desktop"}
      aria-hidden
      className="size-3.5 shrink-0"
    />
  );
}

type DeviceTintStyle = CSSProperties & { "--task-device-hue": number };

function deviceTint(hue: number | undefined): DeviceTintStyle | undefined {
  return hue === undefined ? undefined : { "--task-device-hue": hue };
}

const deviceSurface =
  "task-overview-device border-(--task-device-border) bg-(--task-device-surface)";

function FilterChip({
  selected,
  onSelect,
  children,
  hue,
  description,
}: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
  hue?: number | undefined;
  description?: string | undefined;
}) {
  const chip = (
    <button
      type="button"
      aria-pressed={selected}
      aria-description={description}
      onClick={onSelect}
      style={deviceTint(hue)}
      className={cn(
        "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:h-6",
        hue !== undefined
          ? [
              deviceSurface,
              "text-foreground hover:brightness-95 dark:hover:brightness-110",
              selected && "font-semibold ring-1 ring-inset ring-(--task-device-accent)",
            ]
          : selected
            ? "border-primary/40 bg-primary/10 font-semibold text-foreground"
            : "border-border/65 text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {hue !== undefined && (
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--task-device-accent)" />
      )}
      {children}
    </button>
  );
  return description ? (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipPopup>{description}</TooltipPopup>
    </Tooltip>
  ) : (
    chip
  );
}

const MAX_VISIBLE_TASK_SESSIONS = 5;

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
              "flex h-9.5 w-full cursor-pointer items-center gap-1.5 rounded-sm px-1.5 text-start sm:h-8.5 outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              current && "bg-foreground/[0.085]",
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
                className="block truncate text-xs leading-4 font-medium text-foreground"
                dir={textDirection(thread.title)}
              >
                {thread.title}
              </span>
              {thread.branch && (
                <span className="flex items-center gap-1 text-2xs leading-3 text-muted-foreground">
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
  environmentLabel,
  hue,
}: {
  board: TaskBoard;
  now: number;
  actions: BoardActions;
  activeId: string | null;
  duplicateTitle: boolean;
  environmentLabel: string;
  hue: number | undefined;
}) {
  const gt = useGT();
  const { project } = board;
  const name = project.isScratch ? gt("No project") : project.title;
  const tag = project.customGroup;
  const sessions = useOrderWhileOpen(board.sessions, (s) => s.thread.id, true);
  const idle = sessions.length === 0;
  const selected = activeId !== null && sessions.some((s) => s.thread.id === activeId);
  return (
    <article
      aria-label={name}
      aria-description={environmentLabel}
      style={{
        ...deviceTint(hue),
        gridRowEnd: idle
          ? undefined
          : `span ${1 + Math.min(sessions.length, MAX_VISIBLE_TASK_SESSIONS)}`,
      }}
      className={cn(
        "group/board relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card text-card-foreground",
        hue !== undefined ? deviceSurface : "border-border/75",
        idle ? "shadow-none" : "shadow-xs @min-[20.5rem]:col-span-2",
        selected && "ring-1 ring-inset ring-primary/50",
        sessions.some((s) => s.kind === "attention") && "ring-1 ring-inset ring-warning/55",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center pe-0.5",
          idle ? "min-h-0 flex-1" : "h-9 shrink-0 border-b border-foreground/10 sm:h-8",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt("Open {project}", { project: name })}
                aria-description={environmentLabel + " · " + project.workspaceRoot}
                onClick={() => actions.openProject({ project, sessions })}
                className={cn(
                  "flex min-w-0 flex-1 cursor-pointer items-center self-stretch py-0.5 ps-2 pe-1 text-start outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  idle ? "gap-1.5" : "gap-2",
                )}
              >
                <ProjectFavicon project={project} className={idle ? "size-3.5" : "size-4"} />
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block truncate text-xs leading-4",
                      idle ? "font-medium" : "font-semibold",
                    )}
                    dir={textDirection(name)}
                  >
                    {name}
                    {idle && duplicateTitle && (
                      <span className="ms-1 text-3xs font-normal text-muted-foreground">
                        {project.workspaceRoot}
                      </span>
                    )}
                  </span>
                  {!idle && duplicateTitle && (
                    <span className="block truncate text-2xs leading-3 text-muted-foreground">
                      {project.workspaceRoot}
                    </span>
                  )}
                </span>
                {project.pinnedAt && (
                  <PinIcon
                    aria-label={gt("Pinned")}
                    className="size-2.5 shrink-0 text-muted-foreground"
                  />
                )}
                {project.archivedAt && (
                  <ArchiveIcon
                    aria-label={gt("Archived")}
                    className="size-2.5 shrink-0 text-muted-foreground"
                  />
                )}
                {tag && (
                  <span
                    className={cn(
                      "inline-flex min-w-0 shrink-0 items-center gap-0.5 rounded bg-foreground/[0.055] px-1 leading-4 text-foreground/75",
                      idle ? "max-w-[34%] text-3xs" : "max-w-[35%] text-2xs",
                    )}
                  >
                    <CustomProjectGroupIcon group={tag} className="size-2.5" />
                    <span className="truncate">{tag.name}</span>
                  </span>
                )}
                {!idle && (
                  <span className="ms-auto shrink-0 rounded bg-foreground/[0.06] px-1 text-2xs leading-4 font-medium tabular-nums text-muted-foreground">
                    {sessions.length}
                  </span>
                )}
              </button>
            }
          />
          <TooltipPopup>
            <span className="block">
              {name} · {environmentLabel}
            </span>
            <span className="block break-all">{project.workspaceRoot}</span>
          </TooltipPopup>
        </Tooltip>
        {!project.archivedAt && (
          <span
            className={cn(
              "shrink-0",
              idle
                ? "opacity-0 group-hover/board:opacity-100 group-focus-within/board:opacity-100 pointer-coarse:opacity-100"
                : "opacity-75 hover:opacity-100 focus-within:opacity-100",
            )}
          >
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
          </span>
        )}
      </div>
      {!idle && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-0.5">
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
  const boards = buildTaskBoards(projects, index, (id) => toServerClock(id, now));
  const labels = new Map(identities.map((i) => [i.environmentId, i.label]));
  const deviceLabel = (id: EnvironmentId) => labels.get(id) ?? id;
  const compareDevices = (a: EnvironmentId, b: EnvironmentId) =>
    Number(b === primary) - Number(a === primary) ||
    Number(connected.includes(b)) - Number(connected.includes(a)) ||
    deviceLabel(a).localeCompare(deviceLabel(b)) ||
    a.localeCompare(b);
  let nextTick = now + 60_000 - (now % 60_000);
  for (const board of boards) {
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
  const {
    activeDevice,
    activeTag,
    deviceIds,
    selectableTags,
    activeBoards,
    idleBoards,
    duplicateTitles,
    sessionCount,
  } = selectTaskOverview(boards, deviceFilter, tagFilter, compareDevices);
  const hues = taskDeviceHues([...labels.keys(), ...deviceIds]);
  const multiDevice = deviceIds.length > 1;
  const projectCount = activeBoards.length + idleBoards.length;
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

  const renderBoard = (board: TaskBoard) => {
    const { project } = board;
    const current =
      shownTarget?.kind === "server" &&
      shownTarget.threadRef.environmentId === project.environmentId
        ? shownTarget.threadRef.threadId
        : null;
    return (
      <ProjectBoard
        key={scopedProjectKey(scopeProjectRef(project.environmentId, project.id))}
        board={board}
        now={toServerClock(project.environmentId, now)}
        actions={actions}
        activeId={current}
        duplicateTitle={duplicateTitles.has(project)}
        environmentLabel={deviceLabel(project.environmentId)}
        hue={multiDevice ? hues.get(project.environmentId) : undefined}
      />
    );
  };

  return (
    <>
      <header className="shrink-0 border-b border-border/70 bg-background/35 px-3.5 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center gap-2.5">
          <LayoutGridIcon aria-hidden className="size-5 text-foreground" />
          <h2 className="min-w-0 flex-1 text-base font-semibold tracking-tight">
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
        {(multiDevice || selectableTags.length > 0) && (
          <div className="mt-2 flex min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:gap-y-1.5">
            {multiDevice && (
              <div
                role="group"
                aria-label={gt("Devices")}
                className="flex shrink-0 items-center gap-1 sm:max-w-full sm:overflow-x-auto [scrollbar-width:none]"
              >
                <FilterChip selected={activeDevice === null} onSelect={() => setDeviceFilter(null)}>
                  <MonitorIcon aria-hidden className="size-3.5" />
                  {gt("All devices")}
                </FilterChip>
                {deviceIds.map((id) => (
                  <FilterChip
                    key={id}
                    hue={hues.get(id)}
                    description={
                      connected.includes(id)
                        ? deviceLabel(id)
                        : deviceLabel(id) + " · " + gt("Offline")
                    }
                    selected={activeDevice === id}
                    onSelect={() => {
                      setDeviceFilter(id);
                      setTagFilter(null);
                    }}
                  >
                    <DeviceIcon id={id} />
                    {deviceLabel(id)}
                  </FilterChip>
                ))}
              </div>
            )}
            {selectableTags.length > 0 && (
              <div
                role="group"
                aria-label={gt("Project groups")}
                className="flex shrink-0 items-center gap-1 sm:max-w-full sm:overflow-x-auto [scrollbar-width:none]"
              >
                {multiDevice && <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />}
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
      <div
        key={JSON.stringify([activeDevice, activeTag])}
        className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 sm:px-4"
      >
        {projectCount > 0 && (
          <div className="grid auto-rows-9 grid-cols-1 gap-x-1.5 gap-y-1 sm:auto-rows-8 @min-[20.5rem]:grid-cols-2 @min-[44rem]:grid-cols-4 @min-[66rem]:grid-cols-6">
            {activeBoards.map(renderBoard)}
            {idleBoards.map(renderBoard)}
          </div>
        )}
        {boards.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <LayoutGridIcon aria-hidden className="size-8 text-icon-muted" />
            <p className="text-sm text-muted-foreground">{gt("No projects yet")}</p>
            <Button size="sm" onClick={() => openCommandPalette({ open: "add-project" })}>
              {gt("Add project")}
            </Button>
          </div>
        )}
      </div>
      <footer className="flex shrink-0 items-center gap-2 border-t border-border/65 px-3.5 py-1.5 text-2xs text-muted-foreground sm:px-4">
        <span>
          {gt("{count, plural, one {{count} project} other {{count} projects}}", {
            count: projectCount,
          })}
        </span>
        <span aria-hidden>·</span>
        <span>
          {gt("{count, plural, one {{count} active session} other {{count} active sessions}}", {
            count: sessionCount,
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

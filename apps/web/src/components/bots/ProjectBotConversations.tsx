import { useAtomValue } from "@effect/atom-react";
import { Link, useMatch, useNavigate, useRouter } from "@tanstack/react-router";
import type { CollaborationRoom, EnvironmentId, ProjectId } from "@t3tools/contracts";
import {
  collaborationRoomRunning,
  sidebarBotSessionStatus,
  projectBotSessionKey,
  type SidebarBotSession,
  projectBotSessionsFromDirectory,
  type ScopedOpenClawProjectSession,
  type ProjectBotConversationData,
} from "@t3tools/client-runtime/collaboration";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import {
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  MessageCircleQuestionIcon,
  MessagesSquareIcon,
  Undo2Icon,
} from "lucide-react";
import { useRef, useState, type MouseEvent } from "react";

import { serverEnvironment } from "~/state/server";
import { useSidebarMobile } from "../ui/sidebar";
import { ClawAvatar } from "./openclaw/OpenClawDirectory";
import { agentSearch, ClawActivity } from "./openclaw/shared";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  resolveSidebarSessionFrame,
  sidebarStatusHasFlow,
} from "@t3tools/client-runtime/state/sidebar-presentation";
import { resolveSettledThreadTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { textDirection } from "~/textDirection";
import { readLocalApi } from "~/localApi";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { useAtomCommand } from "~/state/use-atom-command";
import { SidebarProjectFavicon } from "../EnvironmentAvatar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  SidebarRelativeTimeLabel,
  sidebarSessionCompactClassName,
  sidebarSessionSurfaceClassName,
  sidebarSessionTitleClassName,
  type SidebarSessionRowVariant,
} from "../sidebar/SidebarSessionRowVisuals";

const directories = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    claw: serverEnvironment.openClawDirectory({ environmentId, input: {} }),
    collaboration: serverEnvironment.collaborationDirectory({ environmentId, input: {} }),
  }));
  return Atom.make((get): ProjectBotConversationData => {
    const sessions: ScopedOpenClawProjectSession[] = [];
    const rooms: Array<CollaborationRoom & { environmentId: EnvironmentId }> = [];
    for (const source of sources) {
      const claw = Option.getOrUndefined(AsyncResult.value(get(source.claw)));
      const collaboration = Option.getOrUndefined(AsyncResult.value(get(source.collaboration)));
      sessions.push(...projectBotSessionsFromDirectory(source.environmentId, claw));
      rooms.push(
        ...(collaboration?.rooms ?? []).map((room) => ({
          ...room,
          environmentId: source.environmentId,
        })),
      );
    }
    return { sessions, rooms };
  });
});

export function useProjectBotConversations(ids: readonly EnvironmentId[]) {
  return useAtomValue(directories(JSON.stringify(ids)));
}

export function CollaborationRoomAvatarStack({
  environmentId,
  room,
}: {
  readonly environmentId: EnvironmentId;
  readonly room: CollaborationRoom;
}) {
  const gt = useGT();
  const running = collaborationRoomRunning(room);
  const stop = (event: MouseEvent) => event.stopPropagation();
  return (
    <Link
      to="/bots"
      search={{ env: environmentId, room: room.id }}
      aria-label={gt("Open {title}", { title: room.title })}
      onClick={stop}
      onPointerDown={stop}
      className="relative ml-1 inline-flex h-5 shrink-0 items-center -space-x-1 rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {room.members.slice(0, 3).map((member) => (
        <ClawAvatar key={member.id} small />
      ))}
      {room.members.length > 3 && (
        <span className="pl-2 text-3xs text-muted-foreground">+{room.members.length - 3}</span>
      )}
      {running && (
        <span className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-info" aria-hidden />
      )}
    </Link>
  );
}

export function CollaborationRoomSubsession({
  environmentId,
  room,
}: {
  readonly environmentId: EnvironmentId;
  readonly room: CollaborationRoom;
}) {
  const gt = useGT();
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const active = selected?.room === room.id && selected.env === environmentId;
  const running = collaborationRoomRunning(room);
  return (
    <Link
      to="/bots"
      search={{ env: environmentId, room: room.id }}
      aria-current={active ? "page" : undefined}
      onClick={isMobile ? () => setOpenMobile(false) : undefined}
      className="flex min-w-0 items-center gap-2 rounded px-1.5 py-1 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-row-hover aria-[current=page]:bg-sidebar-row-active"
    >
      <MessagesSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{room.title}</span>
      {running ? (
        <ClawActivity status="running" />
      ) : (
        <span className="text-3xs text-muted-foreground">
          {gt("{count, plural, one {{count} bot} other {{count} bots}}", {
            count: room.members.length,
          })}
        </span>
      )}
    </Link>
  );
}

export function ProjectBotDirectConversationRow({
  row,
  variant,
  navigationParent,
  project,
  projectDisplayName,
  environmentLabel,
  onSettled,
  searchResult,
}: {
  readonly row: SidebarBotSession;
  readonly variant: SidebarSessionRowVariant;
  readonly navigationParent?: string | undefined;
  readonly project: EnvironmentProject | null;
  readonly projectDisplayName: string | null;
  readonly environmentLabel: string | null;
  readonly onSettled?: (() => void) | undefined;
  readonly searchResult?:
    | {
        readonly id: string;
        readonly highlighted: boolean;
        readonly onHighlight: () => void;
        readonly onSelect: () => void;
      }
    | undefined;
}) {
  const { session } = row;
  const gt = useGT();
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const navigate = useNavigate();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const command = serverEnvironment.openClawProjectSessionSettle;
  const allowed = useAtomValue(command.permissionAtom(session.environmentId));
  const execute = useAtomCommand(command);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const settled = row.settledAt !== null;
  const canTriage = allowed && session.sidebar !== undefined;
  const active =
    selected?.env === session.environmentId &&
    selected.claw === session.bindingId &&
    selected.agent === session.agentId &&
    selected.conversation === session.sessionKey;
  const search = agentSearch(
    {
      env: session.environmentId,
      agent: { bindingId: session.bindingId, agentId: session.agentId },
    },
    session.sessionKey,
  );
  const open = () => {
    if (searchResult) searchResult.onSelect();
    else void navigate({ to: "/bots", search });
    if (isMobile) setOpenMobile(false);
  };
  const triage = async () => {
    if (inFlight.current || !canTriage) return;
    inFlight.current = true;
    setBusy(true);
    const result = await execute({
      environmentId: session.environmentId,
      input: {
        bindingId: session.bindingId,
        agentId: session.agentId,
        sessionKey: session.sessionKey,
        settled: !settled,
      },
    });
    inFlight.current = false;
    setBusy(false);
    const current = router.state.location.search;
    if (
      result._tag === "Success" &&
      !settled &&
      router.state.location.pathname === "/bots" &&
      current.env === search.env &&
      current.claw === search.claw &&
      current.agent === search.agent &&
      current.conversation === search.conversation
    )
      onSettled?.();
  };
  const status = sidebarBotSessionStatus(session);
  const unread = session.activity === "unread";
  const frame = settled ? undefined : resolveSidebarSessionFrame({ status, unread, woke: false });
  const flow = sidebarStatusHasFlow(frame);
  const indication =
    status === "working"
      ? {
          label: gt("Working", { $context: "thread status" }),
          Icon: CircleDashedIcon,
          color: "text-info-foreground",
        }
      : status === "input"
        ? {
            label: gt("Input", { $context: "thread status: needs user input" }),
            Icon: MessageCircleQuestionIcon,
            color: "text-indigo-600 dark:text-indigo-300",
          }
        : status === "failed"
          ? {
              label: gt("Failed", { $context: "thread status" }),
              Icon: CircleAlertIcon,
              color: "text-destructive",
            }
          : unread
            ? {
                label: gt("Done", { $context: "thread status" }),
                Icon: CircleCheckIcon,
                color: "text-success-foreground",
              }
            : null;
  const actionLabel = settled ? gt("Un-settle thread") : gt("Settle thread");
  const showStatus = !settled && variant !== "slim";
  const trailing = (
    <span className="relative ml-auto flex h-6 min-w-8 shrink-0 items-center justify-end">
      <span
        className={cn(
          "inline-flex items-center justify-end gap-1 text-xs text-secondary-label tabular-nums transition-opacity",
          canTriage && "group-any-hover/sidebar-row:opacity-0",
        )}
      >
        {showStatus && indication ? (
          <span className={cn("inline-flex items-center gap-1 font-medium", indication.color)}>
            <indication.Icon aria-hidden className="size-3 shrink-0" />
            {indication.label}
          </span>
        ) : showStatus && session.status === "unavailable" ? (
          gt("Unavailable")
        ) : (
          <SidebarRelativeTimeLabel
            timestamp={settled ? resolveSettledThreadTimestamp(row) : row.updatedAt}
          />
        )}
      </span>
      {canTriage && (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={actionLabel}
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  void triage();
                }}
                onPointerDown={(event) => event.stopPropagation()}
                className="pointer-events-none absolute inset-y-0 right-0 -mr-1 inline-flex cursor-pointer items-center rounded-md bg-transparent px-2 text-xs text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:opacity-100 disabled:opacity-40"
              />
            }
          >
            {settled ? <Undo2Icon className="size-3.5" /> : <CheckIcon className="size-3" />}
          </TooltipTrigger>
          <TooltipPopup side="top">{actionLabel}</TooltipPopup>
        </Tooltip>
      )}
    </span>
  );
  const title = (
    <>
      <ClawAvatar avatar={session.avatar} className="size-4 rounded text-sm" />
      <Tooltip>
        <TooltipTrigger
          render={
            <span dir={textDirection(session.title)} className={sidebarSessionTitleClassName} />
          }
        >
          {session.title}
        </TooltipTrigger>
        <TooltipPopup side="right">{session.title}</TooltipPopup>
      </Tooltip>
    </>
  );
  const folder = variant === "folder" || variant === "folder-multiline";
  const multiline = variant === "folder-multiline";
  const card = variant === "card";
  const projectIcon = project && (
    <SidebarProjectFavicon project={project} className="size-4 shrink-0" />
  );
  return (
    <li
      className={cn(
        "list-none [content-visibility:auto]",
        card
          ? "py-0.5 [contain-intrinsic-size:auto_60px]"
          : "[contain-intrinsic-size:auto_--spacing(9)]",
      )}
    >
      <div
        ref={flow ? observeVisibleAnimation : undefined}
        role={searchResult ? "option" : "button"}
        id={searchResult?.id}
        aria-selected={searchResult?.highlighted}
        tabIndex={0}
        onPointerMove={searchResult?.onHighlight}
        data-sidebar-row={projectBotSessionKey(session)}
        data-sidebar-parent={navigationParent}
        data-session-status={frame}
        data-session-flow={flow ? "" : undefined}
        data-testid={
          folder
            ? "sidebar-row-folder"
            : variant === "compact"
              ? "sidebar-row-compact"
              : card
                ? "sidebar-row-card"
                : "sidebar-row-slim"
        }
        aria-current={active ? "page" : undefined}
        aria-label={[
          session.title,
          session.agentName ?? session.agentId,
          showStatus ? indication?.label : undefined,
        ]
          .filter(Boolean)
          .join(", ")}
        className={cn(
          sidebarSessionSurfaceClassName({ active, selected: searchResult?.highlighted ?? false }),
          !card && sidebarSessionCompactClassName(variant),
        )}
        onClick={open}
        onKeyDown={(event) => {
          if (
            event.target === event.currentTarget &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            open();
          }
        }}
        onContextMenu={(event) => {
          const api = readLocalApi();
          if (!api || !canTriage) return;
          event.preventDefault();
          event.stopPropagation();
          void settlePromise(() =>
            api.contextMenu.show(
              [
                {
                  id: "triage",
                  label: actionLabel,
                  icon: settled ? "undo" : "check",
                  disabled: busy,
                },
              ],
              { x: event.clientX, y: event.clientY },
              contextMenuSourceOf(event),
            ),
          ).then((result) => {
            if (result._tag === "Success" && result.value === "triage") void triage();
          });
        }}
      >
        {card ? (
          <div className="relative z-10 px-(--sidebar-row-content-inset) py-(--sidebar-content-inset)">
            <div className="flex h-5 min-w-0 items-center gap-1.5">
              {projectIcon}
              <span className="min-w-0 flex-1 truncate font-normal text-xs text-secondary-label">
                {projectDisplayName}
              </span>
              {trailing}
            </div>
            <div className="mt-1 flex min-w-0 items-center gap-1.5">{title}</div>
            {environmentLabel && (
              <div className="mt-0.5 truncate text-xs text-secondary-label">{environmentLabel}</div>
            )}
          </div>
        ) : (
          <>
            <div className={multiline ? "flex h-6 min-w-0 items-center gap-2.5" : "contents"}>
              {!folder && variant !== "compact" && projectIcon ? (
                <span
                  className={cn(
                    "flex shrink-0 items-center transition-opacity",
                    (!active || settled) &&
                      "opacity-40 grayscale group-focus-within/sidebar-row:opacity-100 group-focus-within/sidebar-row:grayscale-0 group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
                  )}
                >
                  {projectIcon}
                </span>
              ) : null}
              {title}
              {trailing}
            </div>
            {multiline && environmentLabel && (
              <div className="mt-0.5 truncate text-xs text-secondary-label">{environmentLabel}</div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export function ProjectBotRoomRows({
  environmentId,
  projectId,
  data,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly data: ProjectBotConversationData;
}) {
  const rooms = data.rooms.filter(
    (room) =>
      room.environmentId === environmentId &&
      room.projectId === projectId &&
      room.workerThreadId === null &&
      !room.archived,
  );
  return (
    <>
      {rooms.map((room) => (
        <CollaborationRoomSubsession key={room.id} environmentId={environmentId} room={room} />
      ))}
    </>
  );
}

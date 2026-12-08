import { useAtomValue } from "@effect/atom-react";
import { Link, useMatch, useNavigate, useRouter } from "@tanstack/react-router";
import type { CollaborationRoom, EnvironmentId } from "@renaissancemind/contracts";
import {
  collaborationRoomRunning,
  collaborationRoomAvatars,
  type SidebarBotSession,
  projectBotConversationsFromDirectories,
  type ProjectBotConversationData,
} from "@renaissancemind/client-runtime/collaboration";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import {
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  MessageCircleQuestionIcon,
  Undo2Icon,
} from "lucide-react";
import { useRef, useState, type MouseEvent } from "react";

import { serverEnvironment } from "~/state/server";
import { useSidebarMobile } from "../ui/sidebar";
import { BotSessionAvatars } from "./BotSessionAvatars";
import { agentSearch, ClawActivity } from "./openclaw/shared";
import type { EnvironmentProject } from "@renaissancemind/client-runtime/state/models";
import {
  resolveSidebarSessionFrame,
  sidebarStatusHasFlow,
} from "@renaissancemind/client-runtime/state/sidebar-presentation";
import { resolveSettledThreadTimestamp } from "@renaissancemind/client-runtime/state/thread-sort";
import { settlePromise } from "@renaissancemind/client-runtime/state/runtime";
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
  return Atom.make((get): ProjectBotConversationData =>
    projectBotConversationsFromDirectories(
      sources.map((source) => ({
        environmentId: source.environmentId,
        claw: Option.getOrUndefined(AsyncResult.value(get(source.claw))),
        collaboration: Option.getOrUndefined(AsyncResult.value(get(source.collaboration))),
      })),
    ),
  );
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
      <BotSessionAvatars avatars={collaborationRoomAvatars(room)} size="regular" />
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
  const roomCommand = serverEnvironment.collaborationCommand;
  const allowed = useAtomValue(roomCommand.permissionAtom(environmentId));
  const runRoomCommand = useAtomCommand(roomCommand);
  const [busy, setBusy] = useState(false);
  const active = selected?.room === room.id && selected.env === environmentId;
  const running = collaborationRoomRunning(room);
  return (
    <Link
      to="/bots"
      search={{ env: environmentId, room: room.id }}
      aria-current={active ? "page" : undefined}
      onClick={isMobile ? () => setOpenMobile(false) : undefined}
      onContextMenu={(event) => {
        const api = readLocalApi();
        if (!api || !allowed) return;
        event.preventDefault();
        event.stopPropagation();
        void settlePromise(() =>
          api.contextMenu.show<"promote" | "regenerateTitle">(
            [
              {
                id: "promote",
                label: gt("Move to top level"),
                icon: "folder-tree",
                disabled: busy,
              },
              {
                id: "regenerateTitle",
                label: gt("Regenerate title"),
                icon: "refresh-cw",
                disabled: busy,
              },
            ],
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          ),
        ).then(async (result) => {
          if (result._tag !== "Success" || !result.value) return;
          setBusy(true);
          await runRoomCommand({
            environmentId,
            input:
              result.value === "promote"
                ? { kind: "promote", roomId: room.id }
                : { kind: "regenerateTitle", roomId: room.id },
          }).finally(() => setBusy(false));
        });
      }}
      className={cn(
        sidebarSessionSurfaceClassName({ active }),
        sidebarSessionCompactClassName("compact"),
      )}
    >
      <BotSessionAvatars avatars={collaborationRoomAvatars(room)} />
      <span className={sidebarSessionTitleClassName}>{room.title}</span>
      {running ? (
        <ClawActivity status="running" />
      ) : room.members.length > 1 ? (
        <span className="text-xs text-secondary-label">
          {gt("{count, plural, one {{count} bot} other {{count} bots}}", {
            count: room.members.length,
          })}
        </span>
      ) : null}
    </Link>
  );
}

export function projectBotRowSearch(row: SidebarBotSession) {
  return row.kind === "room"
    ? { env: row.environmentId, room: row.room.id }
    : agentSearch(
        {
          env: row.environmentId,
          agent: { bindingId: row.session.bindingId, agentId: row.session.agentId },
        },
        row.session.sessionKey,
      );
}

export function projectBotRowMatches(
  row: SidebarBotSession,
  search:
    | {
        readonly env?: unknown;
        readonly room?: unknown;
        readonly claw?: unknown;
        readonly agent?: unknown;
        readonly conversation?: unknown;
      }
    | undefined,
): boolean {
  return (
    search?.env === row.environmentId &&
    (row.kind === "room"
      ? search.room === row.room.id
      : search.claw === row.session.bindingId &&
        search.agent === row.session.agentId &&
        search.conversation === row.session.sessionKey)
  );
}

export function ProjectBotConversationRow({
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
  const gt = useGT();
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const navigate = useNavigate();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const directCommand = serverEnvironment.openClawProjectSessionSettle;
  const operateDirect = serverEnvironment.openClawOperate;
  const roomCommand = serverEnvironment.collaborationCommand;
  const allowed = useAtomValue(
    row.kind === "room"
      ? roomCommand.permissionAtom(row.environmentId)
      : directCommand.permissionAtom(row.environmentId),
  );
  const settleDirect = useAtomCommand(directCommand);
  const runOperateDirect = useAtomCommand(operateDirect);
  const settleRoom = useAtomCommand(roomCommand);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const settled = row.settledAt !== null;
  const canTriage = allowed && row.settlementSupported;
  const active = projectBotRowMatches(row, selected);
  const search = projectBotRowSearch(row);
  const open = () => {
    if (searchResult) searchResult.onSelect();
    else void navigate({ to: "/bots", search });
    if (isMobile) setOpenMobile(false);
  };
  const triage = async () => {
    if (inFlight.current || !canTriage) return;
    inFlight.current = true;
    setBusy(true);
    const result =
      row.kind === "room"
        ? await settleRoom({
            environmentId: row.environmentId,
            input: { kind: "settle", roomId: row.room.id, settled: !settled },
          })
        : await settleDirect({
            environmentId: row.environmentId,
            input: {
              bindingId: row.session.bindingId,
              agentId: row.session.agentId,
              sessionKey: row.session.sessionKey,
              settled: !settled,
            },
          });
    inFlight.current = false;
    setBusy(false);
    if (
      result._tag === "Success" &&
      !settled &&
      router.state.location.pathname === "/bots" &&
      projectBotRowMatches(row, router.state.location.search)
    )
      onSettled?.();
  };
  const { status, unread } = row;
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
        ) : showStatus && row.unavailable ? (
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
      <BotSessionAvatars avatars={row.avatars} />
      <Tooltip>
        <TooltipTrigger
          render={<span dir={textDirection(row.title)} className={sidebarSessionTitleClassName} />}
        >
          {row.title}
        </TooltipTrigger>
        <TooltipPopup side="right">{row.title}</TooltipPopup>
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
        data-sidebar-row={row.key}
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
        aria-label={[row.title, row.agentLabel, showStatus ? indication?.label : undefined]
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
          if (!api || !allowed) return;
          event.preventDefault();
          event.stopPropagation();
          void settlePromise(() =>
            api.contextMenu.show<"triage" | "regenerateTitle">(
              [
                ...(canTriage
                  ? [
                      {
                        id: "triage" as const,
                        label: actionLabel,
                        icon: settled ? "undo" : "check",
                        disabled: busy,
                      },
                    ]
                  : []),
                {
                  id: "regenerateTitle" as const,
                  label: gt("Regenerate title"),
                  icon: "refresh-cw",
                  disabled: busy,
                },
              ],
              { x: event.clientX, y: event.clientY },
              contextMenuSourceOf(event),
            ),
          ).then(async (result) => {
            if (result._tag !== "Success" || !result.value) return;
            if (result.value === "triage") {
              void triage();
              return;
            }
            setBusy(true);
            const command =
              row.kind === "room"
                ? settleRoom({
                    environmentId: row.environmentId,
                    input: { kind: "regenerateTitle", roomId: row.room.id },
                  })
                : runOperateDirect({
                    environmentId: row.environmentId,
                    input: {
                      kind: "regenerateTitle",
                      bindingId: row.session.bindingId,
                      agentId: row.session.agentId,
                      sessionKey: row.session.sessionKey,
                    },
                  });
            await command.finally(() => {
              setBusy(false);
            });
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

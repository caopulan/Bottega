import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  mergeSidebarFolderDot,
  type SidebarBotSession,
} from "@t3tools/client-runtime/collaboration";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ContextMenuSource } from "@t3tools/contracts";
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  PinIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { SidebarProjectFavicon } from "../EnvironmentAvatar";
import { Button, InlineButton } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

const FOLDER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg(", needs you", { $context: "project folder status, read after its name" }),
  failed: msg(", failed", { $context: "project folder status, read after its name" }),
  unread: msg(", done", { $context: "project folder status, read after its name" }),
  working: msg(", working", { $context: "project folder status, read after its name" }),
} as const;

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

export function SidebarProjectFolderActions(props: {
  projectKey: string;
  canShowMore: boolean;
  canCollapse: boolean;
  onShowMore: (projectKey: string) => void;
  onCollapse: (projectKey: string) => void;
  loading: boolean;
  retry: (() => void) | undefined;
}) {
  const gt = useGT();
  return (
    <li className="flex list-none flex-wrap items-center gap-x-3 gap-y-1 py-1 ps-9 text-xs">
      {props.loading ? (
        <span role="status" className="text-sidebar-muted-foreground">
          {gt("Loading")}
        </span>
      ) : props.retry ? (
        <InlineButton tone="muted" onClick={props.retry}>
          {gt("Could not load older threads. Retry")}
        </InlineButton>
      ) : props.canShowMore ? (
        <InlineButton tone="muted" onClick={() => props.onShowMore(props.projectKey)}>
          {gt("Show more")}
        </InlineButton>
      ) : null}
      {props.canCollapse ? (
        <InlineButton tone="muted" onClick={() => props.onCollapse(props.projectKey)}>
          {gt("Show fewer")}
        </InlineButton>
      ) : null}
    </li>
  );
}

/**
 * A project folder in the boring sidebar. It reads like a shelf header: a trailing
 * count and chevron, with the count and a status dot only while it is closed, so a
 * closed folder still says when a hidden thread needs you.
 */
export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  collapsed: boolean;
  hiddenThreads: readonly EnvironmentThreadShell[];
  hiddenBotSessions?: readonly SidebarBotSession[];
  selected: boolean;
  selectionMode: boolean;
  isFirst?: boolean;
  onToggle: (group: SidebarProjectSnapshot) => void;
  onSelect: (group: SidebarProjectSnapshot, range: boolean) => void;
  onNewThread: (group: SidebarProjectSnapshot) => void;
  onNewBotChat: (group: SidebarProjectSnapshot) => void;
  canCreateBotChat: boolean;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { group, collapsed, hiddenThreads, selected, selectionMode, isFirst = false } = props;
  const rowId = sidebarFolderRowId(group.projectKey);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const hiddenCount = hiddenThreads.length + (props.hiddenBotSessions?.length ?? 0);
  const dot = collapsed
    ? mergeSidebarFolderDot(
        resolveSidebarFolderDot(
          hiddenThreads.map((thread) => ({
            ...thread,
            lastVisitedAt: resolveThreadLastVisitedAt(
              thread.lastVisitedAt,
              localLastVisitedAtById[
                scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
              ],
            ),
          })),
        ),
        props.hiddenBotSessions ?? [],
      )
    : null;
  return (
    <li
      data-testid="sidebar-project-folder"
      className={cn(
        "group/project-folder relative list-none",
        isFirst ? "mt-0" : "mt-2 first:mt-0",
      )}
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        aria-expanded={!collapsed}
        aria-selected={selectionMode ? selected : undefined}
        onClick={(event) => {
          if (selectionMode) {
            props.onSelect(group, event.shiftKey);
          } else {
            props.onToggle(group);
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onContextMenu(
            group,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        className={cn(
          "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          selected && "bg-sidebar-row-active",
        )}
      >
        <span className="flex min-w-0 flex-1 items-center">
          <span
            data-project-select
            data-visible={selectionMode ? "true" : "false"}
            aria-hidden="true"
            className={cn(
              "flex shrink-0 items-center overflow-hidden transition-[width,margin,opacity] duration-150 ease-out motion-reduce:transition-none",
              selectionMode ? "mr-2 w-3.5 opacity-100" : "mr-0 w-0 opacity-0",
            )}
          >
            <span
              className={cn(
                "flex size-3.5 shrink-0 items-center justify-center rounded-xs border border-sidebar-muted-foreground/50",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-transparent group-hover/project-folder:border-sidebar-muted-foreground",
              )}
            >
              <CheckIcon className="size-2.5" strokeWidth={3} />
            </span>
          </span>
          <SidebarProjectFavicon
            project={group}
            memberEnvironmentIds={group.memberProjects.map((member) => member.environmentId)}
            className="mr-2.5 size-4 shrink-0"
          />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground">
            {group.displayName}
          </span>
        </span>
        {dot ? (
          <span className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])}>
            <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
          </span>
        ) : null}
        {group.pinned ? (
          <PinIcon
            role="img"
            aria-label={gt("Pinned")}
            className="size-3.5 shrink-0 fill-current text-sidebar-foreground"
          />
        ) : null}
        <span className="w-5 shrink-0 text-end text-xs tabular-nums text-sidebar-muted-foreground group-hover/project-folder:invisible group-has-[[data-sidebar-action-for]:focus]/project-folder:invisible pointer-coarse:invisible">
          {collapsed && hiddenCount > 0 ? hiddenCount : null}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
            collapsed && "-rotate-90",
          )}
        />
      </button>
      {/* Sits over the count, which hides on hover or focus, and left of the chevron. */}
      <span className="absolute inset-y-0 right-6 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100 pointer-coarse:opacity-100">
        <Menu>
          <MenuTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt("New session in {project}", { project: group.displayName })}
                title={gt("New session in {project}", { project: group.displayName })}
              />
            }
          >
            <PlusIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={() => props.onNewThread(group)}>
              <SquarePenIcon />
              {gt("New agent session")}
            </MenuItem>
            {props.canCreateBotChat && (
              <MenuItem onClick={() => props.onNewBotChat(group)}>
                <BotIcon />
                {gt("New bot session")}
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
      </span>
    </li>
  );
});

import { Link } from "@tanstack/react-router";
import { useAtom } from "@effect/atom-react";
import {
  openClawHistoryLimit,
  openClawSessionRows,
  selectOpenClawSessionPage,
} from "@renaissancemind/client-runtime/openClawChat";
import { nextSidebarHistoryLimit } from "@renaissancemind/client-runtime/state/sidebar-presentation";
import { settlePromise } from "@renaissancemind/client-runtime/state/runtime";
import {
  openClawAllows,
  type OpenClawAgentAvatar,
  type OpenClawDirectoryAgent,
  type OpenClawOrganizeConversation,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, PinIcon, PlusIcon } from "lucide-react";
import { useState, type MouseEvent } from "react";

import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn, randomUUID } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import {
  SidebarRelativeTimeLabel,
  sidebarSessionCompactClassName,
  sidebarSessionSurfaceClassName,
  sidebarSessionTitleClassName,
} from "../../sidebar/SidebarSessionRowVisuals";
import { SidebarSessionHistoryActions } from "../../sidebar/SidebarSessionHistoryActions";
import { Button } from "../../ui/button";
import { Spinner } from "../../ui/spinner";
import { BotSessionAvatars } from "../BotSessionAvatars";
import {
  agentSearch,
  ClawNotice,
  type AgentTarget,
  type AgentView,
  useClawMutation,
} from "./shared";

export function NewOpenClawConversationButton({
  target,
  scopes,
  onOpen,
}: {
  target: AgentTarget;
  scopes: readonly string[];
  onOpen: (key: string) => void;
}) {
  const gt = useGT();
  const [requestId, setRequestId] = useState(randomUUID);
  const create = useClawMutation(
    target.env,
    serverEnvironment.openClawOperate,
    { kind: "create" },
    true,
  );
  if (!create.allowed || !openClawAllows(scopes, "chat")) return null;
  const label = gt("New conversation");
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={label}
      title={label}
      disabled={!create.online || create.busy}
      aria-busy={create.busy || undefined}
      onClick={() =>
        void create.submit({ kind: "create", ...target.agent, requestId }, (receipt) => {
          setRequestId(randomUUID());
          onOpen(receipt.sessionKey);
        })
      }
    >
      {create.busy ? <Spinner size="sm" /> : <PlusIcon />}
    </Button>
  );
}

export function OpenClawSessionList({
  target,
  botName,
  botAvatar,
  mainKey,
  mainStatus,
  selected,
  panel,
  onOpen,
}: {
  target: AgentTarget;
  botName: string;
  botAvatar: OpenClawAgentAvatar | undefined;
  mainKey: string;
  mainStatus?: OpenClawDirectoryAgent["mainStatus"];
  selected?: string | undefined;
  panel?: AgentView | undefined;
  onOpen: (session: string) => void;
}) {
  const gt = useGT();
  const [showSettled, setShowSettled] = useState(false);
  const [historyLimit, setHistoryLimit] = useAtom(openClawHistoryLimit(target.env, target.agent));
  const minute = useNowMinute();
  const sessions = useEnvironmentQuery(
    serverEnvironment.openClawSessions({
      environmentId: target.env,
      input: { ...target.agent, conversationMainKey: mainKey },
    }),
  );
  const organize = useClawMutation(target.env, serverEnvironment.openClawOperate, {
    kind: "organize",
  });
  if (!sessions.data) return <ClawNotice message={sessions.error || gt("Loading…")} />;
  const rows = openClawSessionRows(
    mainKey,
    sessions.data.sessions,
    mainStatus,
    sessions.data.sidebar,
  );
  const canOrganize = organize.allowed && sessions.data.sidebar !== undefined;
  const page = selectOpenClawSessionPage({
    rows,
    selected,
    historyLimit,
    nowMs: Date.parse(`${minute}:00Z`),
  });
  const { settled } = page;
  const avatars = [
    { id: target.agent.agentId, agentId: target.agent.agentId, name: botName, avatar: botAvatar },
  ];
  const renderRow = (row: (typeof rows)[number]) => {
    const isMain = row.key === mainKey;
    const title = isMain
      ? gt("Main", { $context: "main OpenClaw conversation" })
      : row.title || gt("Untitled thread");
    const status = row.active ? gt("Running") : row.unread ? gt("New message") : null;
    const showActions = (event: MouseEvent<HTMLElement>) => {
      const api = readLocalApi();
      if (!api || !canOrganize) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      const source = contextMenuSourceOf(event);
      const position =
        event.type === "contextmenu" && source === "mouse"
          ? { x: event.clientX, y: event.clientY }
          : { x: rect.right, y: rect.bottom };
      void settlePromise(() =>
        api.contextMenu.show<typeof OpenClawOrganizeConversation.Type.action | "regenerateTitle">(
          [
            {
              id: row.pinned ? "unpin" : "pin",
              label: row.pinned ? gt("Unpin thread") : gt("Pin thread"),
              icon: row.pinned ? "pin-off" : "pin",
            },
            {
              id: row.settled ? "unsettle" : "settle",
              label: row.settled ? gt("Un-settle thread") : gt("Settle thread"),
              icon: row.settled ? "undo" : "check",
            },
            ...(!isMain
              ? [
                  {
                    id: "regenerateTitle" as const,
                    label: gt("Regenerate title"),
                    icon: "refresh-cw",
                  },
                ]
              : []),
          ],
          position,
          source,
        ),
      ).then((result) => {
        if (result._tag !== "Success" || !result.value) return;
        const action = result.value;
        if (action === "regenerateTitle") {
          void organize.submit({ kind: "regenerateTitle", ...target.agent, sessionKey: row.key });
          return;
        }
        void organize.submit(
          { kind: "organize", ...target.agent, sessionKey: row.key, action },
          action === "settle" ? () => setShowSettled(false) : undefined,
        );
      });
    };
    return (
      <div
        key={row.key}
        className={cn(
          sidebarSessionSurfaceClassName({ active: selected === row.key }),
          "flex items-center",
        )}
        onContextMenu={showActions}
      >
        <Link
          to="/bots"
          search={agentSearch(target, row.key, panel)}
          title={title}
          onKeyDown={canOrganize ? openContextMenuFromKeyboard : undefined}
          aria-current={selected === row.key ? "page" : undefined}
          className={cn(
            sidebarSessionCompactClassName("compact"),
            "min-w-0 flex-1 rounded-md focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
          onClick={(event) => {
            if (!event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey) {
              event.preventDefault();
              onOpen(row.key);
            }
          }}
        >
          <BotSessionAvatars avatars={avatars} />
          <span className={sidebarSessionTitleClassName}>{title}</span>
          {row.pinned && (
            <PinIcon aria-label={gt("Pinned")} className="size-3 shrink-0 text-muted-foreground" />
          )}
          <span
            className={cn(
              "shrink-0 text-xs tabular-nums",
              row.active
                ? "text-info-foreground"
                : row.unread
                  ? "text-success-foreground"
                  : "text-secondary-label",
            )}
          >
            {status ?? (
              <SidebarRelativeTimeLabel
                timestamp={row.updatedAt > 0 ? new Date(row.updatedAt).toJSON() : null}
              />
            )}
          </span>
        </Link>
        {canOrganize && (
          <span className="mr-1 shrink-0 opacity-0 group-any-hover/sidebar-row:opacity-100 group-focus-within/sidebar-row:opacity-100 [@media(any-hover:none)]:opacity-100">
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt("More actions for {label}", { label: title })}
              aria-haspopup="menu"
              disabled={!organize.online || organize.busy}
              onClick={showActions}
            >
              <EllipsisIcon />
            </Button>
          </span>
        )}
      </div>
    );
  };
  return (
    <nav aria-label={gt("Conversations")} className="grid min-w-0">
      {page.threads.map(renderRow)}
      <SidebarSessionHistoryActions
        onShowMore={
          page.hiddenHistoryCount > 0 ? () => setHistoryLimit(nextSidebarHistoryLimit) : undefined
        }
        onCollapse={page.visibleHistoryCount > 0 ? () => setHistoryLimit(0) : undefined}
      />
      {settled.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showSettled}
            onClick={() => setShowSettled(!showSettled)}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-sidebar-row-hover"
          >
            {showSettled ? (
              <ChevronDownIcon className="size-3" />
            ) : (
              <ChevronRightIcon className="size-3" />
            )}
            {gt("Settled", { $context: "sidebar section" })}
          </button>
          {showSettled && settled.map(renderRow)}
        </>
      )}
      <ClawNotice message={sessions.error || organize.error} />
    </nav>
  );
}

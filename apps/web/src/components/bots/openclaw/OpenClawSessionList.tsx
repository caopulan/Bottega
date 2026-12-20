import { Link } from "@tanstack/react-router";
import { useAtom } from "@effect/atom-react";
import {
  openClawHistoryLimit,
  openClawSessionRows,
  selectOpenClawSessionPage,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  nextSidebarHistoryLimit,
  resolveSidebarSessionFrame,
  sidebarStatusHasFlow,
} from "@renaissancemind/client-runtime/state/sidebar-presentation";
import { settlePromise } from "@renaissancemind/client-runtime/state/runtime";
import {
  openClawAllows,
  type OpenClawAgentAvatar,
  type OpenClawDirectoryAgent,
  type OpenClawOrganizeConversation,
} from "@renaissancemind/contracts";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  MessageCircleQuestionIcon,
  PinIcon,
  PlusIcon,
  Undo2Icon,
} from "lucide-react";
import { useState, type MouseEvent } from "react";

import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn, randomUUID } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { readLocalApi } from "~/localApi";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { textDirection } from "~/textDirection";
import {
  SidebarRelativeTimeLabel,
  sidebarSessionCompactClassName,
  sidebarSessionSurfaceClassName,
  sidebarSessionTitleClassName,
} from "../../sidebar/SidebarSessionRowVisuals";
import { SidebarSessionHistoryActions } from "../../sidebar/SidebarSessionHistoryActions";
import { Button } from "../../ui/button";
import { Spinner } from "../../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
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
      data-bot-new-chat=""
      size="icon-xs"
      variant="ghost-muted"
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
  sidebar = false,
  target,
  botName,
  botAvatar,
  mainKey,
  mainStatus,
  pendingSessionKeys,
  selected,
  panel,
  onOpen,
}: {
  sidebar?: boolean | undefined;
  target: AgentTarget;
  botName: string;
  botAvatar: OpenClawAgentAvatar | undefined;
  mainKey: string;
  mainStatus?: OpenClawDirectoryAgent["mainStatus"];
  pendingSessionKeys?: OpenClawDirectoryAgent["pendingSessionKeys"];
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
  if (!sessions.data) {
    const message = sessions.error || gt("Loading…");
    return sidebar ? (
      <p
        role="status"
        className="flex h-7 items-center ps-9 pe-2.5 text-xs text-sidebar-muted-foreground"
      >
        {message}
      </p>
    ) : (
      <ClawNotice message={message} />
    );
  }
  const rows = openClawSessionRows(
    mainKey,
    sessions.data.sessions,
    mainStatus,
    sessions.data.sidebar,
    { includeMain: !sidebar, pendingSessionKeys },
  );
  const canOrganize = organize.allowed && sessions.data.sidebar !== undefined;
  const page = selectOpenClawSessionPage({
    rows,
    selected,
    historyLimit,
    nowMs: Date.parse(`${minute}:00Z`),
  });
  const { settled } = page;
  if (sidebar && rows.length === 0 && !sessions.error && !organize.error) {
    return (
      <p className="flex h-7 items-center ps-9 pe-2.5 text-xs text-sidebar-muted-foreground">
        <T>No threads yet</T>
      </p>
    );
  }
  const avatars = [
    { id: target.agent.agentId, agentId: target.agent.agentId, name: botName, avatar: botAvatar },
  ];
  const renderRow = (row: (typeof rows)[number]) => {
    const isMain = row.key === mainKey;
    const title = isMain
      ? gt("Main", { $context: "main OpenClaw conversation" })
      : row.title || gt("Untitled thread");
    const active = selected === row.key;
    const frame =
      row.settled && !row.needsInput
        ? undefined
        : resolveSidebarSessionFrame({
            status: row.needsInput ? "input" : row.active ? "working" : "ready",
            unread: Boolean(row.unread),
            woke: false,
          });
    const flow = sidebarStatusHasFlow(frame);
    const canTriage = canOrganize && (!row.pinned || row.settled);
    const actionLabel = row.settled ? gt("Un-settle thread") : gt("Settle thread");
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
        api.contextMenu.show<
          typeof OpenClawOrganizeConversation.Type.action | "regenerateTitle" | "fork"
        >(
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
            {
              id: "fork",
              label: gt("Fork conversation"),
              icon: "git-branch",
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
        if (action === "fork") {
          void organize.submit(
            {
              kind: "fork",
              ...target.agent,
              sessionKey: row.key,
              requestId: randomUUID(),
              title: gt("{title} (fork)", { title }).slice(0, 200),
            },
            (receipt) => onOpen(receipt.sessionKey),
          );
          return;
        }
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
        ref={flow ? observeVisibleAnimation : undefined}
        data-session-status={frame}
        data-session-flow={flow ? "" : undefined}
        className={cn(sidebarSessionSurfaceClassName({ active }), "flex items-center")}
        onContextMenu={showActions}
      >
        <Link
          to="/bots"
          search={agentSearch(target, row.key, panel)}
          title={title}
          onKeyDown={canOrganize ? openContextMenuFromKeyboard : undefined}
          aria-current={active ? "page" : undefined}
          className={cn(
            sidebarSessionCompactClassName(sidebar ? "folder" : "compact"),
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
          <span dir={textDirection(title)} className={sidebarSessionTitleClassName}>
            {title}
          </span>
          {row.pinned && (
            <PinIcon
              aria-label={gt("Pinned")}
              className="size-3 shrink-0 text-muted-foreground/65"
            />
          )}
          <span
            className={cn(
              "ml-auto inline-flex h-6 min-w-8 shrink-0 items-center justify-end text-xs text-secondary-label tabular-nums transition-opacity",
              canTriage &&
                "pointer-fine:group-any-hover/sidebar-row:opacity-0 group-has-[[data-session-triage]:focus-visible]/sidebar-row:opacity-0",
            )}
          >
            {row.needsInput ? (
              <span className="inline-flex items-center gap-1 font-medium text-warning-foreground">
                <MessageCircleQuestionIcon aria-hidden className="size-3 shrink-0" />
                {gt("Input", { $context: "thread status: needs user input" })}
              </span>
            ) : !row.settled && row.active ? (
              <span className="inline-flex items-center gap-1 font-medium text-info-foreground">
                <CircleDashedIcon aria-hidden className="size-3 shrink-0" />
                {gt("Working", { $context: "thread status" })}
              </span>
            ) : !row.settled && row.unread ? (
              <span className="inline-flex items-center gap-1 font-medium text-success-foreground">
                <CircleCheckIcon aria-hidden className="size-3 shrink-0" />
                {gt("Done", { $context: "thread status" })}
              </span>
            ) : (
              <SidebarRelativeTimeLabel
                timestamp={row.updatedAt > 0 ? new Date(row.updatedAt).toJSON() : null}
              />
            )}
          </span>
        </Link>
        {canTriage && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  data-session-triage=""
                  aria-label={actionLabel}
                  disabled={!organize.online || organize.busy}
                  onClick={(event) => {
                    event.stopPropagation();
                    void organize.submit(
                      {
                        kind: "organize",
                        ...target.agent,
                        sessionKey: row.key,
                        action: row.settled ? "unsettle" : "settle",
                      },
                      !row.settled ? () => setShowSettled(false) : undefined,
                    );
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="pointer-events-none absolute inset-y-0 end-1.5 z-10 inline-flex cursor-pointer items-center rounded-md bg-transparent px-2 text-xs text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:opacity-100 disabled:opacity-40"
                />
              }
            >
              {row.settled ? <Undo2Icon className="size-3.5" /> : <CheckIcon className="size-3" />}
            </TooltipTrigger>
            <TooltipPopup side="top">{actionLabel}</TooltipPopup>
          </Tooltip>
        )}
      </div>
    );
  };
  return (
    <nav aria-label={gt("Conversations")} className="flex min-w-0 flex-col gap-px">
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
            className={cn(
              "flex h-8 cursor-pointer items-center gap-1.5 rounded-md pe-2.5 text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover",
              sidebar ? "ps-9" : "px-2.5",
            )}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3 shrink-0 transition-transform", !showSettled && "-rotate-90")}
            />
            <span>{gt("Settled", { $context: "sidebar section" })}</span>
            <span className="ml-auto tabular-nums">{settled.length}</span>
          </button>
          {showSettled && settled.map(renderRow)}
        </>
      )}
      {sidebar ? (
        sessions.error || organize.error ? (
          <p role="status" className="ps-9 pe-2.5 py-1 text-xs text-sidebar-muted-foreground">
            {sessions.error || organize.error}
          </p>
        ) : null
      ) : (
        <ClawNotice message={sessions.error || organize.error} />
      )}
    </nav>
  );
}

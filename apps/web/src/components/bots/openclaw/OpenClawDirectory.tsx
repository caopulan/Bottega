import {
  openClawAgentExpanded,
  openClawDirectoryRows,
} from "@renaissancemind/client-runtime/openClawChat";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link, useMatch, useNavigate } from "@tanstack/react-router";
import { sidebarStatusHasFlow } from "@renaissancemind/client-runtime/state/sidebar-presentation";
import {
  openClawAllows,
  isOpenClawProjectSessionKey,
  type EnvironmentId,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  MessageCircleQuestionIcon,
  SettingsIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { sidebarSessionSurfaceClassName } from "../../sidebar/SidebarSessionRowVisuals";
import { useSidebarMobile } from "../../ui/sidebar";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { Button } from "../../ui/button";
import { BotHostIcon } from "../BotHostIcon";
import { ClawAvatar } from "./ClawAvatar";
export { ClawAvatar } from "./ClawAvatar";
import { OpenClawConnection } from "./OpenClawConnection";
import { NewOpenClawConversationButton, OpenClawSessionList } from "./OpenClawSessionList";
import { agentSearch, ClawActivity, ClawNotice, useClawDirectory } from "./shared";

type Directory = typeof OpenClawDirectory.Type;

function OpenClawProjectRow({
  env,
  bindingId,
  agent,
  compact,
  hostLabel,
  scopes,
}: {
  env: EnvironmentId;
  bindingId: string;
  agent: ReturnType<typeof openClawDirectoryRows>[number];
  compact: boolean;
  hostLabel?: string | undefined;
  scopes: readonly string[];
}) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const search = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const active = search?.env === env && search.claw === bindingId && search.agent === agent.agentId;
  const frame =
    agent.status === "needs_you"
      ? "approval"
      : agent.status === "failed"
        ? "failed"
        : agent.status === "unread"
          ? "done"
          : agent.status === "running"
            ? "working"
            : undefined;
  const hasFrameFlow = sidebarStatusHasFlow(frame);
  const statusLabel =
    agent.status === "needs_you"
      ? gt("Needs you")
      : agent.status === "failed"
        ? gt("Failed")
        : agent.status === "unread"
          ? gt("New message")
          : null;
  const navigate = useNavigate();
  const target = { env, agent: { bindingId, agentId: agent.agentId } };
  const [expanded, setExpanded] = useAtom(openClawAgentExpanded(env, target.agent));
  const operateAllowed = useAtomValue(
    serverEnvironment.openClawOperate.permissionAtom(env, { kind: "create" }),
  );
  const canCreate = operateAllowed && openClawAllows(scopes, "chat");
  const openSession = (key: string) => {
    void navigate({ to: "/bots", search: agentSearch(target, key) });
    if (isMobile) setOpenMobile(false);
  };
  if (!compact) {
    return (
      <Link
        ref={hasFrameFlow ? observeVisibleAnimation : undefined}
        to="/bots"
        search={agentSearch(target, agent.sessionKey)}
        aria-current={active ? "page" : undefined}
        aria-label={
          statusLabel ? [agent.label, hostLabel, statusLabel].filter(Boolean).join(", ") : undefined
        }
        data-sidebar-row={frame ? `openclaw:${env}:${bindingId}:${agent.agentId}` : undefined}
        data-session-status={frame}
        data-session-flow={hasFrameFlow ? "" : undefined}
        className="relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-md px-2 py-2 hover:bg-accent aria-[current=page]:bg-accent"
      >
        <ClawAvatar avatar={agent.avatar} name={agent.name} identity={agent.agentId} />
        <span className="min-w-0 truncate font-medium">{agent.label}</span>
        {hostLabel && <BotHostIcon env={env} label={hostLabel} />}
        {(agent.status === "running" || agent.status === "needs_you") && (
          <ClawActivity status={agent.status} />
        )}
      </Link>
    );
  }
  const activeConversation = active ? (search?.conversation ?? agent.sessionKey) : undefined;
  const isMainActive = activeConversation === agent.sessionKey;
  const hasSelectedChild =
    active && !isMainActive && !expanded && !isOpenClawProjectSessionKey(activeConversation ?? "");
  const indication =
    agent.status === "running"
      ? {
          label: gt("Working", { $context: "thread status" }),
          Icon: CircleDashedIcon,
          color: "text-info-foreground",
        }
      : agent.status === "needs_you"
        ? {
            label: gt("Input", { $context: "thread status: needs user input" }),
            Icon: MessageCircleQuestionIcon,
            color: "text-warning-foreground",
          }
        : agent.status === "failed"
          ? {
              label: gt("Failed", { $context: "thread status" }),
              Icon: CircleAlertIcon,
              color: "text-destructive",
            }
          : agent.status === "unread"
            ? {
                label: gt("Done", { $context: "thread status" }),
                Icon: CircleCheckIcon,
                color: "text-success-foreground",
              }
            : null;
  return (
    <div className="flex flex-col gap-px">
      <div className="group/bot-folder relative flex min-w-0 items-center">
        <span className="absolute inset-y-0 start-0 z-10 flex w-6 items-center justify-center">
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt("Bot chats") + " · " + agent.label}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3 shrink-0 transition-transform", !expanded && "-rotate-90")}
            />
          </Button>
        </span>
        <Link
          ref={hasFrameFlow ? observeVisibleAnimation : undefined}
          to="/bots"
          search={agentSearch(target, agent.sessionKey)}
          onClick={isMobile ? () => setOpenMobile(false) : undefined}
          aria-current={isMainActive ? "page" : undefined}
          aria-label={
            statusLabel
              ? [agent.label, hostLabel, statusLabel].filter(Boolean).join(", ")
              : undefined
          }
          data-sidebar-row={frame ? `openclaw:${env}:${bindingId}:${agent.agentId}` : undefined}
          data-session-status={frame}
          data-session-flow={hasFrameFlow ? "" : undefined}
          className={cn(
            sidebarSessionSurfaceClassName({
              active: isMainActive,
              selected: hasSelectedChild,
            }),
            "flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-(--control-radius) ps-6 pe-2.5",
            canCreate && "pointer-coarse:pe-8",
          )}
        >
          <ClawAvatar
            small
            avatar={agent.avatar}
            name={agent.name}
            identity={agent.agentId}
            className="size-4 rounded"
          />
          <span className="min-w-0 truncate text-start text-sm font-medium text-sidebar-foreground">
            {agent.label}
          </span>
          {hostLabel && <BotHostIcon env={env} label={hostLabel} />}
          {indication && (
            <span
              className={cn(
                "ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium transition-opacity",
                indication.color,
                canCreate &&
                  "pointer-fine:group-hover/bot-folder:opacity-0 group-has-[[data-bot-new-chat]:focus-visible]/bot-folder:opacity-0",
              )}
            >
              <indication.Icon aria-hidden className="size-3 shrink-0" />
              {indication.label}
            </span>
          )}
        </Link>
        <span className="absolute inset-y-0 end-1 z-10 flex items-center opacity-0 focus-within:opacity-100 group-hover/bot-folder:opacity-100 pointer-coarse:opacity-100">
          <NewOpenClawConversationButton
            target={target}
            scopes={scopes}
            onOpen={(key) => {
              setExpanded(true);
              openSession(key);
            }}
          />
        </span>
      </div>
      {expanded && (
        <OpenClawSessionList
          sidebar
          target={target}
          botName={agent.name}
          botAvatar={agent.avatar}
          mainKey={agent.sessionKey}
          pendingSessionKeys={agent.pendingSessionKeys}
          selected={activeConversation}
          onOpen={openSession}
        />
      )}
    </div>
  );
}

export function OpenClawDirectoryRows({
  env,
  directory,
  query,
  compact = false,
  hostLabel,
}: {
  env: EnvironmentId;
  directory: Directory;
  query?: string;
  compact?: boolean;
  hostLabel?: string | undefined;
}) {
  const bindingId = directory.bindingId;
  if (!bindingId) return null;
  if (compact && !directory.agents.length && !query) {
    return (
      <Link
        to="/bots"
        search={{ env }}
        className={cn(
          sidebarSessionSurfaceClassName({ active: false }),
          "flex h-8 items-center gap-2.5 rounded-(--control-radius) ps-6 pe-2.5",
        )}
      >
        <ClawAvatar small className="size-4 rounded" />
        <span className="min-w-0 truncate text-start text-sm font-medium text-sidebar-foreground">
          OpenClaw
        </span>
        {hostLabel && <BotHostIcon env={env} label={hostLabel} />}
      </Link>
    );
  }
  return openClawDirectoryRows(directory.agents, query).map((agent) => (
    <OpenClawProjectRow
      key={agent.agentId}
      env={env}
      bindingId={bindingId}
      agent={agent}
      compact={compact}
      hostLabel={hostLabel}
      scopes={directory.scopes}
    />
  ));
}

export function OpenClawSidebarRows({
  env,
  hostLabel,
}: {
  env: EnvironmentId;
  hostLabel?: string | undefined;
}) {
  const directory = useClawDirectory(env);
  return directory.data ? (
    <OpenClawDirectoryRows env={env} directory={directory.data} compact hostLabel={hostLabel} />
  ) : null;
}

export function OpenClawSetupButton({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const directory = useClawDirectory(env);
  const allowed = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const [open, setOpen] = useState(false);
  if (!directory.supported || (!allowed && !directory.data?.bindingId)) return null;
  return (
    <>
      <Button variant="outline" disabled={!directory.data} onClick={() => setOpen(true)}>
        <SettingsIcon />
        {directory.data?.bindingId ? gt("OpenClaw connection") : gt("Connect OpenClaw")}
      </Button>
      {open && directory.data && (
        <OpenClawConnection env={env} directory={directory.data} close={() => setOpen(false)} />
      )}
      {directory.error && <ClawNotice message={directory.error} />}
    </>
  );
}

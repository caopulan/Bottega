import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link, useMatch, useNavigate } from "@tanstack/react-router";
import { openClawDirectoryRows } from "@renaissancemind/client-runtime/openClawChat";
import { sidebarStatusHasFlow } from "@renaissancemind/client-runtime/state/sidebar-presentation";
import type { EnvironmentId, OpenClawDirectory } from "@renaissancemind/contracts";
import { agentRowExpanded } from "./sidebarState";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironment, useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useSidebarMobile } from "../../ui/sidebar";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { Button } from "../../ui/button";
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
  const [manualExpanded, setManualExpanded] = useAtom(
    agentRowExpanded(JSON.stringify([env, bindingId, agent.agentId])),
  );
  const expanded = manualExpanded ?? active;
  const target = { env, agent: { bindingId, agentId: agent.agentId } };
  const openSession = (key: string) => {
    void navigate({ to: "/bots", search: agentSearch(target, key) });
    if (isMobile) setOpenMobile(false);
  };
  const row = (
    <Link
      ref={hasFrameFlow ? observeVisibleAnimation : undefined}
      to="/bots"
      search={agentSearch({ env, agent: { bindingId, agentId: agent.agentId } }, agent.sessionKey)}
      onClick={compact && isMobile ? () => setOpenMobile(false) : undefined}
      aria-current={active ? "page" : undefined}
      aria-label={
        statusLabel ? [agent.label, hostLabel, statusLabel].filter(Boolean).join(", ") : undefined
      }
      data-sidebar-row={frame ? `openclaw:${env}:${bindingId}:${agent.agentId}` : undefined}
      data-session-status={frame}
      data-session-flow={hasFrameFlow ? "" : undefined}
      className={`relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-md px-2 hover:bg-accent aria-[current=page]:bg-accent ${compact ? "py-1 text-sm" : "py-2"}`}
    >
      <ClawAvatar
        small={compact}
        avatar={agent.avatar}
        name={agent.name}
        identity={agent.agentId}
      />
      <span className="min-w-0 truncate font-medium">{agent.label}</span>
      {hostLabel && <span className="truncate text-xs text-muted-foreground">{hostLabel}</span>}
      {agent.status === "running" && <ClawActivity status="running" />}
    </Link>
  );
  if (!compact) return row;
  return (
    <div>
      <div className="flex min-w-0 items-center">
        {row}
        <NewOpenClawConversationButton
          target={target}
          scopes={scopes}
          onOpen={(key) => {
            setManualExpanded(true);
            openSession(key);
          }}
        />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt("Bot chats") + " · " + agent.label}
          aria-expanded={expanded}
          onClick={() => setManualExpanded(!expanded)}
        >
          {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Button>
      </div>
      {expanded && (
        <div className="ml-5 border-l border-sidebar-border pl-1.5">
          <OpenClawSessionList
            target={target}
            botName={agent.name}
            botAvatar={agent.avatar}
            mainKey={agent.sessionKey}
            selected={active ? (search?.conversation ?? agent.sessionKey) : undefined}
            onOpen={openSession}
          />
        </div>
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
        className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent"
      >
        <ClawAvatar small />
        OpenClaw
        {hostLabel && <span className="truncate text-xs text-muted-foreground">{hostLabel}</span>}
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

export function OpenClawSidebarRows({ env, showHost }: { env: EnvironmentId; showHost: boolean }) {
  const directory = useClawDirectory(env);
  const host = useEnvironment(env);
  const { environments } = useEnvironments();
  return directory.data ? (
    <OpenClawDirectoryRows
      env={env}
      directory={directory.data}
      compact
      hostLabel={showHost && host ? openClawEnvironmentLabel(host, environments) : undefined}
    />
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

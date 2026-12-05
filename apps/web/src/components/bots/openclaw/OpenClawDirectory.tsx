import { useAtomValue } from "@effect/atom-react";
import { Link, useMatch } from "@tanstack/react-router";
import {
  openClawEntryAgent,
  openClawMainSessionKey,
  openClawProjectName,
} from "@t3tools/client-runtime/openClawChat";
import type { EnvironmentId, OpenClawDirectoryAgent, OpenClawDirectory } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { SettingsIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useSidebarMobile } from "../../ui/sidebar";
import { Button } from "../../ui/button";
import openClawLogo from "../../mcp/logos/openclaw.png";
import { OpenClawConnection } from "./OpenClawConnection";
import { agentSearch, ClawNotice, useClawDirectory } from "./shared";

type Directory = typeof OpenClawDirectory.Type;

export function ClawAvatar({ small }: { small?: boolean }) {
  return (
    <img
      alt=""
      src={openClawLogo}
      draggable={false}
      className={small ? "size-5 shrink-0 rounded" : "size-8 shrink-0 rounded-lg"}
    />
  );
}

function OpenClawProjectRow({
  env,
  bindingId,
  agent,
  compact,
  hostLabel,
}: {
  env: EnvironmentId;
  bindingId: string;
  agent: OpenClawDirectoryAgent;
  compact: boolean;
  hostLabel?: string | undefined;
}) {
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const search = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const active =
    search?.env === env && search.claw === bindingId && (compact || search.agent === agent.id);
  return (
    <Link
      to="/bots"
      search={agentSearch(
        { env, agent: { bindingId, agentId: agent.id } },
        openClawMainSessionKey(agent),
      )}
      onClick={compact && isMobile ? () => setOpenMobile(false) : undefined}
      aria-current={active ? "page" : undefined}
      className={`flex min-w-0 items-center gap-2 rounded-md px-2 hover:bg-accent aria-[current=page]:bg-accent ${compact ? "py-1 text-sm" : "py-2"}`}
    >
      <ClawAvatar small={compact} />
      <span className="min-w-0 truncate font-medium">
        {compact ? "OpenClaw" : openClawProjectName(agent)}
      </span>
      {hostLabel && <span className="truncate text-xs text-muted-foreground">{hostLabel}</span>}
    </Link>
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
  const text = query?.trim().toLowerCase() ?? "";
  const agents = directory.agents.filter((a) =>
    `OpenClaw ${a.name} ${a.id}`.toLowerCase().includes(text),
  );
  const entry =
    openClawEntryAgent(agents) ?? (compact ? { id: "main", name: "OpenClaw" } : undefined);
  return (compact ? (entry ? [entry] : []) : agents).map((agent) => (
    <OpenClawProjectRow
      key={JSON.stringify([bindingId, agent.id])}
      env={env}
      bindingId={bindingId}
      agent={agent}
      compact={compact}
      hostLabel={hostLabel}
    />
  ));
}

export function OpenClawSidebarRows({ env, showHost }: { env: EnvironmentId; showHost: boolean }) {
  const directory = useClawDirectory(env);
  const host = useEnvironment(env);
  return directory.data ? (
    <OpenClawDirectoryRows
      env={env}
      directory={directory.data}
      compact
      hostLabel={showHost ? host?.label : undefined}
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

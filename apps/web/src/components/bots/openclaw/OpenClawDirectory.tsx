import { useAtomValue } from "@effect/atom-react";
import { Link, useMatch } from "@tanstack/react-router";
import { openClawMainSessionKey, openClawProjectName } from "@t3tools/client-runtime/openClawChat";
import type { EnvironmentId, OpenClawDirectoryAgent, OpenClawDirectory } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useSidebarMobile } from "../../ui/sidebar";
import { OpenClawToolLinks } from "./OpenClawToolLinks";
import { Button } from "../../ui/button";
import openClawLogo from "../../mcp/logos/openclaw.png";
import { OpenClawConnection } from "./OpenClawConnection";
import { OpenClawSessionList } from "./OpenClawSessionList";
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
  scopes,
  compact,
  hostLabel,
}: {
  env: EnvironmentId;
  bindingId: string;
  agent: OpenClawDirectoryAgent;
  scopes: readonly string[];
  compact: boolean;
  hostLabel?: string | undefined;
}) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const closeDrawer = compact && isMobile ? () => setOpenMobile(false) : undefined;
  const [fold, setFold] = useState<boolean>();
  const search = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const active = search?.env === env && search.claw === bindingId && search.agent === agent.id;
  const expanded = fold ?? active;
  const mainKey = openClawMainSessionKey(agent);
  const name = openClawProjectName(agent);
  const selected =
    active && (!search.panel || search.panel === "chats")
      ? (search.conversation ?? mainKey)
      : undefined;
  const target = { env, agent: { bindingId, agentId: agent.id } };
  return (
    <div className={compact ? "min-w-0" : "border-b border-border py-1"}>
      <div className="flex min-w-0 items-center gap-1 rounded-md hover:bg-accent">
        <Link
          to="/bots"
          search={agentSearch(target, mainKey)}
          onClick={closeDrawer}
          aria-current={!expanded && selected === mainKey ? "page" : undefined}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 ${compact ? "py-1 text-sm" : "py-2"} aria-[current=page]:bg-accent`}
        >
          <ClawAvatar small={compact} />
          <span className="min-w-0 flex-1 truncate font-medium">
            {name}
            {hostLabel && (
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {hostLabel}
              </span>
            )}
          </span>
          {!compact && name !== "OpenClaw" && (
            <span className="text-xs text-muted-foreground">OpenClaw</span>
          )}
        </Link>
        <Button
          size={compact ? "icon-xs" : "icon-sm"}
          variant="ghost"
          aria-label={gt("Conversations") + " · " + name}
          aria-expanded={expanded}
          onClick={() => setFold(!expanded)}
        >
          {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Button>
      </div>
      {expanded && (
        <div className="ml-4 border-l border-border pl-2">
          <OpenClawToolLinks
            target={target}
            conversation={(active && search.conversation) || mainKey}
            selected={active && search.panel !== "chats" ? search.panel : undefined}
            includeSessions={false}
            onSelect={closeDrawer}
          />
          <div className="my-1 border-t border-border/60" />
          <OpenClawSessionList
            onSelect={closeDrawer}
            target={target}
            mainKey={mainKey}
            scopes={scopes}
            selected={selected}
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
  const text = query?.trim().toLowerCase() ?? "";
  const agents = directory.agents.filter((a) =>
    `OpenClaw ${a.name} ${a.id}`.toLowerCase().includes(text),
  );
  return (compact ? agents.slice(0, 5) : agents).map((agent) => (
    <OpenClawProjectRow
      key={JSON.stringify([bindingId, agent.id])}
      env={env}
      bindingId={bindingId}
      agent={agent}
      scopes={directory.scopes}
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

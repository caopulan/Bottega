import { useAtomValue } from "@effect/atom-react";
import { Link, useMatch } from "@tanstack/react-router";
import type { EnvironmentId, OpenClawDirectory } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { SettingsIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import openClawLogo from "../../mcp/logos/openclaw.png";
import { OpenClawConnection } from "./OpenClawConnection";
import { ClawNotice, useClawDirectory } from "./shared";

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

export function OpenClawDirectoryRows({
  env,
  directory,
  query,
  compact,
  hostLabel,
}: {
  env: EnvironmentId;
  directory: Directory;
  query?: string;
  compact?: boolean;
  hostLabel?: string | undefined;
}) {
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  if (!directory.bindingId) return null;
  const text = query?.trim().toLowerCase() ?? "";
  const agents = directory.agents.filter((a) =>
    `OpenClaw ${a.name} ${a.id}`.toLowerCase().includes(text),
  );
  const bindingId = directory.bindingId;
  return (
    <>
      {(compact ? agents.slice(0, 5) : agents).map((a) => (
        <Link
          key={a.id}
          to="/bots"
          search={{ env, claw: bindingId, agent: a.id }}
          aria-current={
            selected?.claw === bindingId && selected.agent === a.id && selected.env === env
              ? "page"
              : undefined
          }
          className={
            compact
              ? "flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent aria-[current=page]:bg-accent"
              : "flex items-center gap-3 border-b border-border py-3 hover:text-primary"
          }
        >
          <ClawAvatar small={compact === true} />
          <span className="min-w-0 flex-1 truncate">
            {a.name}
            {hostLabel && (
              <span className="block truncate text-xs text-muted-foreground">{hostLabel}</span>
            )}
          </span>
          {!compact && <span className="text-xs text-muted-foreground">OpenClaw</span>}
        </Link>
      ))}
    </>
  );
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

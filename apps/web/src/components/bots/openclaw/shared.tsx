import {
  unifiedConnectionStatus,
  type EnvironmentConnectionPresentation,
} from "@renaissancemind/client-runtime/connection";
import type { OpenClawToolsPanel } from "@renaissancemind/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import {
  squashAtomCommandFailure,
  type AtomCommand,
} from "@renaissancemind/client-runtime/state/runtime";
import {
  offersOpenClawBots,
  type EnvironmentId,
  type OpenClawAgentRef,
} from "@renaissancemind/contracts";
import type { Atom } from "effect/reactivity";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useEnvironment } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatDateTimeTimestamp } from "~/timestampFormat";
import { Button } from "../../ui/button";

export type AgentTarget = { env: EnvironmentId; agent: typeof OpenClawAgentRef.Type };
export type AgentView = "chats" | OpenClawToolsPanel;
export const agentSearch = (
  { env, agent }: AgentTarget,
  conversation?: string,
  panel?: AgentView,
) => ({
  env,
  claw: agent.bindingId,
  agent: agent.agentId,
  ...(conversation ? { conversation } : {}),
  ...(panel ? { panel } : {}),
});

export function useClawDirectory(env: EnvironmentId, active = true) {
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const supported = offersOpenClawBots(config);
  const query = useEnvironmentQuery(
    active && supported
      ? serverEnvironment.openClawDirectory({ environmentId: env, input: {} })
      : null,
  );
  return { ...query, supported };
}

const OFFLINE_CONNECTION: EnvironmentConnectionPresentation = {
  phase: "offline",
  error: null,
  traceId: null,
};

export function useClawMutation<I, A, E>(
  env: EnvironmentId,
  command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: I }, A, E> & {
    readonly permissionAtom: (env: EnvironmentId, input?: unknown) => Atom.Atom<boolean>;
  },
  operation?: { readonly kind: string },
  reportFailure = false,
) {
  const m = useMessages();
  const connection = useEnvironment(env)?.connection ?? OFFLINE_CONNECTION;
  const online = connection.phase === "connected";
  const statusLabel = unifiedConnectionStatus({ connection, resolve: m }).label;
  const allowed = useAtomValue(command.permissionAtom(env, operation));
  const execute = useAtomCommand(command, { reportFailure });
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const submit = async (input: I, onSuccess?: (value: A) => void) => {
    if (!allowed || inFlight.current) return;
    if (!online) {
      setError(statusLabel);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    const result = await execute({ environmentId: env, input });
    inFlight.current = false;
    setBusy(false);
    if (result._tag === "Failure") setError(String(squashAtomCommandFailure(result)));
    else onSuccess?.(result.value);
  };
  return { allowed, online, connection, statusLabel, busy, error, submit };
}

export function ClawActivity({ status }: { status: "running" | "unread" | "needs_you" }) {
  const gt = useGT();
  return (
    <span
      className={`ml-auto shrink-0 text-xs font-medium ${status === "needs_you" ? "text-warning-foreground" : status === "running" ? "text-info-foreground" : "text-success-foreground"}`}
    >
      {status === "needs_you"
        ? gt("Needs you")
        : status === "running"
          ? gt("Running")
          : gt("New message")}
    </span>
  );
}

export function ClawNotice({ message }: { message?: string | null | undefined }) {
  return message ? (
    <p role="status" className="break-words text-sm text-muted-foreground">
      {message}
    </p>
  ) : null;
}

export function ClawTime({ at }: { at: number }) {
  const format = useClientSettings((settings) => settings.timestampFormat);
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  const iso = date.toISOString();
  return <time dateTime={iso}>{formatDateTimeTimestamp(iso, format)}</time>;
}

export function ClawPages({
  offset,
  hasMore,
  setOffset,
  size,
}: {
  offset: number;
  hasMore: boolean;
  size: number;
  setOffset: (n: number) => void;
}) {
  const gt = useGT();
  return offset > 0 || hasMore ? (
    <div className="flex items-center gap-1">
      <Button
        size="xs"
        variant="ghost"
        disabled={!offset}
        onClick={() => setOffset(Math.max(0, offset - size))}
      >
        {gt("Previous")}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        disabled={!hasMore}
        onClick={() => setOffset(offset + size)}
      >
        {gt("Next")}
      </Button>
    </div>
  ) : null;
}

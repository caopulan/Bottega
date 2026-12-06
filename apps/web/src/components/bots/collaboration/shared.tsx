import { useAtomValue } from "@effect/atom-react";
import { collaborationAgentKey } from "@t3tools/client-runtime/collaboration";
import { openClawProjectName } from "@t3tools/client-runtime/openClawChat";
import {
  AuthOrchestrationReadScope,
  offersBots,
  type CollaborationAgentRef,
  type CollaborationDirectory,
  type CollaborationMember,
  type CollaborationMemberMode,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react";

import { useEnvironmentQuery } from "~/state/query";
import { useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";

export interface AvailableCollaborationAgent {
  readonly key: string;
  readonly agent: CollaborationAgentRef;
  readonly name: string;
  readonly label: string;
  readonly hostLabel?: string | undefined;
  readonly ready: boolean;
}

const availableAgentsByHosts = Atom.family((serializedIds: string) => {
  const ids = JSON.parse(serializedIds) as EnvironmentId[];
  const queries = ids.map((environmentId) => ({
    environmentId,
    atom: serverEnvironment.openClawDirectory({ environmentId, input: {} }),
  }));
  return Atom.make((get) =>
    queries.flatMap(({ environmentId, atom }) => {
      const directory = Option.getOrUndefined(AsyncResult.value(get(atom)));
      const bindingId = directory?.bindingId;
      if (!directory || !bindingId) return [];
      const ready = directory.state === "ready";
      const seenNames = new Set<string>();
      const duplicateNames = new Set<string>();
      for (const item of directory.agents) {
        const display = openClawProjectName(item);
        if (seenNames.has(display)) duplicateNames.add(display);
        seenNames.add(display);
      }
      return directory.agents.map((item) => {
        const name = openClawProjectName(item);
        const agent: CollaborationAgentRef = {
          environmentId,
          bindingId,
          agentId: item.id,
        };
        return {
          key: collaborationAgentKey(agent),
          agent,
          name,
          label: duplicateNames.has(name) ? `${name} (${item.id})` : name,
          ready,
        };
      });
    }),
  );
});

export function useCollaborationSupported(env: EnvironmentId | null | undefined): boolean {
  const config = useAtomValue(
    env
      ? serverEnvironment.configValueAtom(env)
      : serverEnvironment.configValueAtom("" as EnvironmentId),
  );
  const canRead = useEnvironmentScope(env ?? null, AuthOrchestrationReadScope);
  return Boolean(env && canRead && offersBots(config) && config?.openClawCollaboration === true);
}

export function useCollaborationDirectory(env: EnvironmentId, active = true) {
  const supported = useCollaborationSupported(env);
  const query = useEnvironmentQuery(
    active && supported
      ? serverEnvironment.collaborationDirectory({ environmentId: env, input: {} })
      : null,
  );
  return { ...query, supported };
}

export function useAvailableCollaborationAgents(
  primaryEnv: EnvironmentId,
): readonly AvailableCollaborationAgent[] {
  const { data } = useCollaborationDirectory(primaryEnv);
  const { environments } = useEnvironments();
  const hosts = [
    primaryEnv,
    ...(data?.linkedEnvironmentIds ?? []).filter(
      (id) => id !== primaryEnv && environments.some((env) => env.environmentId === id),
    ),
  ];
  const agents = useAtomValue(availableAgentsByHosts(JSON.stringify(hosts)));
  return agents.map((agent) =>
    agent.agent.environmentId === primaryEnv
      ? agent
      : {
          ...agent,
          hostLabel: environments.find((env) => env.environmentId === agent.agent.environmentId)
            ?.label,
        },
  );
}

export function useMemberModeLabels(): Record<CollaborationMemberMode, string> {
  const gt = useGT();
  return {
    mention: gt("On @mention"),
    follow: gt("Follow room"),
    silent: gt("Silent observer"),
    paused: gt("Paused"),
  };
}

export function useMemberModeDescriptions(): Record<CollaborationMemberMode, string> {
  const gt = useGT();
  return {
    mention: gt("Replies when @mentioned in chat"),
    follow: gt("Follows messages and worker updates"),
    silent: gt("Replies only when directly @mentioned"),
    paused: gt("Paused until resumed"),
  };
}

export function useMemberStateLabels(): Record<CollaborationMember["state"], string> {
  const gt = useGT();
  return {
    ready: gt("Ready"),
    running: gt("Running"),
    offline: gt("Offline"),
    unavailable: gt("Unavailable"),
  };
}

export function useChannelNotice(
  channel: CollaborationDirectory["channel"] | undefined,
): string | null {
  const gt = useGT();
  if (!channel || channel.state === "ready") return null;
  if (channel.detail) return channel.detail;
  switch (channel.state) {
    case "missing":
      return gt("Connect an OpenClaw Gateway to start bot collaboration.");
    case "offline":
      return gt("OpenClaw Gateway is offline. Existing history remains readable.");
    case "unsupported":
      return gt("This OpenClaw Gateway does not support collaboration rooms.");
  }
}

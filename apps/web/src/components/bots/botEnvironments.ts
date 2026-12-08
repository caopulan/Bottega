import { useAtomValue } from "@effect/atom-react";
import { offersOpenClawBots, type EnvironmentId } from "@renaissancemind/contracts";
import { useParams } from "@tanstack/react-router";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { openClawDirectoryRows } from "@renaissancemind/client-runtime/openClawChat";
import { useServerConfigs } from "../../state/entities";
import { useConnectedEnvironmentIds, usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";

export function useBotEnvironmentIds() {
  const connected = useConnectedEnvironmentIds(),
    configs = useServerConfigs();
  return connected.filter((id) => offersOpenClawBots(configs.get(id)));
}

export function usePreferredBotHost(ids: readonly EnvironmentId[], preferred?: string) {
  const params = useParams({ strict: false });
  const primary = usePrimaryEnvironmentId();
  return (
    [preferred, params.environmentId, primary]
      .map((id) => ids.find((candidate) => candidate === id))
      .find((id) => id !== undefined) ?? ids[0]
  );
}

type BotSearchTarget = {
  key: string;
  label: string;
  env: EnvironmentId;
  search:
    | { env: EnvironmentId; claw: string; agent: string }
    | { env: EnvironmentId; room: string };
};

const paletteCatalog = Atom.family((key: string) => {
  const ids: EnvironmentId[] = JSON.parse(key);
  return Atom.make((get) => {
    const targets: BotSearchTarget[] = [];
    const hosts = ids.map((env) => {
      const data = Option.getOrUndefined(
        AsyncResult.value(
          get(serverEnvironment.openClawDirectory({ environmentId: env, input: {} })),
        ),
      );
      if (data?.bindingId)
        for (const agent of openClawDirectoryRows(data.agents)) {
          targets.push({
            key: JSON.stringify([env, data.bindingId, agent.agentId]),
            label: agent.label,
            env,
            search: { env, claw: data.bindingId, agent: agent.agentId },
          });
        }
      const roomSupported =
        get(serverEnvironment.configValueAtom(env))?.openClawCollaboration === true;
      if (roomSupported) {
        const groups = Option.getOrUndefined(
          AsyncResult.value(
            get(serverEnvironment.collaborationDirectory({ environmentId: env, input: {} })),
          ),
        );
        for (const room of groups?.rooms ?? [])
          if (!room.archived) {
            targets.push({
              key: JSON.stringify([env, room.id]),
              label: room.title,
              env,
              search: { env, room: room.id },
            });
          }
      }
      const canConfigure = get(serverEnvironment.openClawConfigure.permissionAtom(env));
      return {
        env,
        canCreate: canConfigure && data?.canCreateAgent === true,
        canConnect: canConfigure || !!data?.bindingId,
        canRoom: roomSupported && get(serverEnvironment.collaborationCommand.permissionAtom(env)),
      };
    });
    return { targets, hosts };
  });
});

export function useBotPaletteCatalog(ids: readonly EnvironmentId[]) {
  return useAtomValue(paletteCatalog(JSON.stringify(ids)));
}

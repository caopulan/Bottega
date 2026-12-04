import { useAtomValue } from "@effect/atom-react";
import { offersBots, type EnvironmentId } from "@t3tools/contracts";
import { useParams } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useServerConfigs } from "../../state/entities";
import { useConnectedEnvironmentIds, usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";

export function useBotEnvironmentIds() {
  const connected = useConnectedEnvironmentIds(),
    configs = useServerConfigs();
  return connected.filter((id) => offersBots(configs.get(id)));
}

const writableBotHosts = Atom.family((key: string) => {
  const ids: EnvironmentId[] = JSON.parse(key);
  return Atom.make((get) => ids.filter((id) => get(serverEnvironment.botsSave.permissionAtom(id))));
});

export function useWritableBotHosts() {
  const ids = useBotEnvironmentIds();
  return useAtomValue(writableBotHosts(JSON.stringify(ids)));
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

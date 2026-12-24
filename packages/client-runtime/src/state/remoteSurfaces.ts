import { WS_METHODS } from "@renaissancemind/contracts";
import { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createRemoteSurfaceEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const scheduler = createAtomCommandScheduler();
  const concurrency = {
    mode: "serial" as const,
    key: ({ environmentId }: { environmentId: string }) => environmentId,
  };

  return {
    state: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:surfaces:state",
      tag: WS_METHODS.subscribeSurfaceState,
      idleTtlMs: 30_000,
    }),
    peers: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:peers",
      tag: WS_METHODS.surfacePeers,
    }),
    catalog: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:catalog",
      tag: WS_METHODS.surfaceCatalog,
    }),
    open: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:open",
      tag: WS_METHODS.surfaceOpen,
    }),
    selectWindow: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:select-window",
      tag: WS_METHODS.surfaceSelectWindow,
      scheduler,
      concurrency,
    }),
    setInputMode: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:set-input-mode",
      tag: WS_METHODS.surfaceSetInputMode,
      scheduler,
      concurrency,
    }),
    close: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:close",
      tag: WS_METHODS.surfaceClose,
      scheduler,
      concurrency,
    }),
    requestPermission: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:request-permission",
      tag: WS_METHODS.surfaceRequestPermission,
    }),
    configure: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:configure",
      tag: WS_METHODS.surfaceConfigure,
      scheduler,
      concurrency,
    }),
    snapshot: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:snapshot",
      tag: WS_METHODS.surfaceSnapshot,
    }),
    act: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:act",
      tag: WS_METHODS.surfaceAct,
    }),
    negotiateWebRtc: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:negotiate-webrtc",
      tag: WS_METHODS.surfaceNegotiateWebRtc,
    }),
    tailRemote: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:surfaces:tailremote",
      tag: WS_METHODS.surfaceTailRemote,
      scheduler,
      concurrency,
    }),
  };
}

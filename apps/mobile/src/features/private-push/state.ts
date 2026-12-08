import { WS_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { connectionAtomRuntime } from "../../connection/runtime";

export const privatePushStatusQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "mobile:private-push:status",
  tag: WS_METHODS.privatePushGetStatus,
  staleTimeMs: 10_000,
  idleTtlMs: 2 * 60_000,
});

export const privatePushSetMutedBotCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "mobile:private-push:mute-bot",
  tag: WS_METHODS.privatePushSetMutedBot,
});

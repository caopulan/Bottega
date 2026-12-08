import { WS_METHODS } from "@renaissancemind/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@renaissancemind/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

export const privatePushStatusQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:private-push:status",
  tag: WS_METHODS.privatePushGetStatus,
  staleTimeMs: 10_000,
  idleTtlMs: 2 * 60_000,
});

export const privatePushSaveConfigCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:private-push:save-config",
  tag: WS_METHODS.privatePushSaveConfig,
});

export const privatePushRemoveDeviceCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:private-push:remove-device",
  tag: WS_METHODS.privatePushRemoveDevice,
});

export const privatePushSendTestCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:private-push:send-test",
  tag: WS_METHODS.privatePushSendTest,
});

export const privatePushSetMutedBotCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:private-push:mute-bot",
  tag: WS_METHODS.privatePushSetMutedBot,
});

export const privatePushSetDeviceCategoriesCommand = createEnvironmentRpcCommand(
  connectionAtomRuntime,
  {
    label: "environment-data:private-push:device-categories",
    tag: WS_METHODS.privatePushSetDeviceCategories,
  },
);

import { createDeviceManager } from "@renaissancemind/client-runtime/state/device-manager";
import { environmentPresentations } from "./presentation";
import { serverEnvironment } from "./server";
import { environmentSession } from "./session";
import { environmentShell } from "./shell";
import { environmentThreadShells } from "./threads";

export const deviceManager = createDeviceManager({
  presentations: environmentPresentations.presentationsAtom,
  shell: environmentShell.stateValueAtom,
  prepared: environmentSession.preparedConnectionValueAtom,
  session: environmentSession.sessionStateAtom,
  resources: serverEnvironment.liveHostResources,
  telemetry: serverEnvironment.resourceTelemetry,
  threads: environmentThreadShells.quietThreadShellsAtom,
  delegated: environmentThreadShells.delegatedUnderParentAtom,
});

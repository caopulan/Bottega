import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadWorkspaceMoveAvailability } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type {
  EnvironmentId,
  ScopedThreadRef,
  ThreadWorkspaceDestination,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { registerThreadOverlay } from "../components/chat/threadOverlayRetention";
import { dispatchCommandPalette, isCommandPaletteMounted } from "../commandPaletteStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { projectEnvironment } from "./projects";
import { serverEnvironment } from "./server";

export const canMoveThreadWorkspaceAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make(
    (get) =>
      environmentId !== null &&
      get(serverEnvironment.configValueAtom(environmentId))?.environment.capabilities
        .threadWorkspaceMoves === true &&
      get(projectEnvironment.moveThreadWorkspace.permissionAtom(environmentId)),
  ),
);

export const threadWorkspaceDialogAtom = Atom.make<{
  readonly thread: ScopedThreadRef;
  readonly mode: "project" | "scratch";
} | null>(null).pipe(Atom.keepAlive);

registerThreadOverlay((threadKey) => {
  const request = appAtomRegistry.get(threadWorkspaceDialogAtom);
  if (request && scopedThreadKey(request.thread) !== threadKey) {
    appAtomRegistry.set(threadWorkspaceDialogAtom, null);
  }
});

export function openThreadWorkspaceDialog(
  thread: ScopedThreadRef,
  mode: ThreadWorkspaceDestination["type"],
) {
  if (mode === "directory" || mode === "project-directory") {
    if (isCommandPaletteMounted()) {
      dispatchCommandPalette({ _tag: "OpenWorkspaceFolder", target: { thread, mode } });
    }
    return;
  }
  appAtomRegistry.set(threadWorkspaceDialogAtom, { thread, mode });
}

export function readThreadWorkspaceMoveAvailability(thread: EnvironmentThreadShell) {
  return appAtomRegistry.get(canMoveThreadWorkspaceAtom(thread.environmentId))
    ? threadWorkspaceMoveAvailability(thread)
    : "unavailable";
}

import { useAtomValue } from "@effect/atom-react";
import {
  type DeviceHubAccess,
  resolveDeviceHubAccess,
} from "@renaissancemind/client-runtime/state/deviceHubAccess";
import { createRemoteSurfaceEnvironmentAtoms } from "@renaissancemind/client-runtime/state/remote-surfaces";
import {
  DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS,
  type EnvironmentId,
  REMOTE_SURFACE_HTTP_PREFIX,
  type RemoteSurfaceServiceState,
  type ScopedThreadRef,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { useMessages } from "gt-react";
import { create } from "zustand";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useEnvironmentQuery } from "./query";
import { environmentSession } from "./session";

export const remoteSurfaceEnvironment = createRemoteSurfaceEnvironmentAtoms(connectionAtomRuntime);

function emptySurfaceState(environmentId: EnvironmentId | null): RemoteSurfaceServiceState {
  return {
    environmentId: (environmentId ?? "local") as EnvironmentId,
    supported: false,
    hostPlatform: "unknown",
    permissions: {
      screenRecording: "unknown",
      accessibility: "unknown",
      guiSessionAvailable: false,
    },
    policy: DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS,
    sessions: [],
    revision: 0,
  };
}

export function useRemoteSurfaceState(environmentId: EnvironmentId | null): {
  readonly state: RemoteSurfaceServiceState;
  readonly loaded: boolean;
  readonly error: string | null;
  readonly refresh: () => void;
} {
  const resolve = useMessages();
  const query = useEnvironmentQuery(
    environmentId === null ? null : remoteSurfaceEnvironment.state({ environmentId, input: {} }),
    resolve,
  );
  return {
    state: query.data ?? emptySurfaceState(environmentId),
    loaded: query.data !== null,
    error: query.error,
    refresh: query.refresh,
  };
}

const remoteSurfaceStreamAccessAtom = Atom.family((environmentId: EnvironmentId) =>
  connectionAtomRuntime
    .atom((get) => {
      const prepared = Option.getOrNull(
        get(environmentSession.preparedConnectionValueAtom(environmentId)),
      );
      if (prepared === null) return Effect.never;
      return resolveDeviceHubAccess({ prepared, hubBasePath: REMOTE_SURFACE_HTTP_PREFIX });
    })
    .pipe(Atom.setIdleTTL(60_000), Atom.withLabel(`remote-surface-access:${environmentId}`)),
);

const EMPTY_SURFACE_ACCESS_ATOM = Atom.make(AsyncResult.initial<DeviceHubAccess, never>()).pipe(
  Atom.withLabel("remote-surface-access:empty"),
);

export function useRemoteSurfaceStreamAccess(
  environmentId: EnvironmentId | null,
): DeviceHubAccess | null {
  const result = useAtomValue(
    environmentId === null
      ? EMPTY_SURFACE_ACCESS_ATOM
      : remoteSurfaceStreamAccessAtom(environmentId),
  );
  return AsyncResult.isSuccess(result) ? result.value : null;
}

export function renewRemoteSurfaceStreamAccess(
  environmentId: EnvironmentId,
): Promise<DeviceHubAccess | null> {
  const atom = remoteSurfaceStreamAccessAtom(environmentId);
  appAtomRegistry.refresh(atom);
  return Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, atom, { suspendOnWaiting: true }).pipe(
      Effect.timeout("10 seconds"),
      Effect.orElseSucceed(() => null),
    ),
  );
}

export interface SurfaceLauncherOpenRequest {
  readonly environmentId: EnvironmentId;
  readonly targetEnvironmentId?: EnvironmentId | null;
  readonly threadRef?: ScopedThreadRef | null;
}

interface SurfaceLauncherStoreState {
  readonly open: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly targetEnvironmentId: EnvironmentId | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly openLauncher: (request: SurfaceLauncherOpenRequest) => void;
  readonly closeLauncher: () => void;
}

export const useSurfaceLauncherStore = create<SurfaceLauncherStoreState>((set) => ({
  open: false,
  environmentId: null,
  targetEnvironmentId: null,
  threadRef: null,
  openLauncher: (request) =>
    set({
      open: true,
      environmentId: request.environmentId,
      targetEnvironmentId: request.targetEnvironmentId ?? null,
      threadRef: request.threadRef ?? null,
    }),
  closeLauncher: () => set({ open: false }),
}));

export function openRemoteSurfaceLauncher(request: SurfaceLauncherOpenRequest): void {
  useSurfaceLauncherStore.getState().openLauncher(request);
}

import { resolveDeviceHubAccess } from "@renaissancemind/client-runtime/state/deviceHubAccess";
import { createRemoteSurfaceEnvironmentAtoms } from "@renaissancemind/client-runtime/state/remote-surfaces";
import { REMOTE_SURFACE_HTTP_PREFIX, type EnvironmentId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { useEnvironmentQuery } from "./query";
import { environmentSession, usePreparedConnection } from "./session";

export const remoteSurfaceEnvironment = createRemoteSurfaceEnvironmentAtoms(connectionAtomRuntime);

// Hub tickets are single use, so each viewer resolves its own access: a reload,
// session switch, or return to the screen never reuses an already-spent ticket.
const surfaceStreamAccessAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.family((_viewer: string) =>
    connectionAtomRuntime
      .atom((get) => {
        const prepared = Option.getOrNull(
          get(environmentSession.preparedConnectionValueAtom(environmentId)),
        );
        return prepared === null
          ? Effect.never
          : resolveDeviceHubAccess({ prepared, hubBasePath: REMOTE_SURFACE_HTTP_PREFIX });
      })
      .pipe(Atom.withLabel(`mobile-surface-stream-access:${environmentId}`)),
  ),
);

export function useRemoteSurfaceStreamAccess(environmentId: EnvironmentId, viewer: string) {
  const prepared = usePreparedConnection(environmentId);
  const query = useEnvironmentQuery(surfaceStreamAccessAtom(environmentId)(viewer));
  const access = query.data && query.error === null && Option.isSome(prepared) ? query.data : null;
  return { access, error: query.error, refresh: query.refresh };
}

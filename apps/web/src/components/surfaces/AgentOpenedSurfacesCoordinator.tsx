import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import type { EnvironmentId, RemoteSurfaceServiceState } from "@renaissancemind/contracts";
import { useEffect } from "react";

import { useRightPanelStore } from "../../rightPanelStore";
import { useServerConfigs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useRemoteSurfaceState } from "../../state/remoteSurfaces";
import { openSurfaceWindow, useWindowSessionStore } from "../../windowSession";

const revealedRevisionsByEnv = new Map<EnvironmentId, Map<string, number>>();

function reconcileAgentOpenedSurfaces(
  environmentId: EnvironmentId,
  state: RemoteSurfaceServiceState,
): void {
  let seen = revealedRevisionsByEnv.get(environmentId);
  const isFirstSnapshot = seen === undefined;
  if (!seen) {
    seen = new Map();
    revealedRevisionsByEnv.set(environmentId, seen);
  }

  const liveIds = new Set<string>();
  for (const session of state.sessions) {
    if (session.status === "ended") continue;
    liveIds.add(session.sessionId);
    const prevRevision = seen.get(session.sessionId);
    seen.set(session.sessionId, session.revealRevision);

    if (isFirstSnapshot) continue;
    if (prevRevision !== undefined && prevRevision >= session.revealRevision) continue;
    if (!session.threadId) continue;

    if (session.presentationHint === "window") {
      void openSurfaceWindow({
        environmentId,
        sessionId: session.sessionId,
        preferredSize: {
          width: Math.max(420, Math.min(1440, Math.round(session.geometry.width))),
          height: Math.max(340, Math.min(960, Math.round(session.geometry.height + 56))),
        },
      });
      continue;
    }

    const threadRef = scopeThreadRef(environmentId, session.threadId);
    useRightPanelStore.getState().openRemoteSurface(
      threadRef,
      {
        sessionId: session.sessionId,
        title: session.title,
        targetEnvironmentLabel: session.targetEnvironmentLabel,
        iconDataUrl: session.iconDataUrl,
      },
      true,
    );
  }

  for (const oldId of seen.keys()) {
    if (!liveIds.has(oldId)) {
      seen.delete(oldId);
    }
  }
}

function EnvironmentSurfaceWatcher(props: { readonly environmentId: EnvironmentId }) {
  const { state, loaded } = useRemoteSurfaceState(props.environmentId);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- opens workspace surface panels or pop-out windows when an agent invokes remote_app_open
  useEffect(() => {
    if (!loaded) return;
    reconcileAgentOpenedSurfaces(props.environmentId, state);
  }, [loaded, props.environmentId, state]);

  return null;
}

export function AgentOpenedSurfacesCoordinator() {
  const isPrimaryWindow = useWindowSessionStore((s) => s.isPrimary);
  const { environments } = useEnvironments();
  const serverConfigs = useServerConfigs();

  if (!isPrimaryWindow) return null;

  return (
    <>
      {environments
        .filter(
          (env) =>
            serverConfigs.get(env.environmentId)?.environment.capabilities.remoteSurfaces === true,
        )
        .map((env) => (
          <EnvironmentSurfaceWatcher key={env.environmentId} environmentId={env.environmentId} />
        ))}
    </>
  );
}

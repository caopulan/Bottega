import { EnvironmentId } from "@renaissancemind/contracts";
import { createFileRoute } from "@tanstack/react-router";

import { SurfacePanel } from "../components/surfaces/SurfacePanel";

function StandaloneSurfaceRouteView() {
  const params = Route.useParams();
  return (
    <main className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col">
      <SurfacePanel
        mode="window"
        environmentId={EnvironmentId.make(params.environmentId)}
        sessionId={params.sessionId}
      />
    </main>
  );
}

export const Route = createFileRoute("/_chat/surface/$environmentId/$sessionId")({
  component: StandaloneSurfaceRouteView,
});

import { orderPinnedEnvironmentsFirst } from "@renaissancemind/client-runtime/state/presentation";
import type { EnvironmentId } from "@renaissancemind/contracts";
export { deviceMonogram as environmentFilterMonogram } from "@renaissancemind/client-runtime/state/device-manager";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function homeListFilterEnvironments(environments: ReadonlyArray<WorkspaceEnvironment>) {
  return orderPinnedEnvironmentsFirst(
    Arr.sort(
      environments
        .filter((environment) => environment.isEnabled)
        .map((environment) => ({
          environmentId: environment.environmentId,
          label: environment.environmentLabel,
          connectionState: environment.connectionState,
          isPinned: environment.isPinned,
        })),
      Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
    ),
    (environment) => environment.isPinned,
  );
}

import { orderPinnedEnvironmentsFirst } from "@renaissancemind/client-runtime/state/presentation";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { projectMonogram } from "@renaissancemind/shared/projectMonogram";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

/** Machine names with the same prefix can otherwise share both initials. */
export function environmentFilterMonogram(label: string): string {
  const suffix = /(?:^|[\s_-])([a-z]\d)$/i.exec(label.trim());
  return suffix?.[1]?.toUpperCase() ?? projectMonogram(label);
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

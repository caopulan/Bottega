import type { StaticScreenProps } from "@react-navigation/native";
import { threadWorkspaceMoveAvailability } from "@renaissancemind/client-runtime/state/models";
import { useQuietThreadShell } from "../../state/entities";
import { useCanMoveThreadWorkspace } from "../threads/useThreadWorkspace";
import { AddProjectLocalFolderScreen, type WorkspaceFolderTarget } from "./AddProjectScreen";

type AddProjectLocalRouteParams = {
  readonly environmentId?: string | string[];
};

export function AddProjectLocalRoute({
  route,
}: StaticScreenProps<AddProjectLocalRouteParams | undefined>) {
  return <AddProjectLocalFolderScreen {...(route.params ?? {})} />;
}

export function ThreadWorkspaceFolderRoute({ route }: StaticScreenProps<WorkspaceFolderTarget>) {
  const thread = useQuietThreadShell(route.params);
  const permitted = useCanMoveThreadWorkspace(route.params.environmentId);
  const canMove =
    permitted && thread !== null && threadWorkspaceMoveAvailability(thread) === "available";
  return <AddProjectLocalFolderScreen workspace={{ ...route.params, canMove }} />;
}

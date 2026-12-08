import { hasCloudPublicConfig } from "../features/cloud/publicConfig";
import { enabledEnvironmentIds } from "@renaissancemind/client-runtime/state/connections";
import { Atom } from "effect/reactivity";

import { environmentCatalog } from "../connection/catalog";
import { environmentServerConfigsAtom, serverEnvironment } from "./server";
import { projectEnvironment } from "./projects";
import { environmentSession } from "./session";
import { createThreadRowPermissionsAtom } from "./thread-row-permissions";
import { threadHandoffEnvironment } from "./threadHandoff";

const enabledEnvironmentIdsAtom = Atom.make((get) =>
  Array.from(enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))),
).pipe(Atom.withLabel("thread-row-permissions:environment-ids"));

export const threadRowPermissionsAtom = createThreadRowPermissionsAtom({
  cloudConfigured: hasCloudPublicConfig(),
  environmentIdsAtom: enabledEnvironmentIdsAtom,
  configsAtom: environmentServerConfigsAtom,
  sessionStateAtom: environmentSession.sessionStateAtom,
  guestSharePermissionAtom: serverEnvironment.createGuestShare.permissionAtom,
  moveWorkspacePermissionAtom: projectEnvironment.moveThreadWorkspace.permissionAtom,
  moveThreadPermissionAtom: threadHandoffEnvironment.start.permissionAtom,
});

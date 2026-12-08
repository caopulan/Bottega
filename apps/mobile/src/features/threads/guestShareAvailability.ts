import { managedCapabilityDenial, type ServerConfig } from "@renaissancemind/contracts";
import { hasCloudPublicConfig } from "../cloud/publicConfig";

export function canShareWithGuest(
  permitted: boolean,
  config:
    | {
        readonly settings: Pick<ServerConfig["settings"], "guestSharingEnabled">;
        readonly managedPolicy?: ServerConfig["managedPolicy"];
      }
    | undefined,
  cloudConfigured = hasCloudPublicConfig(),
) {
  return (
    cloudConfigured &&
    permitted &&
    config?.settings.guestSharingEnabled === true &&
    managedCapabilityDenial(config.managedPolicy, "connect") === undefined
  );
}

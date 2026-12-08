import type { ConnectionTarget } from "@renaissancemind/client-runtime/connection";
import type { OpenClawDirectory } from "@renaissancemind/contracts";
import { isLoopbackHost } from "@renaissancemind/shared/preview";

type ConsoleLocation = Pick<
  typeof OpenClawDirectory.Type,
  "bindingId" | "consoleUrl" | "publicConsoleUrl"
>;

export function openClawConsoleTarget(
  directory: ConsoleLocation,
  client: {
    desktopGuest: boolean;
    connectionType: ConnectionTarget["_tag"] | undefined;
    environmentId: string;
    servingEnvironmentId: string | null;
    pageUrl: string;
    environmentUrl: string | null;
  },
) {
  const configured = directory.publicConsoleUrl ?? directory.consoleUrl;
  if (!directory.bindingId || !configured) return null;
  const url = URL.parse(configured);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return null;
  if (client.desktopGuest)
    return { kind: "desktop" as const, url: url.href, bindingId: directory.bindingId };
  if (isLoopbackHost(url.hostname)) {
    const environment = client.environmentUrl && URL.parse(client.environmentUrl);
    const page = URL.parse(client.pageUrl);
    const selectedHost =
      client.connectionType === "PrimaryConnectionTarget" ||
      (client.connectionType === "BearerConnectionTarget" &&
        client.servingEnvironmentId === client.environmentId);
    if (
      !selectedHost ||
      !environment ||
      !page ||
      !isLoopbackHost(page.hostname) ||
      !isLoopbackHost(environment.hostname)
    )
      return null;
  }
  return { kind: "browser" as const, url: url.href };
}

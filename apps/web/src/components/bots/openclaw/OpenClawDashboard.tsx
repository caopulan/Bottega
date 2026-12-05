import { useGT, useLocale } from "gt-react";
import type { OpenClawDashboardInput } from "@t3tools/contracts";
import { ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { OpenClawJobsView } from "./OpenClawManagement";
import { Button } from "../../ui/button";
import { ClawNotice, type AgentTarget } from "./shared";

export function OpenClawDashboard({
  env,
  agent,
  page,
  scopes,
}: AgentTarget & { page: typeof OpenClawDashboardInput.Type.page; scopes: readonly string[] }) {
  const gt = useGT();
  const language = useLocale();
  const query = useEnvironmentQuery(
    serverEnvironment.openClawDashboard({
      environmentId: env,
      input: { ...agent, page, language, platform: "macos" },
    }),
  );
  if (!query.data || query.error)
    return (
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        <ClawNotice message={query.error || gt("Loading…")} />
        {query.error && page === "automations" && (
          <OpenClawJobsView env={env} agent={agent} scopes={scopes} />
        )}
        {query.error && (
          <Button size="sm" variant="outline" onClick={query.refresh}>
            {gt("Retry")}
          </Button>
        )}
      </div>
    );
  return (
    <ServerBrowserSurface
      key={query.data.tabId}
      environmentId={env}
      {...query.data}
      visible
      followSize
      privateDashboard
      className="min-h-0 flex-1"
    />
  );
}

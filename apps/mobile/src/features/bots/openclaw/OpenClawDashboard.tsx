import { useLocale } from "gt-react-native";
import { Platform, ScrollView, View } from "react-native";
import type { EnvironmentId, OpenClawDashboardInput } from "@t3tools/contracts";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { PreviewStreamWebView } from "../../browser/PreviewStreamWebView";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { OpenClawJobsView } from "./OpenClawJobs";
import { Loading, type AgentRef } from "./controls";

export function OpenClawDashboard({
  env,
  target,
  page,
  scopes,
}: {
  env: EnvironmentId;
  target: AgentRef;
  page: typeof OpenClawDashboardInput.Type.page;
  scopes: readonly string[];
}) {
  const { themeVariables } = useAppearancePreferences();
  const language = useLocale();
  const query = useEnvironmentQuery(
    serverEnvironment.openClawDashboard({
      environmentId: env,
      input: { ...target, page, language, platform: Platform.OS === "android" ? "android" : "ios" },
    }),
  );
  if (query.error && page === "automations")
    return (
      <ScrollView contentContainerClassName="gap-3 p-3">
        <Loading error={query.error} retry={query.refresh} />
        <OpenClawJobsView env={env} target={target} scopes={scopes} />
      </ScrollView>
    );
  if (!query.data || query.error)
    return (
      <View className="p-3">
        <Loading error={query.error} retry={query.refresh} />
      </View>
    );
  return (
    <PreviewStreamWebView
      key={query.data.tabId}
      environmentId={env}
      {...query.data}
      interactive
      background={themeVariables["--color-sheet-solid"]}
    />
  );
}

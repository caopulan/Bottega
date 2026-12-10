import { useAtomValue } from "@effect/atom-react";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { requireOptionalNativeModule } from "expo";
import { useMessages } from "gt-react-native";
import { useEffect } from "react";
import { AsyncResult } from "effect/reactivity";
import { useAppActive } from "../lib/appState";
import { mobilePreferencesAtom } from "../state/preferences";
import { connectedEnvironmentIdsAtom } from "../state/presentation";
import { useWorkspaceStatusGroups } from "../features/layout/workspace/WorkspaceStatusControls";
import { PrivatePushCoordinator } from "../features/private-push/PrivatePushCoordinator";
import { buildWorkspaceActivitySnapshot } from "./workspaceActivitySnapshot";
import { createLocalWorkspaceActivityController } from "./localWorkspaceActivity";
import {
  buildWorkspaceStatusWidgetSnapshot,
  workspaceStatusWidgetTimeline,
} from "./workspaceStatusWidgetTimeline";
import type { WorkspaceStatusWidgetSnapshot } from "./workspaceStatusWidgetTimeline";
import type { SubscriptionUsageSnapshot } from "./subscriptionUsageSnapshot";

const controller = createLocalWorkspaceActivityController(
  async () => (await import("./WorkspaceActivity")).default,
  (error) => console.warn("Could not update workspace Live Activity", error),
);
let lastWidgetData = "";
let lastWidgetWrite = 0;
async function publishWorkspaceStatus(snapshot: WorkspaceStatusWidgetSnapshot, now: number) {
  const { default: widget } = await import("./WorkspaceStatusWidget");
  const data = JSON.stringify(snapshot);
  if (now < lastWidgetWrite || (data === lastWidgetData && now - lastWidgetWrite < 5 * 60_000))
    return;
  widget.updateTimeline(workspaceStatusWidgetTimeline(snapshot, now));
  lastWidgetData = data;
  lastWidgetWrite = now;
}

export function supportsLocalWorkspaceActivity() {
  return (
    Constants.expoConfig?.extra?.iosWorkspaceWidgetsEnabled === true &&
    Boolean(requireOptionalNativeModule("ExpoWidgets"))
  );
}
export function WorkspaceActivityCoordinator(props: {
  readonly snapshot: SubscriptionUsageSnapshot;
  readonly ready: boolean;
}) {
  return supportsLocalWorkspaceActivity() ? (
    <EnabledWorkspaceActivityCoordinator {...props} />
  ) : null;
}
function EnabledWorkspaceActivityCoordinator(props: {
  readonly snapshot: SubscriptionUsageSnapshot;
  readonly ready: boolean;
}) {
  const groups = useWorkspaceStatusGroups();
  const m = useMessages();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const connected = useAtomValue(connectedEnvironmentIdsAtom).length > 0;
  const appActive = useAppActive();
  const snapshot = buildWorkspaceActivitySnapshot({
    usage: props.snapshot,
    groups,
    connected,
    usageUrl:
      props.snapshot.url ?? Linking.createURL("settings/usage", { queryParams: { tab: "limits" } }),
    homeUrl: Linking.createURL("/"),
    threadUrl: (item) =>
      `${Linking.createURL("/")}threads/${encodeURIComponent(item.threadRef.environmentId)}/${encodeURIComponent(item.threadRef.threadId)}`,
    resolve: m,
  });
  const loaded = AsyncResult.isSuccess(preferences);
  const enabled = loaded && preferences.value.liveActivitiesEnabled !== false;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- synchronizes the system-owned Live Activity with the connected workspace snapshots
  useEffect(() => {
    if (props.ready && loaded)
      void controller.sync({ enabled, appActive, snapshot, now: Date.now() });
  }, [props.ready, loaded, enabled, appActive, snapshot]);
  const widgetSnapshot = buildWorkspaceStatusWidgetSnapshot(snapshot, groups, props.snapshot, m);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- publishes the persistent system widget independently of the Live Activity preference
  useEffect(() => {
    if (!props.ready || !appActive) return;
    void publishWorkspaceStatus(widgetSnapshot, Date.now()).catch((error: unknown) => {
      console.warn("Could not update workspace status widget", error);
    });
  }, [props.ready, appActive, widgetSnapshot]);
  return <PrivatePushCoordinator />;
}

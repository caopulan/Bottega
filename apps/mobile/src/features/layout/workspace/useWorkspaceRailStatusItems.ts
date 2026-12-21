import { useGT, useMessages } from "gt-react-native";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
import { useWorkspaceStatusGroups, WORKSPACE_STATUS_META } from "./WorkspaceStatusControls";
import { useStatusRingPreferences } from "./status-ring-preferences";
import { useSelectWorkspaceDetail } from "./useSelectWorkspaceDetail";
import { buildWorkspaceRailStatusItems } from "./workspace-rail-status-items";

export function useWorkspaceRailStatusItems(enabled: boolean) {
  const gt = useGT();
  const m = useMessages();
  const groups = useWorkspaceStatusGroups();
  const statusRingPrefs = useStatusRingPreferences();
  const { colorScheme } = useControlTheme();
  const metrics = useNativeLayoutMetrics();
  const selectDetail = useSelectWorkspaceDetail();
  return enabled
    ? buildWorkspaceRailStatusItems({
        groups: groups.map((group) => ({
          kind: group.kind,
          label: m(WORKSPACE_STATUS_META[group.kind].label),
          items: group.items.map((item) => ({
            id: item.threadKey,
            title: item.thread.title,
            subtitle: item.projectDisplayName ?? undefined,
            onPress: () =>
              selectDetail({
                name: "Thread",
                params: {
                  environmentId: String(item.thread.environmentId),
                  threadId: String(item.thread.id),
                },
              }),
          })),
        })),
        dark: colorScheme === "dark",
        emptyLabel: gt("No active sessions"),
        maxSeparate: (metrics?.height ?? 0) > 620 ? 2 : 1,
        mode: statusRingPrefs.mode,
        showEmpty: statusRingPrefs.showEmpty,
      })
    : [];
}

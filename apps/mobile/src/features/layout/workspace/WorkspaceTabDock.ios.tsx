import { requireNativeView } from "expo";
import { useGT, useMessages } from "gt-react-native";
import { View, useWindowDimensions, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { useDeviceType, useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
import {
  useNavigationTabOrder,
  useHiddenNavigationTabs,
  WORKSPACE_TAB_LABELS,
} from "./navigation-tabs";
import { selectedNavigationTab, visibleNavigationTabs } from "./navigation-tab-order";
import { useWorkspaceTabs } from "./WorkspaceTabsContext";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";
import { useFloatingWorkspaceTabs } from "./useSystemWorkspaceTabBar";
import { useWorkspaceCompose } from "./useWorkspaceCompose";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import { useWorkspaceStatusGroups, WORKSPACE_STATUS_META } from "./WorkspaceStatusControls";
import { useSelectWorkspaceDetail } from "./useSelectWorkspaceDetail";

const NativeWorkspaceDock = requireNativeView<
  ViewProps & {
    tabs: readonly string[];
    tabLabels: readonly string[];
    selectedTab: string;
    selectedColor: string;
    appearance: string;
    showsCompose: boolean;
    reservesCompose: boolean;
    windowMode: boolean;
    preferredEdge: string;
    serializedGroups: string;
    emptyLabel: string;
    composeLabel: string;
    layoutKey: string;
    onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
    onSessionSelect: (event: NativeSyntheticEvent<{ id: string }>) => void;
    onCompose: () => void;
  }
>("T3NativeControls", "WorkspaceDock");

export function WorkspaceTabDock(props: { readonly placement: "column" | "window" | "system" }) {
  const gt = useGT();
  const m = useMessages();
  const workspace = useWorkspaceTabs()!;
  const statusGroups = useWorkspaceStatusGroups();
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  const nativeMetrics = useNativeLayoutMetrics();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const order = useNavigationTabOrder();
  const hidden = useHiddenNavigationTabs();
  const tabs = [...visibleNavigationTabs(order, hidden), "settings" as const];
  const selectTab = useSelectWorkspaceTab();
  const selectDetail = useSelectWorkspaceDetail();
  const { colors, colorScheme } = useControlTheme();
  const compose = useWorkspaceCompose();
  const floating = useFloatingWorkspaceTabs();
  const system = props.placement === "system";
  const compact = !system && floating;
  const onCompose = compact ? compose?.onPress : undefined;
  const width =
    props.placement === "column" || system
      ? undefined
      : deviceType === "pad" && compact
        ? Math.min(340, windowWidth)
        : layout.usesSplitView
          ? nativeSidebarColumnWidth(layout)
          : windowWidth;
  const serializedGroups = JSON.stringify(
    statusGroups.map((group) => ({
      kind: group.kind,
      label: m(WORKSPACE_STATUS_META[group.kind].label),
      items: group.items.map((item) => ({
        id: item.threadKey,
        title: item.thread.title,
        subtitle: item.projectDisplayName,
      })),
    })),
  );
  const native = (
    <NativeWorkspaceDock
      tabs={tabs}
      tabLabels={tabs.map((tab) =>
        tab === "settings" ? gt("Settings") : m(WORKSPACE_TAB_LABELS[tab]),
      )}
      selectedTab={selectedNavigationTab(
        order,
        workspace.state.selectedTab,
        workspace.settingsOpen,
        hidden,
      )}
      selectedColor={colors["--color-primary"]}
      appearance={colorScheme}
      showsCompose={onCompose !== undefined}
      reservesCompose={compact}
      windowMode={system}
      preferredEdge={nativeMetrics?.verticalBarEdge ?? "none"}
      serializedGroups={serializedGroups}
      emptyLabel={gt("No active sessions")}
      composeLabel={gt("New task")}
      layoutKey={`${windowWidth}:${windowHeight}:${nativeMetrics?.verticalBarEdge ?? "none"}:${workspace.state.selectedTab}:${workspace.settingsOpen}`}
      onCompose={() => onCompose?.()}
      onSelectionChange={({ nativeEvent }) => {
        const tab = tabs.find((candidate) => candidate === nativeEvent.tab);
        if (tab) selectTab(tab);
      }}
      onSessionSelect={({ nativeEvent }) => {
        const item = statusGroups
          .flatMap((group) => group.items)
          .find((candidate) => candidate.threadKey === nativeEvent.id);
        if (item)
          selectDetail({
            name: "Thread",
            params: {
              environmentId: String(item.thread.environmentId),
              threadId: String(item.thread.id),
            },
          });
      }}
      style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
    />
  );
  return (
    <View
      pointerEvents="box-none"
      style={
        system
          ? { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }
          : {
              position: "absolute",
              left: 0,
              bottom: 0,
              height: 128,
              ...(width === undefined ? { right: 0 } : { width }),
            }
      }
    >
      {native}
    </View>
  );
}

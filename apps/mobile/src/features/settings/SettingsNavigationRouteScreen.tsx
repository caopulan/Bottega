import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_SIDEBAR_STATUS_RING_MODE,
  type SidebarStatusRingMode,
} from "@renaissancemind/contracts/settings";
import {
  setSidebarStatusGroupVisibility,
  SIDEBAR_STATUS_GROUP_ORDER,
  type SidebarStatusGroupKind,
} from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { AsyncResult } from "effect/reactivity";
import { msg, useGT, useMessages } from "gt-react-native";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import {
  isSharedSlotTab,
  moveNavigationTab,
  navigationCustomizationAvailable,
  toggleNavigationTabVisibility,
} from "../layout/workspace/navigation-tab-order";
import {
  NAVIGATION_TAB_ICONS,
  WORKSPACE_TAB_LABELS,
  useEnabledNavigationTabs,
  useNavigationTabOrder,
  useUserHiddenNavigationTabs,
} from "../layout/workspace/navigation-tabs";
import {
  defaultMobileStatusRingShowEmpty,
  useStatusRingPreferences,
} from "../layout/workspace/status-ring-preferences";
import { resolveWorkspaceTabOrder } from "../layout/workspace/workspace-tabs-state";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";

const STATUS_RING_MODE_OPTIONS: ReadonlyArray<{
  readonly value: SidebarStatusRingMode;
  readonly label: string;
  readonly description: string;
}> = [
  {
    value: "auto",
    label: msg("Auto", { $context: "status ring display mode" }),
    description: msg("Expand when there is room, combine into one ring when narrow."),
  },
  {
    value: "expanded",
    label: msg("Separate rings", { $context: "status ring display mode" }),
    description: msg("Show a separate ring for each active status."),
  },
  {
    value: "compact",
    label: msg("Single summary ring", { $context: "status ring display mode" }),
    description: msg("Combine all active sessions into one ring."),
  },
  {
    value: "hidden",
    label: msg("Hidden", { $context: "status ring display mode" }),
    description: msg("Do not show status rings in the navigation bar."),
  },
];

const STATUS_RING_GROUP_LABELS: Readonly<Record<SidebarStatusGroupKind, string>> = {
  working: msg("Working", { $context: "thread status" }),
  waiting: msg("Waiting", { $context: "thread status" }),
  attention: msg("Needs attention"),
  failed: msg("Failed", { $context: "thread status" }),
  done: msg("Completed", { $context: "sidebar footer status group heading" }),
};

export function SettingsNavigationRouteScreen() {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const order = useNavigationTabOrder();
  const { layout } = useAdaptiveWorkspaceLayout();
  const capacity = Platform.OS === "android" && layout.usesSplitView ? 5 : 4;
  const userHidden = useUserHiddenNavigationTabs();
  const enabled = useEnabledNavigationTabs();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const statusRingPrefs = useStatusRingPreferences();
  const customizable = navigationCustomizationAvailable();
  const ready = customizable && AsyncResult.isSuccess(preferences) && !preferences.waiting;
  const save = useAtomCommand(saveMobilePreferences);
  const ringsHidden = statusRingPrefs.mode === "hidden";

  return (
    <SettingsScreen title={gt("Navigation bar")}>
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        <View className="gap-2">
          <SettingsSection title={gt("Buttons")}>
            {order.map((tab, index) => {
              const isHidden = userHidden.includes(tab);
              const enabledIndex = enabled.indexOf(tab);
              return (
                <View
                  key={tab}
                  className={
                    index > 0
                      ? "flex-row items-center gap-3 border-t border-border-subtle px-4 py-3"
                      : "flex-row items-center gap-3 px-4 py-3"
                  }
                >
                  <SymbolView
                    name={NAVIGATION_TAB_ICONS[tab]}
                    size={22}
                    tintColorClassName="accent-icon"
                  />
                  <View className="flex-1">
                    <Text>{m(WORKSPACE_TAB_LABELS[tab])}</Text>
                    <Text className="text-xs text-foreground-muted">
                      {isHidden
                        ? gt("Hidden", { $context: "navigation tab visibility status" })
                        : enabledIndex >= 0 && enabledIndex < capacity
                          ? gt("Tab {position}", { position: enabledIndex + 1 })
                          : enabledIndex >= capacity
                            ? gt("In Settings")
                            : isSharedSlotTab(tab)
                              ? gt("Shared slot")
                              : gt("Unavailable", {
                                  $context: "navigation tab availability status",
                                })}
                    </Text>
                  </View>
                  <IconButton
                    icon={isHidden ? "eye.slash" : "eye"}
                    accessibilityLabel={
                      isHidden
                        ? gt("Show {tab}", { tab: m(WORKSPACE_TAB_LABELS[tab]) })
                        : gt("Hide {tab}", { tab: m(WORKSPACE_TAB_LABELS[tab]) })
                    }
                    disabled={!ready}
                    onPress={() => {
                      void save({
                        transform: (current) => ({
                          hiddenNavigationTabs: toggleNavigationTabVisibility(
                            current.hiddenNavigationTabs,
                            tab,
                          ),
                        }),
                      });
                    }}
                  />
                  <IconButton
                    icon="arrow.up"
                    accessibilityLabel={gt("Move {tab} up", { tab: m(WORKSPACE_TAB_LABELS[tab]) })}
                    disabled={!ready || index === 0}
                    onPress={() => {
                      void save({
                        transform: (current) => ({
                          navigationTabOrder: moveNavigationTab(
                            resolveWorkspaceTabOrder(current.navigationTabOrder),
                            tab,
                            index - 1,
                          ),
                        }),
                      });
                    }}
                  />
                  <IconButton
                    icon="arrow.down"
                    accessibilityLabel={gt("Move {tab} down", {
                      tab: m(WORKSPACE_TAB_LABELS[tab]),
                    })}
                    disabled={!ready || index === order.length - 1}
                    onPress={() => {
                      void save({
                        transform: (current) => ({
                          navigationTabOrder: moveNavigationTab(
                            resolveWorkspaceTabOrder(current.navigationTabOrder),
                            tab,
                            index + 1,
                          ),
                        }),
                      });
                    }}
                  />
                </View>
              );
            })}
          </SettingsSection>
          <Text className="px-2 text-xs text-foreground-muted">
            {gt(
              "Phones show the first four enabled sections; Android tablet rails show all enabled sections. Remaining sections appear at the top of Settings. Settings always stays last. Saved on this device.",
            )}
          </Text>
        </View>

        <SettingsSection title={gt("Status rings")}>
          {STATUS_RING_MODE_OPTIONS.map((option, index) => (
            <ListChoiceRow
              key={option.value}
              label={m(option.label)}
              description={m(option.description)}
              selected={statusRingPrefs.mode === option.value}
              separated={index > 0}
              disabled={!ready}
              onPress={() => {
                void save({ statusRingMode: option.value });
              }}
            />
          ))}
        </SettingsSection>

        <SettingsSection title={gt("Status ring categories")}>
          {SIDEBAR_STATUS_GROUP_ORDER.map((kind) => (
            <SettingsSwitchRow
              key={kind}
              label={m(STATUS_RING_GROUP_LABELS[kind])}
              value={statusRingPrefs.groupVisibility[kind]}
              disabled={!ready || ringsHidden}
              onValueChange={(visible) => {
                void save({
                  transform: (current) => ({
                    statusRingGroups: setSidebarStatusGroupVisibility(
                      current.statusRingGroups,
                      kind,
                      visible,
                    ),
                  }),
                });
              }}
            />
          ))}
        </SettingsSection>

        <SettingsSection title={gt("Status ring options")}>
          <SettingsSwitchRow
            label={gt("Animate status rings")}
            subtitle={gt(
              "Show a flowing highlight on rings that need attention, fail, or complete.",
            )}
            value={statusRingPrefs.flow}
            disabled={!ready || ringsHidden}
            onValueChange={(value) => {
              void save({ statusRingFlow: value });
            }}
          />
          <SettingsSwitchRow
            label={gt("Show zero ring when idle")}
            subtitle={gt("Keep a neutral 0 ring visible when no sessions match.")}
            value={statusRingPrefs.showEmpty}
            disabled={!ready || ringsHidden}
            onValueChange={(value) => {
              void save({ statusRingShowEmpty: value });
            }}
          />
        </SettingsSection>

        <Button
          label={gt("Reset to default")}
          tone="text"
          disabled={!ready}
          onPress={() => {
            void save({
              navigationTabOrder: [],
              hiddenNavigationTabs: [],
              statusRingMode: DEFAULT_SIDEBAR_STATUS_RING_MODE,
              statusRingGroups: {},
              statusRingFlow: true,
              statusRingShowEmpty: defaultMobileStatusRingShowEmpty(),
            });
          }}
        />
      </ScreenScrollView>
    </SettingsScreen>
  );
}

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useIsFocused, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useContext, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { EnvironmentId } from "@renaissancemind/contracts";
import {
  deviceInfo,
  deviceReason,
  deviceSortLabels,
  deviceSorts,
  deviceState,
  deviceTotals,
  deviceText,
  disableDeviceMessage,
  orderDeviceCards,
  type DeviceCard,
  type DeviceMetric,
  type DeviceSort,
} from "@renaissancemind/client-runtime/state/device-manager";
import { deviceManager } from "../../state/deviceManager";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { environmentCatalog } from "../../connection/catalog";
import { useAppActive } from "../../lib/appState";
import { useHardwareBack } from "../../lib/backHandler";
import { cn } from "../../lib/cn";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import * as Dialog from "../../components/ui/Dialog";
import { useHomeListOptions } from "../home/home-list-options";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { ConnectionStatusDot } from "../connection/ConnectionStatusDot";
import {
  ConnectionDiagnosisDetails,
  useConnectionDiagnosis,
} from "../connection/ConnectionDiagnosisDetails";
import { useRetryEnvironment } from "../connection/useRetryEnvironment";
import { MachineAvatar } from "./MachineAvatar";
import { MachineDetail, MachineReadings } from "./MachineReadings";

type Detail = { id: EnvironmentId; metric: DeviceMetric };

export function DeviceManagerRouteScreen({
  route,
}: StaticScreenProps<{ focus?: EnvironmentId } | undefined>) {
  const focused = useIsFocused();
  const active = useAppActive();
  const [sort, setSort] = useState<DeviceSort>("default");
  const [detail, setDetail] = useState<Detail | null>(null);
  const devices = useAtomValue(deviceManager.devices);
  if (detail && !devices.some((device) => device.id === detail.id)) setDetail(null);
  const navigation = useNavigation();
  const m = useMessages();
  const gt = useGT();
  const back = () => (detail ? setDetail(null) : navigation.goBack());
  useHardwareBack(!!detail, () => {
    setDetail(null);
    return true;
  });
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={m(detail ? deviceText.details : deviceText.title)}
        onBack={back}
        guardBack={detail !== null}
        menus={
          detail
            ? undefined
            : [
                {
                  title: m(deviceText.sort),
                  icon: "line.3.horizontal.decrease",
                  items: deviceSorts.map((key) => ({
                    id: key,
                    title: m(deviceSortLabels[key]),
                    selected: key === sort,
                    onPress: () => setSort(key),
                  })),
                },
              ]
        }
        actions={
          detail
            ? [
                {
                  accessibilityLabel: m(deviceText.settings),
                  icon: "gearshape",
                  onPress: () =>
                    navigation.navigate("SettingsEnvironmentDetail", { environmentId: detail.id }),
                },
              ]
            : [
                {
                  accessibilityLabel: gt("Add environment"),
                  icon: "plus",
                  onPress: () => navigation.navigate("SettingsEnvironmentNew"),
                },
              ]
        }
      />
      <ScreenContent surface="screen">
        {active && focused ? (
          <DeviceBoard
            sort={sort}
            detail={detail}
            setDetail={setDetail}
            focus={route.params?.focus}
          />
        ) : null}
      </ScreenContent>
    </View>
  );
}

function DeviceBoard({
  sort,
  detail,
  setDetail,
  focus,
}: {
  sort: DeviceSort;
  detail: Detail | null;
  setDetail: (d: Detail) => void;
  focus: EnvironmentId | undefined;
}) {
  const cards = useAtomValue(deviceManager.cards);
  const m = useMessages();
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const current = cards.find((card) => card.id === detail?.id);
  const ordered = orderDeviceCards(cards, sort);
  const shown = current
    ? [current]
    : sort === "default" && focus
      ? [...ordered].sort((a, b) => Number(b.id === focus) - Number(a.id === focus))
      : ordered;
  const narrow = width < 600;
  const columns = narrow || shown.length <= 1 ? 1 : width >= 960 && shown.length > 4 ? 3 : 2;
  const gap = narrow ? 8 : 12;
  const cardWidth = columns === 1 ? width : Math.floor((width - (columns - 1) * gap) / columns);
  const total = deviceTotals(cards);
  const { setSelectedEnvironmentId } = useHomeListOptions(
    new Set(cards.filter((d) => d.enabled).map((d) => d.id)),
  );
  const selectTab = useSelectWorkspaceTab();
  const navigation = useNavigation();
  return (
    <ScreenScrollView
      key={current?.id ?? "overview"}
      className="flex-1"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
      contentContainerClassName="px-3 pt-3"
    >
      <View
        className="w-full max-w-[1080px] self-center gap-3"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
        {!current && cards.length > 0 ? (
          <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
            <Text className="text-xs font-t3-medium text-foreground">
              {total.ready}/{total.enabled} {m(deviceText.ready)}
            </Text>
            <Text className="text-xs text-foreground-muted">
              {total.working ?? "–"} {m(deviceText.working)}
            </Text>
            <Text
              className={cn(
                "text-xs",
                total.attention ? "text-warning-foreground" : "text-foreground-muted",
              )}
            >
              {total.attention ?? "–"} {m(deviceText.attention)}
            </Text>
          </View>
        ) : null}
        {!shown.length ? (
          <Pressable
            accessibilityRole="button"
            className="items-center py-10"
            onPress={() => navigation.navigate("SettingsEnvironmentNew")}
          >
            <Text className="font-t3-semibold text-primary">{gt("Add environment")}</Text>
          </Pressable>
        ) : null}
        <View className="flex-row flex-wrap" style={{ gap }}>
          {width > 0
            ? shown.map((card) => (
                <DeviceTile
                  key={card.id}
                  card={card}
                  highlight={!current && focus === card.id}
                  metric={current ? detail?.metric : undefined}
                  width={cardWidth}
                  onSelect={(metric) => setDetail({ id: card.id, metric })}
                  onThreads={() => {
                    setSelectedEnvironmentId(card.id);
                    selectTab("threads");
                  }}
                />
              ))
            : null}
        </View>
        {cards.some((d) => d.ready) ? (
          <View className="flex-row flex-wrap gap-x-3 gap-y-1">
            {!current ? (
              <Text className="text-[11px] text-foreground-muted">{m(deviceText.caption)}</Text>
            ) : null}
            <Text className="shrink text-[11px] text-foreground-muted">
              {m(deviceText.diskNote)}
            </Text>
          </View>
        ) : null}
      </View>
    </ScreenScrollView>
  );
}

function DeviceTile({
  card,
  width,
  metric,
  onSelect,
  onThreads,
  highlight,
}: {
  card: DeviceCard;
  width: number;
  metric: DeviceMetric | undefined;
  onSelect: (m: DeviceMetric) => void;
  onThreads: () => void;
  highlight: boolean;
}) {
  const m = useMessages();
  const gt = useGT();
  const navigation = useNavigation();
  const setEnabled = useAtomCommand(environmentCatalog.setEnabled, "environment toggle");
  const setPinned = useAtomCommand(environmentCatalog.setPinned, "environment pin");
  const retry = useRetryEnvironment();
  const registry = useContext(RegistryContext);
  const info = deviceInfo(card, m);
  const status = deviceState(card, m);
  const { diagnosis } = useConnectionDiagnosis(card.id, card.presentation);
  const compact = width < 280;
  const details = () => onSelect("cpu");
  const settings = () =>
    navigation.navigate("SettingsEnvironmentDetail", { environmentId: card.id });
  const enable = () => void setEnabled({ environmentId: card.id, enabled: true });
  const toggle = () => {
    if (!card.enabled) return enable();
    Dialog.confirm({
      title: m(deviceText.disable),
      message: disableDeviceMessage(card, m),
      destructive: true,
      confirmText: m(deviceText.disable),
      onConfirm: () => void setEnabled({ environmentId: card.id, enabled: false }),
    });
  };
  const actions = [
    { id: "details", title: m(deviceText.details), run: details },
    {
      id: "pin",
      title: m(card.pinned ? deviceText.unpin : deviceText.pin),
      run: () => void setPinned({ environmentId: card.id, pinned: !card.pinned }),
    },
    { id: "settings", title: m(deviceText.settings), run: settings },
    { id: "toggle", title: m(card.enabled ? deviceText.disable : deviceText.enable), run: toggle },
  ];
  const canRetry =
    !card.enabled ||
    status.canRetry ||
    (card.presentation.connection.phase === "reconnecting" &&
      !card.presentation.connection.awaitingApproval);
  const line = compact
    ? card.ready
      ? (info.route ?? info.platform)
      : status.label
    : info.subtitle;
  return (
    <View
      className={cn(
        "rounded-2xl border bg-sheet-solid",
        highlight ? "border-primary" : "border-border",
      )}
      style={{ width }}
    >
      <View className="flex-row items-center ps-3 pt-1.5">
        <Pressable
          className="min-h-[44px] flex-1 flex-row items-center gap-2 active:opacity-70"
          onPress={details}
          accessibilityRole="button"
          accessibilityLabel={card.label}
          accessibilityValue={{ text: status.label }}
        >
          <View className="size-8 items-center justify-center rounded-lg bg-subtle">
            <MachineAvatar device={card} size={20} />
            <View className="absolute -top-1 -right-1 size-3 items-center justify-center rounded-full bg-sheet-solid">
              <ConnectionStatusDot state={status.tone} pulse={false} size={7} />
            </View>
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text
              className="font-t3-semibold text-sm text-foreground"
              numberOfLines={metric ? undefined : 2}
              ellipsizeMode="middle"
            >
              {card.label}
            </Text>
            {line ? (
              <Text className="text-[11px] text-foreground-muted" numberOfLines={1}>
                {line}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {!compact ? (
          <Text className="max-w-[36%] text-right text-xs text-foreground-muted">
            {status.label}
          </Text>
        ) : null}
        <Menu
          accessibilityLabel={gt("Manage {device}", { device: card.label })}
          title={card.label}
          actions={actions.map(({ id, title }) => ({
            id,
            title,
            attributes: { destructive: id === "toggle" && card.enabled },
          }))}
          onPressAction={({ nativeEvent }) =>
            actions.find((a) => a.id === nativeEvent.event)?.run()
          }
        >
          <View className="size-[44px] items-center justify-center">
            <SymbolView name="ellipsis" size={17} tintColorClassName="accent-icon-muted" />
          </View>
        </Menu>
      </View>
      {!card.ready ? (
        <View className="grow justify-center gap-2 px-3 pb-3 pt-1.5">
          <Text className="text-xs text-foreground-muted" numberOfLines={metric ? undefined : 4}>
            {diagnosis?.headline ?? deviceReason(card, m)}
          </Text>
          {metric && diagnosis ? (
            <ConnectionDiagnosisDetails hostLabel={card.label} diagnosis={diagnosis} />
          ) : null}
          {(!metric && diagnosis) || canRetry ? (
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              {!metric && diagnosis ? (
                <Pressable
                  accessibilityRole="button"
                  className="min-h-[44px] items-center justify-center"
                  onPress={details}
                >
                  <Text className="text-center text-xs text-primary">{m(deviceText.network)}</Text>
                </Pressable>
              ) : null}
              {canRetry ? (
                <Pressable
                  accessibilityRole="button"
                  className="ms-auto min-h-[44px] min-w-20 items-center justify-center rounded-xl bg-subtle px-4"
                  onPress={() => void retry(card.id)}
                >
                  <Text className="font-t3-semibold text-sm text-foreground">
                    {m(card.enabled ? deviceText.retry : deviceText.enable)}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : !card.sample ? (
        <View className="min-h-40 flex-1 items-center justify-center p-3">
          <Text className="text-center text-xs text-foreground-muted">
            {card.status === "waiting" ? m(deviceText.sampling) : gt("Machine load unavailable")}
          </Text>
          {card.status === "unavailable" ? (
            <Pressable
              accessibilityRole="button"
              className="min-h-[44px] justify-center"
              onPress={() =>
                registry.refresh(
                  serverEnvironment.liveHostResources({ environmentId: card.id, input: {} }),
                )
              }
            >
              <Text className="text-xs text-primary">{m(deviceText.retry)}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : metric ? (
        <MachineDetail card={card} metric={metric} onSelect={onSelect} />
      ) : (
        <MachineReadings card={card} onSelect={onSelect} />
      )}
      {card.counts ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={m(deviceText.threads)}
          onPress={onThreads}
          className="mx-3 min-h-[44px] flex-row flex-wrap items-center gap-x-4 border-t border-border py-1 active:opacity-70"
        >
          <Text className="text-xs text-foreground-muted">
            {m(deviceText.working)} {card.counts.working}
          </Text>
          <Text
            className={cn(
              "text-xs",
              card.counts.attention ? "text-warning-foreground" : "text-foreground-muted",
            )}
          >
            {m(deviceText.attention)} {card.counts.attention}
          </Text>
          {!compact ? (
            <View className="ms-auto">
              <SymbolView name="chevron.right" size={12} tintColorClassName="accent-icon-muted" />
            </View>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
}

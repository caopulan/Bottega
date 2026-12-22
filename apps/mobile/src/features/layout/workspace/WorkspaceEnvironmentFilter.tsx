import { useAtomValue } from "@effect/atom-react";
import {
  deviceStrip,
  deviceState,
  deviceText,
  type Device,
} from "@renaissancemind/client-runtime/state/device-manager";
import { orderPinnedEnvironmentsFirst } from "@renaissancemind/client-runtime/state/presentation";
import { type EnvironmentId } from "@renaissancemind/contracts";
import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { deviceManager } from "../../../state/deviceManager";
import { ConnectionStatusDot } from "../../connection/ConnectionStatusDot";
import { useHomeListOptions } from "../../home/home-list-options";
import { MachineAvatar } from "../../machines/MachineAvatar";

const BUTTON_SIZE = 44;

export function WorkspaceEnvironmentFilter(props: { readonly onOpenEnvironments: () => void }) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const allDevices = useAtomValue(deviceManager.devices);
  const devices = orderPinnedEnvironmentsFirst(
    allDevices.filter((d) => d.enabled).sort((a, b) => a.label.localeCompare(b.label)),
    (d) => d.pinned,
  );
  const { options, setSelectedEnvironmentId } = useHomeListOptions(
    new Set(devices.map((d) => d.id)),
  );
  const selected = options.selectedEnvironmentId;
  const [width, setWidth] = useState(0);
  const { all, visible, hidden } = deviceStrip(devices, selected, width, BUTTON_SIZE);
  const labeled =
    hidden.length === 0 && devices.length > 0 && width >= BUTTON_SIZE + devices.length * 98;
  const manage = (focus?: EnvironmentId) =>
    navigation.navigate("SettingsDeviceManager", focus ? { focus } : undefined);
  const filter = (id: EnvironmentId) => setSelectedEnvironmentId(selected === id ? null : id);
  const title = m(deviceText.manage);
  const [picking, setPicking] = useState(false);
  const choose = (id: EnvironmentId | null) => {
    setPicking(false);
    if (id) filter(id);
    else setSelectedEnvironmentId(null);
  };
  return (
    <View
      className="min-w-0 flex-1 flex-row items-center"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {devices.length === 0 ? (
        <FilterButton
          label={title}
          selected={false}
          onPress={() => (allDevices.length ? manage() : props.onOpenEnvironments())}
          manage={() => manage()}
        >
          <SymbolView name="desktopcomputer" size={17} tintColorClassName="accent-icon-muted" />
        </FilterButton>
      ) : null}
      {all && devices.length > 0 ? (
        <FilterButton
          label={gt("All environments")}
          selected={selected === null}
          onPress={() => setSelectedEnvironmentId(null)}
          manage={() => manage()}
        >
          <SymbolView
            name="square.grid.2x2"
            size={16}
            tintColorClassName={selected === null ? "accent-primary" : "accent-icon-muted"}
            type="monochrome"
          />
        </FilterButton>
      ) : null}
      {visible.map((d) => (
        <FilterButton
          key={d.id}
          label={d.label}
          selected={selected === d.id}
          device={d}
          wide={labeled}
          onPress={() => filter(d.id)}
          manage={() => manage(d.id)}
        >
          <MachineAvatar device={d} size={labeled ? 16 : 22} labeled={labeled} />
          {labeled ? (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.86}
              ellipsizeMode="middle"
              className="shrink font-t3-medium text-xs text-foreground"
            >
              {d.label}
            </Text>
          ) : null}
        </FilterButton>
      ))}
      {hidden.length > 0 ? (
        <FilterButton
          onPress={() => setPicking(true)}
          selected={hidden.some((d) => d.id === selected)}
          label={title}
          manage={() => manage()}
          device={hidden.find((d) => !d.ready)}
        >
          <Text className="text-xs font-t3-bold text-foreground" allowFontScaling={false}>
            +{hidden.length}
          </Text>
        </FilterButton>
      ) : null}
      {picking ? (
        <Sheet title={gt("All environments")} onClose={() => setPicking(false)}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            className="flex-1 bg-sheet-solid"
            contentContainerClassName="px-4 pb-12"
          >
            <Pressable
              accessibilityRole="button"
              className="min-h-14 flex-row items-center gap-3"
              onPress={() => choose(null)}
            >
              <SymbolView name="square.grid.2x2" size={18} tintColorClassName="accent-primary" />
              <Text className="text-foreground">{gt("All environments")}</Text>
            </Pressable>
            {devices.map((d) => (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                accessibilityState={{ selected: selected === d.id }}
                className="min-h-14 flex-row items-center gap-3 border-t border-border"
                onPress={() => choose(d.id)}
              >
                <MachineAvatar device={d} />
                <Text className="flex-1 text-foreground">{d.label}</Text>
                <Text className="shrink text-xs text-foreground-muted">
                  {deviceState(d, m).label}
                </Text>
                {d.id === selected ? (
                  <SymbolView name="checkmark" size={16} tintColorClassName="accent-primary" />
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}
    </View>
  );
}

function FilterButton(props: {
  label: string;
  selected: boolean;
  device?: Device | undefined;
  wide?: boolean;
  onPress?: () => void;
  manage: () => void;
  children: ReactNode;
}) {
  const m = useMessages();
  const status = props.device ? deviceState(props.device, m) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: props.selected }}
      accessibilityValue={status ? { text: status.label } : undefined}
      accessibilityActions={[{ name: "manage", label: m(deviceText.manage) }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "manage") props.manage();
      }}
      onPress={props.onPress}
      onLongPress={props.manage}
      delayLongPress={450}
      className="items-center justify-center active:opacity-70"
      style={{
        height: BUTTON_SIZE,
        ...(props.wide
          ? { flexShrink: 1, minWidth: BUTTON_SIZE, paddingHorizontal: 3 }
          : { width: BUTTON_SIZE }),
      }}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={cn(
          "relative h-[34px] min-w-[34px] flex-row items-center justify-center gap-1.5 rounded-[10px] border",
          props.wide && "max-w-full gap-1 px-1.5",
          props.selected ? "border-primary bg-primary/10" : "border-transparent bg-subtle",
        )}
      >
        {props.children}
        {status ? (
          <View className="absolute -right-0.5 -top-1 size-3 items-center justify-center rounded-full bg-screen">
            <ConnectionStatusDot state={status.tone} pulse={false} size={8} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

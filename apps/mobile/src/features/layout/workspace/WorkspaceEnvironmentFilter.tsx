import {
  connectionStatusText,
  type EnvironmentConnectionPhase,
} from "@renaissancemind/client-runtime/connection";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { projectMonogram } from "@renaissancemind/shared/projectMonogram";
import { useGT, useMessages } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../../../components/EnvironmentAvatar";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { useWorkspaceEnvironments } from "../../../state/workspace";
import { ConnectionStatusDot } from "../../connection/ConnectionStatusDot";
import { homeListFilterEnvironments } from "../../home/home-list-filter-menu";
import { useHomeListOptions } from "../../home/home-list-options";

const BUTTON_SIZE = 44;
const TITLE_SPACE = 110;

export function WorkspaceEnvironmentFilter(props: {
  readonly onOpenEnvironments: () => void;
  readonly titleWidth?: number;
}) {
  const gt = useGT();
  const environments = homeListFilterEnvironments(useWorkspaceEnvironments());
  const { options, setSelectedEnvironmentId } = useHomeListOptions(
    new Set(environments.map((environment) => environment.environmentId)),
  );
  const hasEnvironments = environments.length > 0;
  const allSelected = hasEnvironments && options.selectedEnvironmentId === null;

  return (
    <View
      className="min-w-0 shrink flex-row items-center"
      style={{
        width: BUTTON_SIZE * (1 + environments.length),
        maxWidth:
          props.titleWidth === undefined
            ? "54%"
            : Math.max(2 * BUTTON_SIZE, props.titleWidth - TITLE_SPACE),
      }}
    >
      <EnvironmentFilterButton
        label={hasEnvironments ? gt("All environments") : gt("Environments")}
        selected={allSelected}
        onPress={hasEnvironments ? () => setSelectedEnvironmentId(null) : props.onOpenEnvironments}
        onOpenEnvironments={hasEnvironments ? props.onOpenEnvironments : undefined}
      >
        <SymbolView
          name={hasEnvironments ? "square.grid.2x2" : "gearshape"}
          size={15}
          tintColorClassName={allSelected ? "accent-primary" : "accent-icon-muted"}
          type="monochrome"
        />
      </EnvironmentFilterButton>
      {hasEnvironments ? (
        <ScrollView
          horizontal
          className="min-w-0 flex-1"
          contentContainerClassName="items-center"
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          scrollsToTop={false}
          showsHorizontalScrollIndicator={false}
        >
          {environments.map(({ environmentId, label, connectionState }) => (
            <EnvironmentFilterButton
              key={environmentId}
              label={label}
              selected={options.selectedEnvironmentId === environmentId}
              connectionState={connectionState}
              onPress={() => setSelectedEnvironmentId(environmentId)}
            >
              <DeviceAvatar environmentId={environmentId} label={label} />
            </EnvironmentFilterButton>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

function DeviceAvatar(props: { readonly environmentId: EnvironmentId; readonly label: string }) {
  const avatar = useEnvironmentAvatar(props.environmentId);

  return avatar ? (
    <EnvironmentAvatarIcon avatar={avatar} size={22} />
  ) : (
    <Text allowFontScaling={false} className="text-xs font-t3-bold text-foreground">
      {projectMonogram(props.label)}
    </Text>
  );
}

function EnvironmentFilterButton(props: {
  readonly label: string;
  readonly selected: boolean;
  readonly connectionState?: EnvironmentConnectionPhase;
  readonly onPress: () => void;
  readonly onOpenEnvironments?: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const status = props.connectionState;
  const openEnvironments = props.onOpenEnvironments;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: props.selected }}
      accessibilityValue={
        status
          ? { text: connectionStatusText({ phase: status, error: null, traceId: null }, m) }
          : undefined
      }
      accessibilityActions={
        openEnvironments ? [{ name: "open-environments", label: gt("Environments") }] : undefined
      }
      onAccessibilityAction={
        openEnvironments
          ? ({ nativeEvent }) => {
              if (nativeEvent.actionName === "open-environments") openEnvironments();
            }
          : undefined
      }
      className="shrink-0 items-center justify-center active:opacity-70"
      style={{ width: BUTTON_SIZE, height: BUTTON_SIZE }}
      onPress={props.onPress}
      onLongPress={openEnvironments}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={cn(
          "relative size-7 items-center justify-center rounded-lg border",
          props.selected ? "border-primary bg-primary/10" : "border-transparent bg-subtle",
        )}
      >
        {props.children}
        {status ? (
          <View className="absolute -right-0.5 -top-1.5 size-3 items-center justify-center rounded-full bg-screen">
            <ConnectionStatusDot state={status} pulse={false} size={7} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

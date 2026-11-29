import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";
import { AppText as Text } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { workspaceConnectionStatusPresentation } from "../../home/workspace-connection-status";
import { useWorkspaceState } from "../../../state/workspace";
import { useHomeListOptions } from "../../home/home-list-options";
import { homeListFilterEnvironments } from "../../home/home-list-filter-menu";

export function WorkspaceEnvironmentFilter(props: {
  readonly onOpenEnvironments: () => void;
  readonly compact?: boolean;
  readonly maxWidth?: number;
}) {
  const gt = useGT();
  const { environments: workspaceEnvironments, state } = useWorkspaceState();
  const connectionStatus = workspaceConnectionStatusPresentation(state, useMessages());
  const environments = homeListFilterEnvironments(workspaceEnvironments);
  const { options, setSelectedEnvironmentId } = useHomeListOptions(
    new Set(environments.map((environment) => environment.environmentId)),
  );
  const selected = environments.find(
    (environment) => environment.environmentId === options.selectedEnvironmentId,
  );
  const label = selected?.label ?? gt("All environments");
  const actions = [
    {
      id: "all",
      title: gt("All environments"),
      state: selected ? ("off" as const) : ("on" as const),
    },
    ...environments.map((environment) => ({
      id: `environment:${environment.environmentId}`,
      title: environment.label,
      state:
        selected?.environmentId === environment.environmentId ? ("on" as const) : ("off" as const),
    })),
    { id: "manage", title: gt("Environments"), image: "gearshape" },
  ];
  return (
    <View className="min-w-0 shrink" style={{ maxWidth: props.maxWidth }}>
      <Menu
        title={gt("Environments")}
        actions={actions}
        onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === "all") setSelectedEnvironmentId(null);
          else if (nativeEvent.event === "manage") props.onOpenEnvironments();
          else {
            const environment = environments.find(
              (item) => `environment:${item.environmentId}` === nativeEvent.event,
            );
            if (environment) setSelectedEnvironmentId(environment.environmentId);
          }
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Filter threads by environment")}
          accessibilityValue={{
            text: connectionStatus ? `${label}, ${connectionStatus.label}` : label,
          }}
          className={
            props.compact
              ? "min-h-7 flex-row items-center justify-center rounded-full bg-subtle px-1.5"
              : "min-w-0 flex-row items-center gap-1 rounded-full bg-subtle px-2 py-1.5"
          }
          hitSlop={5}
        >
          {connectionStatus?.showsProgress ? (
            <AppActivityIndicator colorClassName="accent-icon-muted" size="small" />
          ) : connectionStatus ? (
            <SymbolView
              name="wifi.slash"
              size={13}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
          ) : null}
          {props.compact ? (
            connectionStatus ? null : (
              <SymbolView
                name="desktopcomputer"
                size={15}
                tintColorClassName={selected ? "accent-primary" : "accent-icon-muted"}
                type="monochrome"
              />
            )
          ) : (
            <Text
              className={
                selected
                  ? "min-w-0 shrink text-xs font-t3-medium text-primary"
                  : "min-w-0 shrink text-xs text-foreground-muted"
              }
              numberOfLines={1}
            >
              {label}
            </Text>
          )}
          {!props.compact ? (
            <SymbolView
              name="chevron.down"
              size={10}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
          ) : null}
        </Pressable>
      </Menu>
    </View>
  );
}

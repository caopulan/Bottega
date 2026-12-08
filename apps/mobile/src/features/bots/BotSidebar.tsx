import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import { offersOpenClawBots, type EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { cn } from "../../lib/cn";
import { useServerConfigs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { CollaborationDirectoryRows } from "./collaboration/CollaborationDirectoryRows";
import { OpenClawDirectoryRows } from "./openclaw/OpenClawDirectoryRows";
import { OpenClawBotMenu } from "./OpenClawBotMenu";

function GatewayStatus({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const { data } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  if (!data) return null;
  const label = {
    ready: gt("Connected"),
    pairing: gt("Device approval required"),
    offline: gt("Offline"),
    connecting: gt("Connecting…"),
    unconfigured: gt("Not connected"),
  }[data.state];
  return (
    <View
      accessible
      accessibilityLabel={label}
      className={cn(
        "size-2 rounded-full",
        data.state === "ready"
          ? "bg-success"
          : data.state === "pairing"
            ? "bg-warning"
            : "bg-foreground-muted",
      )}
    />
  );
}

export function BotSidebar({
  sidebar = false,
  search = "",
}: {
  readonly sidebar?: boolean;
  readonly search?: string;
}) {
  const gt = useGT();
  const connected = useAtomValue(connectedEnvironmentIdsAtom);
  const configs = useServerConfigs();
  const ids = connected.filter((id) => offersOpenClawBots(configs.get(id)));
  const { environments } = useEnvironments();
  const routeEnvironment = useNavigationState((state) => {
    const params = state.routes[state.index]?.params;
    return params && "environmentId" in params ? params.environmentId : null;
  });
  const env = ids.find((id) => id === routeEnvironment) ?? ids[0];
  const [open, setOpen] = useState(true);
  const selectTab = useSelectWorkspaceTab();
  if (!env) return null;
  const muted = sidebar ? "text-drawer-foreground-muted" : "text-foreground-muted";
  return (
    <View
      accessibilityLabel={gt("Bots")}
      className={cn(
        "border-b py-1",
        sidebar ? "border-drawer-border bg-drawer" : "border-border bg-screen",
      )}
    >
      <View className="flex-row items-center px-2">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={open ? gt("Collapse bots") : gt("Expand bots")}
          onPress={() => setOpen(!open)}
          className="size-11 items-center justify-center"
        >
          <SymbolView
            name={open ? "chevron.down" : "chevron.right"}
            size={13}
            tintColorClassName={
              sidebar ? "accent-drawer-foreground-muted" : "accent-foreground-muted"
            }
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => selectTab("bots")}
          className="min-h-11 flex-1 flex-row items-center gap-2"
        >
          <AppText className={cn("text-xs font-t3-semibold", muted)}>{gt("Bots")}</AppText>
          <GatewayStatus env={env} />
        </Pressable>
        <OpenClawBotMenu env={env} sidebar={sidebar} />
      </View>
      {(open || !!search.trim()) &&
        ids.map((id) => {
          const host = environments.find((entry) => entry.environmentId === id);
          const label =
            ids.length > 1 && host ? openClawEnvironmentLabel(host, environments) : undefined;
          return (
            <View key={id} className="gap-0.5 px-2">
              <OpenClawDirectoryRows
                env={id}
                query={search}
                compact
                drawer={sidebar}
                {...(label ? { environmentLabel: label } : {})}
              />
              <CollaborationDirectoryRows
                env={id}
                query={search}
                compact
                drawer={sidebar}
                {...(label ? { environmentLabel: label } : {})}
              />
            </View>
          );
        })}
    </View>
  );
}

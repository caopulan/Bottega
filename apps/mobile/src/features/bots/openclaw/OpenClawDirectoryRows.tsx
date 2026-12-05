import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import {
  openClawEntryAgent,
  openClawMainSessionKey,
  openClawProjectName,
} from "@t3tools/client-runtime/openClawChat";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Notice, useOpenClawNavigation } from "./controls";

export function useGatewayLabels() {
  const gt = useGT();
  return {
    unconfigured: gt("Connect OpenClaw"),
    connecting: gt("Connecting…"),
    ready: gt("Connected"),
    offline: gt("Disconnected"),
    pairing: gt("Approve the T3 device in OpenClaw"),
  };
}

export function OpenClawDirectoryRows({
  env,
  query = "",
  compact = false,
  drawer = false,
  environmentLabel,
}: {
  env: EnvironmentId;
  query?: string;
  compact?: boolean;
  drawer?: boolean;
  environmentLabel?: string;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const names = useGatewayLabels();
  const { data, error } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const canConfigure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const active = useNavigationState((state) => {
    const route = state.routes[state.index];
    return (
      route?.name === "OpenClawWorkspace" &&
      route.params &&
      "bindingId" in route.params &&
      route.params.bindingId === data?.bindingId
    );
  });
  if (!data) return compact ? null : <Notice text={error} />;
  const term = query.trim().toLowerCase();
  const agents = data.agents.filter(
    (a) => !term || [a.id, a.name, "openclaw"].some((v) => v.toLowerCase().includes(term)),
  );
  const bindingId = data.bindingId;
  const entry = openClawEntryAgent(agents) ?? { id: "main", name: "OpenClaw" };
  if (compact) {
    if (!bindingId) return null;
    return (
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel="OpenClaw"
        accessibilityState={{ selected: !!active }}
        className={`min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2 ${active ? "bg-thread-selected" : ""}`}
        onPress={() =>
          go({
            view: "chat",
            bindingId,
            agentId: entry.id,
            sessionKey: openClawMainSessionKey(entry),
            title: "main",
          })
        }
      >
        <SymbolView
          name="robot"
          size={16}
          tintColorClassName={drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted"}
        />
        <AppText
          className={
            drawer ? "text-sm font-t3-medium text-drawer-foreground" : "text-sm font-t3-medium"
          }
        >
          OpenClaw
        </AppText>
        {environmentLabel && (
          <AppText numberOfLines={1} className="shrink text-xs text-foreground-muted">
            {environmentLabel}
          </AppText>
        )}
      </RowPressable>
    );
  }
  return (
    <View className="gap-0.5">
      {!term && (canConfigure || bindingId) && (
        <ListActionRow
          label={data.state === "unconfigured" ? gt("Connect OpenClaw") : gt("OpenClaw Gateway")}
          description={data.state === "unconfigured" ? undefined : names[data.state]}
          icon="server.rack"
          onPress={() => go({ view: "gateway" })}
        />
      )}
      {bindingId &&
        agents.map((agent) => (
          <ListActionRow
            key={agent.id}
            icon="robot"
            label={openClawProjectName(agent)}
            onPress={() =>
              go({
                view: "chat",
                bindingId,
                agentId: agent.id,
                sessionKey: openClawMainSessionKey(agent),
                title: "main",
              })
            }
          />
        ))}
    </View>
  );
}

import {
  isOpenClawGatewayConfigured,
  openClawEnvironmentLabel,
  preferredOpenClawEnvironmentId,
} from "@renaissancemind/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import type { EnvironmentId } from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { cn } from "../../lib/cn";
import { useEnvironments } from "../../state/environments";
import {
  botSidebarEnvironmentIdsAtom,
  connectedEnvironmentIdsAtom,
} from "../../state/presentation";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { CollaborationDirectoryRows } from "./collaboration/CollaborationDirectoryRows";
import { OpenClawDirectoryRows } from "./openclaw/OpenClawDirectoryRows";
import { OpenClawBotMenu } from "./OpenClawBotMenu";

function GatewayStatus({
  env,
  status,
}: {
  env: EnvironmentId;
  status: "offline" | "connecting" | "connected";
}) {
  const gt = useGT();
  const { data } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const state = status === "connected" ? (data?.state ?? "connecting") : status;
  const label = {
    ready: gt("Connected"),
    pairing: gt("Device approval required"),
    offline: gt("Offline"),
    connecting: gt("Connecting…"),
    unconfigured: gt("Not connected"),
  }[state];
  return (
    <View
      accessible
      accessibilityLabel={label}
      className={cn(
        "size-2 rounded-full",
        state === "ready"
          ? "bg-success"
          : state === "pairing"
            ? "bg-warning"
            : "bg-foreground-muted",
      )}
    />
  );
}

const configuredOpenClawHostsAtom = Atom.family((key: string) => {
  const ids: EnvironmentId[] = JSON.parse(key);
  return Atom.make((get) =>
    ids.filter((environmentId) =>
      isOpenClawGatewayConfigured(
        Option.getOrUndefined(
          AsyncResult.value(get(serverEnvironment.openClawDirectory({ environmentId, input: {} }))),
        ),
      ),
    ),
  );
});

export function useConfiguredOpenClawHosts(ids: readonly EnvironmentId[]) {
  return useAtomValue(configuredOpenClawHostsAtom(JSON.stringify(ids)));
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
  const ids = useAtomValue(botSidebarEnvironmentIdsAtom);
  const { environments } = useEnvironments();
  const routeEnvironment = useNavigationState((state) => {
    const params = state.routes[state.index]?.params;
    return params && "environmentId" in params ? String(params.environmentId) : null;
  });
  const configured = useConfiguredOpenClawHosts(ids);
  const env = preferredOpenClawEnvironmentId({
    ids,
    candidates: [routeEnvironment, ...connected],
    isConfigured: (id) => configured.includes(id),
  });
  const [open, setOpen] = useState(true);
  const selectTab = useSelectWorkspaceTab();
  if (!env) return null;
  const online = connected.includes(env);
  const status = online
    ? "connected"
    : environments.find((entry) => entry.environmentId === env)?.connection.phase === "offline"
      ? "offline"
      : "connecting";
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
          <GatewayStatus env={env} status={status} />
        </Pressable>
        {online && <OpenClawBotMenu env={env} sidebar={sidebar} />}
      </View>
      {(open || !!search.trim()) &&
        ids.map((id) => {
          const live = connected.includes(id);
          const host = environments.find((entry) => entry.environmentId === id);
          const label =
            ids.length > 1 && host ? openClawEnvironmentLabel(host, environments) : undefined;
          return (
            <View
              key={id}
              className={cn("gap-0.5 px-2", !live && "opacity-50")}
              pointerEvents={live ? "auto" : "none"}
              accessibilityElementsHidden={!live}
              importantForAccessibility={live ? "auto" : "no-hide-descendants"}
            >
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

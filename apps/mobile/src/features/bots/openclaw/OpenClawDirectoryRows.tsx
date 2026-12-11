import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import { openClawDirectoryRows } from "@renaissancemind/client-runtime/openClawChat";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { OpenClawDirectoryAvatar } from "./OpenClawDirectoryAvatar";
import { BotHostIcon } from "../BotHostIcon";
import { Platform, Pressable, View } from "react-native";
import { AsyncResult } from "effect/reactivity";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { AppText } from "../../../components/ui/AppText";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Notice, useOpenClawNavigation } from "./controls";
import { SidebarSessionFrame } from "../../threads/SidebarSessionFrame";
import { OpenClawSessionList, useNewOpenClawConversation } from "./OpenClawSessions";
import {
  donateOpenClawBotShareSuggestion,
  isIosShareSuggestionsEnabled,
} from "../../sharing/share-suggestions";

export function useGatewayLabels() {
  const gt = useGT();
  return {
    unconfigured: gt("Connect OpenClaw"),
    connecting: gt("Connecting…"),
    ready: gt("Connected"),
    offline: gt("Disconnected"),
    pairing: gt("Approve the Bottega device in OpenClaw"),
  };
}

function CompactAgentRow({
  env,
  bindingId,
  agent,
  drawer,
  environmentLabel,
  selected,
  status,
  frame,
  scopes,
  cacheAvatars,
}: {
  readonly env: EnvironmentId;
  readonly bindingId: string;
  readonly agent: ReturnType<typeof openClawDirectoryRows>[number];
  readonly drawer: boolean;
  readonly environmentLabel?: string | undefined;
  readonly selected: boolean;
  readonly status?: string | undefined;
  readonly frame?: "approval" | "failed" | "done" | "working" | undefined;
  readonly scopes: readonly string[];
  readonly cacheAvatars: boolean;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const [manualExpanded, setManualExpanded] = useState<boolean | undefined>(undefined);
  const expanded = manualExpanded ?? selected;
  const target = { bindingId, agentId: agent.agentId };
  const create = useNewOpenClawConversation(env, target, scopes, (sessionKey, title) => {
    setManualExpanded(true);
    go({ ...target, view: "chat", sessionKey, title });
  });
  const selectedSession = useNavigationState((state) => {
    const route = state.routes[state.index];
    if (
      route?.name !== "OpenClawWorkspace" ||
      !route.params ||
      !("sessionKey" in route.params) ||
      typeof route.params.sessionKey !== "string"
    ) {
      return undefined;
    }
    return route.params.sessionKey;
  });
  return (
    <View>
      <View className="flex-row items-center">
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={[agent.label, environmentLabel, status].filter(Boolean).join(", ")}
          accessibilityState={{ selected }}
          className={`min-h-[44px] android:min-h-[48px] min-w-0 flex-1 flex-row items-center gap-2 rounded-lg px-2 ${selected ? "bg-thread-selected" : ""} ${frame ? "overflow-hidden" : ""}`}
          onPress={() => {
            void donateOpenClawBotShareSuggestion({
              environmentId: env,
              bindingId,
              agentId: agent.agentId,
              sessionKey: agent.sessionKey,
              title: agent.label,
              avatar: agent.avatar,
              passive: true,
            }).catch(() => undefined);
            go({
              view: "chat",
              bindingId,
              agentId: agent.agentId,
              sessionKey: agent.sessionKey,
              title: agent.label,
            });
          }}
        >
          {frame && <SidebarSessionFrame kind={frame} active={false} />}
          <OpenClawDirectoryAvatar
            avatar={agent.avatar}
            name={agent.name}
            size={18}
            environmentId={env}
            {...target}
            enabled={cacheAvatars}
          />
          <AppText
            numberOfLines={1}
            className={
              drawer
                ? "min-w-0 shrink text-sm font-t3-medium text-drawer-foreground"
                : "min-w-0 shrink text-sm font-t3-medium"
            }
          >
            {agent.label}
          </AppText>
          {environmentLabel && <BotHostIcon env={env} label={environmentLabel} drawer={drawer} />}
          {agent.status === "running" && status && (
            <AppText className="ml-auto text-xs font-t3-medium text-foreground-muted">
              {status}
            </AppText>
          )}
        </RowPressable>
        {create && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={create.accessibilityLabel}
            disabled={create.disabled}
            onPress={create.onPress}
            className="min-h-[44px] min-w-[44px] items-center justify-center"
          >
            <SymbolView name={create.icon} size={16} tintColorClassName="accent-foreground-muted" />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Bot chats") + " · " + agent.label}
          accessibilityState={{ expanded }}
          onPress={() => setManualExpanded(!expanded)}
          className="min-h-[44px] min-w-[44px] items-center justify-center"
        >
          <SymbolView
            name={expanded ? "chevron.down" : "chevron.right"}
            size={12}
            tintColorClassName="accent-foreground-muted"
          />
        </Pressable>
      </View>
      {expanded && (
        <View className="pl-6">
          <OpenClawSessionList
            env={env}
            target={target}
            botName={agent.name}
            botAvatar={agent.avatar}
            mainKey={agent.sessionKey}
            selected={selected ? (selectedSession ?? agent.sessionKey) : undefined}
            drawer={drawer}
          />
        </View>
      )}
    </View>
  );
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
  const preferences = useAtomValue(mobilePreferencesAtom);
  const cacheAvatars =
    Platform.OS === "ios" &&
    ((AsyncResult.isSuccess(preferences) && preferences.value.privatePushAlertsEnabled === true) ||
      isIosShareSuggestionsEnabled());
  const { data, error } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const canConfigure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const selectedAgent = useNavigationState((state) => {
    const route = state.routes[state.index];
    if (
      route?.name !== "OpenClawWorkspace" ||
      !route.params ||
      !("agentId" in route.params) ||
      !("environmentId" in route.params) ||
      route.params.environmentId !== env ||
      !("bindingId" in route.params) ||
      route.params.bindingId !== data?.bindingId
    )
      return null;
    return route.params.agentId;
  });
  if (!data) return compact ? null : <Notice text={error} />;
  const term = query.trim().toLowerCase();
  const agents = openClawDirectoryRows(data.agents, term);
  const bindingId = data.bindingId;
  const labels = {
    needs_you: gt("Needs you"),
    running: gt("Running"),
    failed: gt("Failed"),
    unread: gt("New message"),
  };
  return (
    <View className="gap-0.5">
      {!term && (compact ? bindingId && !agents.length : canConfigure || bindingId) && (
        <ListActionRow
          label={data.state === "unconfigured" ? gt("Connect OpenClaw") : gt("OpenClaw Gateway")}
          description={data.state === "unconfigured" ? undefined : names[data.state]}
          icon="server.rack"
          onPress={() => go({ view: "gateway" })}
        />
      )}
      {bindingId &&
        agents.map((agent) => {
          const status = agent.status && labels[agent.status];
          const frame =
            agent.status === "needs_you"
              ? "approval"
              : agent.status === "failed"
                ? "failed"
                : agent.status === "unread"
                  ? "done"
                  : agent.status === "running"
                    ? "working"
                    : undefined;
          const open = () => {
            void donateOpenClawBotShareSuggestion({
              environmentId: env,
              bindingId,
              agentId: agent.agentId,
              sessionKey: agent.sessionKey,
              title: agent.label,
              avatar: agent.avatar,
              passive: true,
            }).catch(() => undefined);
            go({ view: "chat", bindingId, agentId: agent.agentId, sessionKey: agent.sessionKey });
          };
          if (!compact)
            return (
              <ListActionRow
                key={agent.agentId}
                leading={
                  <OpenClawDirectoryAvatar
                    avatar={agent.avatar}
                    name={agent.name}
                    size={22}
                    environmentId={env}
                    bindingId={bindingId}
                    agentId={agent.agentId}
                    enabled={cacheAvatars}
                  />
                }
                label={agent.label}
                description={status}
                onPress={open}
              />
            );
          return (
            <CompactAgentRow
              key={agent.agentId}
              env={env}
              bindingId={bindingId}
              agent={agent}
              drawer={drawer}
              environmentLabel={environmentLabel}
              selected={selectedAgent === agent.agentId}
              status={status}
              frame={frame}
              scopes={data.scopes}
              cacheAvatars={cacheAvatars}
            />
          );
        })}
    </View>
  );
}

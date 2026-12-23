import { useAtom, useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import {
  openClawAgentExpanded,
  openClawDirectoryRows,
} from "@renaissancemind/client-runtime/openClawChat";
import { isOpenClawProjectSessionKey, type EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { OpenClawDirectoryAvatar } from "./OpenClawDirectoryAvatar";
import { BotHostIcon } from "../BotHostIcon";
import { Platform, Pressable, View } from "react-native";
import { AsyncResult } from "effect/reactivity";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { AppText } from "../../../components/ui/AppText";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { cn } from "../../../lib/cn";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Notice, useOpenClawNavigation } from "./controls";
import { SidebarSessionFrame } from "../../threads/SidebarSessionFrame";
import { selectedThreadRowColors } from "../../threads/thread-list-v2-row-appearance";
import { useThreadListV2RowAppearance } from "../../threads/useThreadListV2RowAppearance";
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
  const target = { bindingId, agentId: agent.agentId };
  const [expanded, setExpanded] = useAtom(openClawAgentExpanded(env, target));
  const create = useNewOpenClawConversation(env, target, scopes, (sessionKey, title) => {
    setExpanded(true);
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
  const isMainSelected =
    selected && (selectedSession === undefined || selectedSession === agent.sessionKey);
  const rowSelected =
    isMainSelected ||
    (!expanded && selected && !isOpenClawProjectSessionKey(selectedSession ?? ""));
  const { rowAppearance } = useThreadListV2RowAppearance(drawer, rowSelected);
  const iconTint = drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted";
  return (
    <View className="gap-0.5">
      <View className="flex-row items-center">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Bot chats") + " · " + agent.label}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          hitSlop={4}
          className="min-h-10 w-8 items-center justify-center"
        >
          <SymbolView
            name="chevron.down"
            size={12}
            tintColorClassName={iconTint}
            type="monochrome"
            style={{ transform: [{ rotate: expanded ? "0deg" : "-90deg" }] }}
          />
        </Pressable>
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={[agent.label, environmentLabel, status].filter(Boolean).join(", ")}
          accessibilityState={{ selected: rowSelected }}
          className={cn(
            "min-h-10 min-w-0 flex-1 flex-row items-center gap-2 rounded-lg px-2",
            rowAppearance.className,
            rowSelected && "bg-thread-selected",
            frame && "overflow-hidden",
          )}
          interactionClassName={rowAppearance.interactionClassName}
          interactionOpacity={rowAppearance.interactionOpacity}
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
            size={16}
            environmentId={env}
            {...target}
            enabled={cacheAvatars}
          />
          <AppText
            numberOfLines={1}
            className={cn(
              "min-w-0 shrink text-sm font-t3-medium",
              rowSelected
                ? selectedThreadRowColors.foregroundClassName
                : rowAppearance.foregroundClassName,
            )}
          >
            {agent.label}
          </AppText>
          {environmentLabel && <BotHostIcon env={env} label={environmentLabel} drawer={drawer} />}
          {(agent.status === "running" || agent.status === "needs_you") && status && (
            <AppText
              className={cn(
                "ml-auto text-xs font-t3-medium",
                agent.status === "needs_you" ? "text-warning-foreground" : "text-info-foreground",
              )}
            >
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
            hitSlop={4}
            className="size-9 items-center justify-center rounded-full active:opacity-60"
          >
            <SymbolView name={create.icon} size={15} tintColorClassName={iconTint} />
          </Pressable>
        )}
      </View>
      {expanded && (
        <View className="pl-8">
          <OpenClawSessionList
            env={env}
            target={target}
            botName={agent.name}
            botAvatar={agent.avatar}
            mainKey={agent.sessionKey}
            pendingSessionKeys={agent.pendingSessionKeys}
            includeMain={false}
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

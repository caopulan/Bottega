import { OpenClawDirectoryRows } from "./openclaw/OpenClawDirectoryRows";
import { CollaborationDirectoryRows } from "./collaboration/CollaborationDirectoryRows";
import { BotChats } from "./BotChats";
import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation, useNavigationState } from "@react-navigation/native";
import { type BotSummary, type EnvironmentId, offersBots } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { botMascots } from "./botMascots";
import { Image, Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";
import { useServerConfigs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";

function useBotEnvironmentIds() {
  const connected = useAtomValue(connectedEnvironmentIdsAtom);
  const configs = useServerConfigs();
  return connected.filter((id) => offersBots(configs.get(id)));
}

const recentBots = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    atom: serverEnvironment.botsDirectory({ environmentId, input: { limit: 5 } }),
  }));
  return Atom.make((get) => {
    const rows: { bot: BotSummary; environmentId: EnvironmentId }[] = [];
    const writableEnvironments = ids.filter((id) =>
      get(serverEnvironment.botsSave.permissionAtom(id)),
    );
    let total = 0;
    for (const { atom, environmentId } of sources) {
      const result = Option.getOrUndefined(AsyncResult.value(get(atom)));
      if (result) {
        total += result.total;
        rows.push(...result.bots.map((bot) => ({ bot, environmentId })));
      }
    }
    rows.sort(
      (left, right) =>
        Number(right.bot.pinned) - Number(left.bot.pinned) ||
        right.bot.updatedAt.localeCompare(left.bot.updatedAt) ||
        left.bot.id.localeCompare(right.bot.id),
    );
    return { rows: rows.slice(0, 5), total, writableEnvironments };
  });
});

function selectedBotRoute(state: {
  readonly index: number;
  readonly routes: ReadonlyArray<{ readonly name: string; readonly params?: object }>;
}) {
  const route = state.routes
    .slice(0, state.index + 1)
    .findLast(
      (candidate) =>
        candidate.name === "BotWorkspace" ||
        (candidate.name === "Thread" && candidate.params && "botId" in candidate.params),
    );
  if (!route?.params) return null;
  const params = route.params as { environmentId?: unknown; botId?: unknown; threadId?: unknown };
  return typeof params.environmentId === "string" && typeof params.botId === "string"
    ? {
        environmentId: params.environmentId,
        botId: params.botId,
        threadId: typeof params.threadId === "string" ? params.threadId : undefined,
      }
    : null;
}

function BotSection({
  ids,
  sidebar,
}: {
  readonly ids: readonly EnvironmentId[];
  readonly sidebar: boolean;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const selectTab = useSelectWorkspaceTab();
  const [open, setOpen] = useState(true);
  const { rows, total, writableEnvironments } = useAtomValue(recentBots(JSON.stringify(ids)));
  const { environments } = useEnvironments();
  const configs = useServerConfigs();
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const selectedBot = useNavigationState(selectedBotRoute);
  const routeEnvironment = useNavigationState((state) => {
    const route = state.routes[state.index];
    return route?.params && "environmentId" in route.params ? route.params.environmentId : null;
  });
  const clawHosts = useAtomValue(
    serverEnvironment.openClawHosts(
      JSON.stringify(ids.filter((id) => configs.get(id)?.openClawBots)),
    ),
  );
  const clawHost = clawHosts.find((id) => id === routeEnvironment) ?? clawHosts[0];
  const createEnvironment =
    writableEnvironments.find((id) => id === routeEnvironment) ?? writableEnvironments[0];

  const environmentLabel = (environmentId: EnvironmentId) =>
    environments.find((environment) => environment.environmentId === environmentId)?.label ??
    environmentId;
  const muted = sidebar ? "text-drawer-foreground-muted" : "text-foreground-muted";
  const iconTint = sidebar ? "accent-drawer-foreground-muted" : "accent-foreground-muted";

  return (
    <View
      accessibilityLabel={gt("Bots")}
      className={cn(
        "border-b py-1",
        sidebar ? "border-drawer-border bg-drawer" : "border-border bg-screen",
      )}
    >
      <View className={cn("min-h-10 flex-row items-center", sidebar ? "px-2" : "px-3")}>
        <Pressable
          accessibilityLabel={open ? gt("Collapse bots") : gt("Expand bots")}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className="size-9 items-center justify-center rounded-full active:opacity-60"
          onPress={() => setOpen(!open)}
        >
          <SymbolView
            name={open ? "chevron.down" : "chevron.right"}
            size={13}
            tintColorClassName={iconTint}
            type="monochrome"
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          className="min-h-10 flex-1 justify-center active:opacity-60"
          onPress={() => selectTab("bots")}
        >
          <Text className={cn("text-xs font-t3-semibold", muted)}>{gt("Bots")}</Text>
        </Pressable>
        {createEnvironment ? (
          <Pressable
            accessibilityLabel={gt("New bot")}
            accessibilityRole="button"
            className="size-9 items-center justify-center rounded-full active:opacity-60"
            onPress={() =>
              navigation.dispatch(
                StackActions.push("BotWorkspace", {
                  environmentId: createEnvironment,
                  view: "create",
                }),
              )
            }
          >
            <SymbolView name="plus" size={15} tintColorClassName={iconTint} type="monochrome" />
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <View className={cn("gap-0.5 pb-1", sidebar ? "px-2" : "px-3")}>
          {rows.map(({ bot, environmentId }) => {
            const selected =
              selectedBot?.environmentId === environmentId && selectedBot.botId === bot.id;
            const duplicateName = rows.some(
              (row) => row.environmentId !== environmentId && row.bot.name === bot.name,
            );
            const key = environmentId + bot.id,
              expanded = folds[key] ?? selected;
            const supported = configs.get(environmentId)?.botChatSessions;
            return (
              <View key={key}>
                <View className="flex-row items-center">
                  <RowPressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={cn(
                      "min-h-10 flex-1 flex-row items-center gap-2 rounded-lg px-2 py-1.5",
                      selected && "bg-thread-selected",
                    )}
                    interactionClassName={sidebar ? "bg-thread-hover" : "bg-row-hover"}
                    onPress={() =>
                      navigation.dispatch(
                        StackActions.push("BotWorkspace", { environmentId, botId: bot.id }),
                      )
                    }
                  >
                    {bot.appearance ? (
                      <Image
                        source={botMascots[bot.appearance.mascot]}
                        style={{ backgroundColor: bot.appearance.color }}
                        className="size-7 rounded-lg"
                      />
                    ) : (
                      <SymbolView
                        name="robot"
                        size={14}
                        tintColorClassName={iconTint}
                        type="monochrome"
                      />
                    )}
                    <Text
                      className={cn(
                        "min-w-0 shrink text-sm",
                        selected
                          ? "text-thread-selected-foreground"
                          : sidebar
                            ? "text-drawer-foreground"
                            : "text-foreground",
                      )}
                      numberOfLines={1}
                    >
                      {bot.name}
                    </Text>
                    {duplicateName ? (
                      <Text className={cn("min-w-0 flex-1 text-xs", muted)} numberOfLines={1}>
                        {environmentLabel(environmentId)}
                      </Text>
                    ) : (
                      <View className="flex-1" />
                    )}
                    {bot.needsYou > 0 ? (
                      <Text className="text-xs font-t3-medium text-warning-foreground">
                        {bot.needsYou}
                      </Text>
                    ) : null}
                  </RowPressable>
                  {supported && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={gt("Bot chats") + " · " + bot.name}
                      accessibilityState={{ expanded }}
                      className="size-9 items-center justify-center"
                      onPress={() => setFolds({ ...folds, [key]: !expanded })}
                    >
                      <SymbolView
                        name={expanded ? "chevron.down" : "chevron.right"}
                        size={13}
                        tintColorClassName={iconTint}
                      />
                    </Pressable>
                  )}
                </View>
                {supported && expanded && (
                  <BotChats
                    env={environmentId}
                    botId={bot.id}
                    activeThread={selected ? selectedBot?.threadId : undefined}
                  />
                )}
              </View>
            );
          })}
          {clawHost && (
            <OpenClawDirectoryRows
              env={clawHost}
              compact
              drawer={sidebar}
              environmentLabel={clawHosts.length > 1 ? environmentLabel(clawHost) : undefined}
            />
          )}
          {(clawHost ?? createEnvironment ?? ids[0]) && (
            <CollaborationDirectoryRows
              env={(clawHost ?? createEnvironment ?? ids[0])!}
              compact
              drawer={sidebar}
              environmentLabel={
                clawHosts.length > 1 && clawHost ? environmentLabel(clawHost) : undefined
              }
            />
          )}
          {total > 5 ? (
            <Pressable
              accessibilityRole="button"
              className="min-h-9 justify-center px-2 active:opacity-60"
              onPress={() => selectTab("bots")}
            >
              <Text className={cn("text-xs", muted)}>{gt("View all bots")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function BotSidebar({ sidebar = false }: { readonly sidebar?: boolean }) {
  const ids = useBotEnvironmentIds();
  return ids.length > 0 ? <BotSection ids={ids} sidebar={sidebar} /> : null;
}

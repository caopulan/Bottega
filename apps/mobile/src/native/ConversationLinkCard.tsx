import { useAtomValue } from "@effect/atom-react";
import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import {
  offersOpenClawBots,
  resolveEnvironmentMachineKind,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import { resolveBotLink, type BotLink } from "@renaissancemind/shared/botLinks";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { SymbolView } from "../components/ui/AppSymbol";
import { EnvironmentMachineSymbol } from "../components/EnvironmentMachineSymbol";
import { AppText } from "../components/ui/AppText";
import { Menu } from "../components/ui/Menu";
import type { MarkdownFileContextMenu } from "./SelectableMarkdownText.types";
import { cn } from "../lib/cn";
import {
  botSidebarEnvironmentIdsAtom,
  identitiesAtom,
  useEnvironmentPresentation,
} from "../state/presentation";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";

const kinds = {
  thread: { icon: "bubble.left.and.bubble.right", tile: "bg-blue-500/10", tint: "accent-blue-500" },
  bot: { icon: "robot", tile: "bg-teal-500/10", tint: "accent-teal-600" },
  room: { icon: "person.2", tile: "bg-violet-500/10", tint: "accent-violet-500" },
} as const;

export function ConversationLinkCard(props: {
  target: BotLink | { view: "thread"; environmentId: EnvironmentId | null };
  legacy: boolean;
  label: string;
  onPress: () => void;
  menu: MarkdownFileContextMenu;
  onAction: (id: string) => void;
}) {
  const gt = useGT();
  const ids = useAtomValue(botSidebarEnvironmentIdsAtom);
  const bindings = useAtomValue(
    serverEnvironment.openClawBindings(props.legacy ? JSON.stringify(ids) : "[]"),
  );
  const target =
    props.target.view === "thread" ? props.target : resolveBotLink(props.target, bindings);
  const { presentation } = useEnvironmentPresentation(target.environmentId);
  const hosts = useAtomValue(identitiesAtom);
  const identity = hosts.find((entry) => entry.environmentId === target.environmentId);
  const host = identity && openClawEnvironmentLabel(identity, hosts);
  const bot = target.view === "chat" || target.view === "agent" ? target : null;
  const { data } = useEnvironmentQuery(
    bot && offersOpenClawBots(presentation?.serverConfig)
      ? serverEnvironment.openClawDirectory({ environmentId: bot.environmentId, input: {} })
      : null,
  );
  const agent =
    bot && data?.bindingId === bot.bindingId
      ? data.agents.find((entry) => entry.id === bot.agentId)
      : undefined;
  const kind = target.view === "thread" ? "thread" : target.view === "room" ? "room" : "bot";
  const { icon, tile, tint } = kinds[kind];
  const type = kind === "thread" ? gt("Thread") : kind === "room" ? gt("Bot room") : "OpenClaw";
  const title = props.label || agent?.name || type;
  const source = agent?.name && agent.name !== title ? agent.name : type;
  return (
    <Menu
      shouldOpenOnLongPress
      title={title}
      actions={props.menu.actions.map(({ id, title, disabled }) => ({
        id,
        title,
        attributes: { disabled },
      }))}
      onPressAction={({ nativeEvent }) => props.onAction(nativeEvent.event)}
    >
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[title, source, host].filter(Boolean).join(", ")}
        onPress={props.onPress}
        className="my-1 min-h-17 w-full max-w-96 flex-row items-center gap-3 rounded-xl border border-border bg-card p-3 active:bg-subtle-strong"
      >
        <View className={cn("size-10 shrink-0 items-center justify-center rounded-xl", tile)}>
          <SymbolView name={icon} size={20} tintColorClassName={tint} type="monochrome" />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <AppText numberOfLines={2} className="font-t3-semibold text-sm text-foreground">
            {title}
          </AppText>
          <View className="flex-row items-center gap-1.5">
            <AppText numberOfLines={1} className="max-w-[48%] text-xs text-foreground-muted">
              {source}
            </AppText>
            {host ? (
              <>
                <AppText className="text-xs text-foreground-muted">·</AppText>
                <EnvironmentMachineSymbol
                  kind={resolveEnvironmentMachineKind(presentation?.serverConfig ?? null)}
                  size={13}
                  tintColorClassName="accent-foreground-muted"
                />
                <AppText
                  className="min-w-0 flex-1 text-xs text-foreground-muted"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {host}
                </AppText>
              </>
            ) : null}
          </View>
        </View>
        <SymbolView
          name="chevron.right"
          size={14}
          tintColorClassName="accent-foreground-muted"
          type="monochrome"
        />
      </Pressable>
    </Menu>
  );
}

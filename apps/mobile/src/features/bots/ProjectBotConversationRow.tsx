import {
  collaborationRoomRunning,
  sidebarBotSessionStatus,
} from "@t3tools/client-runtime/collaboration";
import type { CollaborationRoom } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View, useWindowDimensions } from "react-native";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { useRef, useState, type ComponentProps } from "react";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { RowPressable } from "../../components/ui/RowPressable";
import type { HomeBotConversationListItem } from "../home/homeProjectFolders";
import { useOpenClawNavigation } from "./openclaw/controls";
import { OpenClawAgentAvatar } from "./openclaw/OpenClawAgentAvatar";
import { resolveSidebarSessionFrame } from "@t3tools/client-runtime/state/sidebar-presentation";
import { resolveSettledThreadTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { cn } from "../../lib/cn";
import { relativeTime } from "../../lib/time";
import { useThreadListV2RowAppearance } from "../threads/useThreadListV2RowAppearance";
import { useSwipeRowDormant } from "../home/swipe-row-activation";
import { ThreadSwipeable } from "../home/thread-swipe-actions";
import { Menu } from "../../components/ui/Menu";
import { SidebarSessionFrame } from "../threads/SidebarSessionFrame";
import { selectedThreadRowColors } from "../threads/thread-list-v2-row-appearance";

export interface MobileCollaborationRoomDisclosure {
  readonly room: CollaborationRoom;
  readonly collapsed: boolean;
  readonly onToggle: () => void;
  readonly onOpen: () => void;
}

export function MobileCollaborationRoomAccessory({
  room,
  collapsed,
  onToggle,
  onOpen,
}: MobileCollaborationRoomDisclosure) {
  const gt = useGT();
  return (
    <View className="flex-row items-center">
      {collapsed && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Open {title}", { title: room.title })}
          onPress={onOpen}
          className="relative min-h-[44px] min-w-[44px] flex-row items-center justify-center"
        >
          {room.members.slice(0, 3).map((member, index) => (
            <View key={member.id} style={{ marginLeft: index === 0 ? 0 : -5 }}>
              <SymbolView name="robot" size={13} tintColorClassName="accent-foreground-muted" />
            </View>
          ))}
          {collaborationRoomRunning(room) && (
            <View className="absolute right-0 top-2 size-1.5 rounded-full bg-info" />
          )}
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={collapsed ? gt("Expand bot room") : gt("Collapse bot room")}
        accessibilityState={{ expanded: !collapsed }}
        onPress={onToggle}
        className="min-h-[44px] min-w-[44px] items-center justify-center"
      >
        <SymbolView
          name={collapsed ? "chevron.right" : "chevron.down"}
          size={11}
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
    </View>
  );
}

type BotRowProps = {
  readonly item: HomeBotConversationListItem;
  readonly pane: "screen" | "sidebar";
  readonly fullSwipeWidth?: number | undefined;
  readonly onSwipeableWillOpen?: ComponentProps<typeof ThreadSwipeable>["onSwipeableWillOpen"];
  readonly onSwipeableClose?: ComponentProps<typeof ThreadSwipeable>["onSwipeableClose"];
  readonly simultaneousSwipeGesture?: ComponentProps<typeof ThreadSwipeable>["simultaneousWith"];
};

export function ProjectBotConversationRow(props: BotRowProps) {
  const { item } = props;
  return item.type === "v2-bot-direct" ? (
    <ProjectBotDirectRow {...props} item={item} />
  ) : (
    <ProjectBotRoomRow item={item} />
  );
}

function ProjectBotRoomRow({
  item,
}: {
  readonly item: Extract<HomeBotConversationListItem, { type: "v2-bot-room" }>;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(item.environmentId);
  const room = item.room;
  const running = collaborationRoomRunning(room);
  return (
    <View
      className={
        item.parentThreadKey ? "flex-row items-center pl-12" : "flex-row items-center pl-8"
      }
    >
      <RowPressable
        className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 rounded-lg px-2 android:min-h-[48px]"
        onPress={() => go({ view: "room", roomId: room.id, title: room.title })}
      >
        <SymbolView
          name="bubble.left.and.bubble.right"
          size={14}
          tintColorClassName="accent-foreground-muted"
        />
        <AppText numberOfLines={1} className="min-w-0 flex-1 text-sm">
          {room.title}
        </AppText>
        {running && <AppText className="text-xs text-info-foreground">{gt("Running")}</AppText>}
      </RowPressable>
    </View>
  );
}

function ProjectBotDirectRow({
  item,
  pane,
  fullSwipeWidth,
  onSwipeableWillOpen,
  onSwipeableClose,
  simultaneousSwipeGesture,
}: Omit<BotRowProps, "item"> & {
  readonly item: Extract<HomeBotConversationListItem, { type: "v2-bot-direct" }>;
}) {
  const { row, selected } = item;
  const { session } = row;
  const gt = useGT();
  const m = useMessages();
  const { width } = useWindowDimensions();
  const navigation = useNavigation();
  const go = useOpenClawNavigation(item.environmentId);
  const dormant = useSwipeRowDormant(item.key);
  const { theme, rowAppearance: appearance } = useThreadListV2RowAppearance(
    pane === "sidebar",
    selected,
  );
  const command = serverEnvironment.openClawProjectSessionSettle;
  const allowed = useAtomValue(command.permissionAtom(item.environmentId));
  const execute = useAtomCommand(command);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const settled = item.section === "settled";
  const canTriage = allowed && session.sidebar !== undefined;
  const triage = async () => {
    if (inFlight.current || !canTriage) return;
    inFlight.current = true;
    setBusy(true);
    const result = await execute({
      environmentId: item.environmentId,
      input: {
        bindingId: session.bindingId,
        agentId: session.agentId,
        sessionKey: session.sessionKey,
        settled: !settled,
      },
    });
    inFlight.current = false;
    setBusy(false);
    const state = navigation.getState();
    const current = state?.routes[state.index];
    if (
      result._tag === "Success" &&
      !settled &&
      current?.name === "OpenClawWorkspace" &&
      current.params &&
      "sessionKey" in current.params &&
      current.params.sessionKey === session.sessionKey &&
      "environmentId" in current.params &&
      current.params.environmentId === session.environmentId &&
      navigation.canGoBack()
    )
      navigation.goBack();
  };
  const open = () =>
    go({
      view: "chat",
      bindingId: session.bindingId,
      agentId: session.agentId,
      sessionKey: session.sessionKey,
      title: session.title,
    });
  const status = sidebarBotSessionStatus(session);
  const unread = session.activity === "unread";
  const frame = settled ? undefined : resolveSidebarSessionFrame({ status, unread, woke: false });
  const indicator =
    status === "working"
      ? {
          label: gt("Working", { $context: "thread status" }),
          icon: "circle.dashed" as const,
          color: "text-adaptive-sky-600-400",
          tint: "accent-adaptive-sky-600-400",
        }
      : status === "input"
        ? {
            label: gt("Input", { $context: "thread status, waiting for user input" }),
            icon: "questionmark.bubble" as const,
            color: "text-adaptive-indigo-600-300",
            tint: "accent-adaptive-indigo-600-300",
          }
        : status === "failed"
          ? {
              label: gt("Failed", { $context: "thread status" }),
              icon: "exclamationmark.circle" as const,
              color: "text-danger-foreground",
              tint: "accent-danger-foreground",
            }
          : unread
            ? {
                label: gt("Done", { $context: "thread status, turn finished" }),
                icon: "checkmark.circle" as const,
                color: "text-success-foreground",
                tint: "accent-success-foreground",
              }
            : null;
  const foreground = selected
    ? selectedThreadRowColors.foregroundClassName
    : appearance.foregroundClassName;
  const muted = selected
    ? selectedThreadRowColors.mutedForegroundClassName
    : appearance.mutedForegroundClassName;
  const label = settled
    ? gt("Un-settle", { $context: "verb, thread action" })
    : gt("Settle", { $context: "verb, thread action" });
  const action = {
    accessibilityLabel: settled
      ? gt("Un-settle {title}", { title: session.title })
      : gt("Settle {title}", { title: session.title }),
    icon: settled ? ("arrow.uturn.backward" as const) : ("checkmark" as const),
    label,
    onPress: () => void triage(),
  };
  const rowContent = (close: () => void) => (
    <RowPressable
      interactionClassName={appearance.interactionClassName}
      interactionOpacity={appearance.interactionOpacity}
      className={cn("rounded-lg", appearance.className)}
      accessibilityRole="button"
      accessibilityLabel={[
        session.title,
        session.agentName ?? session.agentId,
        !settled ? indicator?.label : undefined,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityState={{ selected }}
      accessibilityHint={
        canTriage
          ? settled
            ? gt("Opens the thread. Swipe left to un-settle.")
            : gt("Opens the thread. Swipe left to settle.")
          : undefined
      }
      accessibilityActions={canTriage ? [{ name: "triage", label }] : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "triage") void triage();
      }}
      onPress={() => {
        close();
        open();
      }}
      style={{
        ...appearance.style,
        borderRadius: 8,
        marginHorizontal: 5,
        marginVertical: frame ? 3 : 0,
        ...(selected ? { backgroundColor: theme["--color-thread-selected"] } : {}),
      }}
      testID="sidebar-session-row"
    >
      {frame && <SidebarSessionFrame kind={frame} active={!dormant} />}
      <View
        className={cn(
          "min-h-10 flex-row items-center gap-2 px-2 py-1.5",
          item.projectFolderKey && "pl-8",
        )}
      >
        <OpenClawAgentAvatar avatar={session.avatar} />
        <AppText
          className={cn("min-w-0 flex-1 text-sm", foreground, selected && "font-t3-medium")}
          numberOfLines={1}
        >
          {session.title}
        </AppText>
        {!settled && indicator ? (
          <View className="shrink-0 flex-row items-center gap-1">
            <SymbolView
              name={indicator.icon}
              size={12}
              tintColorClassName={indicator.tint}
              type="monochrome"
            />
            <AppText className={cn("text-xs font-t3-medium", indicator.color)}>
              {indicator.label}
            </AppText>
          </View>
        ) : (
          <AppText className={cn("text-xs tabular-nums", muted)}>
            {!settled && session.status === "unavailable"
              ? gt("Unavailable")
              : relativeTime(
                  settled ? (resolveSettledThreadTimestamp(row) ?? row.createdAt) : row.updatedAt,
                  undefined,
                  m,
                )}
          </AppText>
        )}
      </View>
    </RowPressable>
  );
  if (!canTriage)
    return <View style={appearance.swipeContainerStyle}>{rowContent(() => undefined)}</View>;
  return (
    <View collapsable={false}>
      <ThreadSwipeable
        dormant={dormant}
        enabled={!busy}
        threadKey={item.key}
        backgroundColor={appearance.swipeBackgroundColor}
        compactActions={settled}
        containerStyle={appearance.swipeContainerStyle}
        enableTrackpadSwipe
        fullSwipeAction="primary"
        fullSwipeWidth={fullSwipeWidth ?? width - 32}
        listAnimatesLayout
        onDelete={() => undefined}
        onSwipeableClose={onSwipeableClose}
        onSwipeableWillOpen={onSwipeableWillOpen}
        primaryAction={action}
        secondaryAction={null}
        resetKey={`${item.key}:${item.section}:${row.settledAt}:${row.unsettledAt}`}
        simultaneousWith={simultaneousSwipeGesture}
        threadTitle={session.title}
      >
        {(close) => (
          <Menu
            accessibilityLabel={session.title}
            actions={[
              {
                id: "triage",
                title: label,
                image: action.icon,
                attributes: busy ? { disabled: true } : undefined,
              },
            ]}
            onPressAction={() => void triage()}
            shouldOpenOnLongPress
          >
            {rowContent(close)}
          </Menu>
        )}
      </ThreadSwipeable>
    </View>
  );
}

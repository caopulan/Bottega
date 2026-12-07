import {
  collaborationRoomRunning,
  openClawProjectSessionRunning,
} from "@t3tools/client-runtime/collaboration";
import type { CollaborationRoom } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { RowPressable } from "../../components/ui/RowPressable";
import type { HomeBotConversationListItem } from "../home/homeProjectFolders";
import { useOpenClawNavigation } from "./openclaw/controls";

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

export function ProjectBotConversationRow({
  item,
}: {
  readonly item: HomeBotConversationListItem;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(item.environmentId);
  if (item.type === "v2-bot-room") {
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
  const session = item.session;
  const status = openClawProjectSessionRunning(session)
    ? { label: gt("Running"), color: "text-info-foreground" }
    : session.status === "needs_you"
      ? { label: gt("Needs you"), color: "text-warning-foreground" }
      : session.status === "failed"
        ? { label: gt("Failed"), color: "text-destructive" }
        : session.activity === "unread"
          ? { label: gt("New message"), color: "text-info-foreground" }
          : session.status === "unavailable"
            ? { label: gt("Unavailable"), color: "text-foreground-muted" }
            : null;
  return (
    <View className="pl-9">
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={[session.title, status?.label].filter(Boolean).join(", ")}
        className="min-h-[44px] min-w-0 flex-row items-center gap-2 rounded-lg px-2 android:min-h-[48px]"
        onPress={() =>
          go({
            view: "chat",
            bindingId: session.bindingId,
            agentId: session.agentId,
            sessionKey: session.sessionKey,
            title: session.title,
          })
        }
      >
        <SymbolView name="robot" size={14} tintColorClassName="accent-foreground-muted" />
        <AppText numberOfLines={1} className="min-w-0 flex-1 text-sm">
          {session.title}
        </AppText>
        {status && <AppText className={`text-xs ${status.color}`}>{status.label}</AppText>}
      </RowPressable>
    </View>
  );
}

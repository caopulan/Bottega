import type { SidebarBotAvatar } from "@renaissancemind/client-runtime/collaboration";
import { View } from "react-native";
import { OpenClawAgentAvatar } from "./openclaw/OpenClawAgentAvatar";

export function BotSessionAvatars({
  avatars,
  size = 16,
}: {
  readonly avatars: readonly SidebarBotAvatar[];
  readonly size?: number;
}) {
  return (
    <View className="shrink-0 flex-row items-center">
      {avatars.length ? (
        avatars.slice(0, 3).map((entry, index) => (
          <View key={entry.id} style={{ marginLeft: index === 0 ? 0 : -5 }}>
            <OpenClawAgentAvatar
              avatar={entry.avatar}
              name={entry.name}
              identity={entry.agentId}
              size={size}
            />
          </View>
        ))
      ) : (
        <OpenClawAgentAvatar size={size} />
      )}
    </View>
  );
}

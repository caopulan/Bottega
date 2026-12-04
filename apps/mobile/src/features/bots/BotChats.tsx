import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View, Pressable } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { serverEnvironment } from "../../state/server";
import { uuidv4 } from "../../lib/uuid";
export function BotChats({
  env,
  botId,
  activeThread,
}: {
  env: EnvironmentId;
  botId: string;
  activeThread?: string | undefined;
}) {
  const gt = useGT(),
    nav = useNavigation(),
    [offset, setOffset] = useState(0),
    [pending, setPending] = useState(false),
    [retry, setRetry] = useState(""),
    [err, setErr] = useState("");
  const q = useEnvironmentQuery(
    serverEnvironment.botChats({ environmentId: env, input: { botId, offset, limit: 12 } }),
  );
  const create = useAtomCommand(serverEnvironment.botChatCreate),
    can = useAtomValue(serverEnvironment.botChatCreate.permissionAtom(env));
  const open = (thread: ThreadId) =>
    nav.dispatch(StackActions.push("Thread", { environmentId: env, threadId: thread, botId }));
  const start = async () => {
    if (pending) return;
    setPending(true);
    setErr("");
    const requestId = retry || uuidv4();
    setRetry(requestId);
    const result = await create({ environmentId: env, input: { botId, requestId } });
    setPending(false);
    if (result._tag === "Failure") {
      setErr(String(squashAtomCommandFailure(result)));
      return;
    }
    setRetry("");
    open(result.value);
  };
  return (
    <View className="ml-4 gap-0.5 border-l border-border pl-2">
      {q.data?.chats.map((chat) => (
        <Pressable
          key={chat.threadId}
          accessibilityRole="button"
          accessibilityState={{ selected: activeThread === chat.threadId }}
          className="min-h-10 flex-row items-center gap-2 rounded-lg px-2 active:bg-subtle"
          onPress={() => open(chat.threadId)}
        >
          <SymbolView
            name={chat.kind === "home" ? "house" : chat.kind === "work" ? "folder" : "text.bubble"}
            size={14}
            tintColorClassName="accent-icon-muted"
          />
          <Text numberOfLines={1} className="flex-1 text-sm">
            {chat.kind === "home" ? gt("Home chat") : chat.title}
          </Text>
        </Pressable>
      ))}
      <View className="flex-row flex-wrap gap-1">
        {can && (
          <Button
            size="compact"
            label={gt("New bot chat")}
            disabled={pending}
            onPress={() => void start()}
          />
        )}
        {!!offset && (
          <Button
            size="compact"
            label={gt("Newer chats")}
            onPress={() => setOffset(Math.max(0, offset - 12))}
          />
        )}
        {q.data?.hasMore && (
          <Button size="compact" label={gt("Older chats")} onPress={() => setOffset(offset + 12)} />
        )}
      </View>
      {(err || q.error) && <Text accessibilityLiveRegion="polite">{err || q.error}</Text>}
    </View>
  );
}

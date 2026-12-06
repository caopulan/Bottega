import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useOpenClawNavigation } from "./controls";

export function OpenClawSourceCards({ env, threadId }: { env: EnvironmentId; threadId: ThreadId }) {
  const gt = useGT(),
    go = useOpenClawNavigation(env);
  const [expanded, setExpanded] = useState(false);
  const q = useEnvironmentQuery(
    serverEnvironment.openClawSource({ environmentId: env, input: { threadId } }),
  );
  const items = q.data?.items;
  if (!items?.length) return null;
  const status = {
    pending: gt("Queued"),
    running: gt("Running"),
    needs_you: gt("Needs you"),
    done: gt("Completed"),
    stopped: gt("Stopped"),
    failed: gt("Failed"),
    unavailable: gt("Unavailable"),
  };
  return (
    <View className="gap-1 pb-1">
      <ScrollView className="max-h-40" keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {(expanded ? items : items.slice(0, 1)).map((i) => (
          <Pressable
            key={i.id}
            accessibilityRole="button"
            className="min-h-[44px] android:min-h-[48px] justify-center rounded-lg bg-subtle px-3 py-1.5"
            onPress={() =>
              go({
                view: "chat",
                bindingId: i.bindingId,
                agentId: i.agentId,
                sessionKey: i.sessionKey,
                title: i.title,
              })
            }
          >
            <AppText numberOfLines={1} className="font-t3-medium text-sm">
              {i.title}
            </AppText>
            <AppText numberOfLines={2} className="text-xs text-foreground-muted">
              {["OpenClaw", status[i.status], i.preview].filter(Boolean).join(" · ")}
            </AppText>
          </Pressable>
        ))}
      </ScrollView>
      {items.length > 1 && (
        <Button
          tone="text"
          label={
            expanded ? gt("Show less") : gt("All {count} assignments", { count: items.length })
          }
          onPress={() => setExpanded(!expanded)}
        />
      )}
    </View>
  );
}

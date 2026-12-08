import { openClawWorkStatusText } from "@renaissancemind/client-runtime/botWork";
import { useEnvironmentScope } from "../../../state/session";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationReadScope,
  offersOpenClawBots,
  type EnvironmentId,
  type ThreadId,
} from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View, ScrollView } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Button } from "../../../components/ui/Button";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useOpenClawNavigation } from "./controls";

export function OpenClawProjectReceipts({
  env,
  threadId,
}: {
  env: EnvironmentId;
  threadId: ThreadId;
}) {
  const m = useMessages();
  const gt = useGT(),
    open = useOpenClawNavigation(env);
  const configured = offersOpenClawBots(useAtomValue(serverEnvironment.configValueAtom(env)));
  const canRead = useEnvironmentScope(env, AuthOrchestrationReadScope);
  const feed = useEnvironmentQuery(
    configured && canRead
      ? serverEnvironment.openClawSource({ environmentId: env, input: { threadId } })
      : null,
  );
  const [expanded, setExpanded] = useState(false);
  const items = feed.data?.items ?? [];
  if (!items.length) return null;
  return (
    <View className="min-w-0 px-2 pb-1">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        className="max-h-32 grow-0 rounded-lg border border-border"
      >
        {(expanded ? items : items.slice(0, 1)).map((item) => (
          <RowPressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={[
              gt("Open bot"),
              item.agentId,
              item.title,
              m(openClawWorkStatusText[item.status]),
              item.preview,
            ]
              .filter(Boolean)
              .join(" · ")}
            onPress={() =>
              open({
                view: "chat",
                bindingId: item.bindingId,
                agentId: item.agentId,
                sessionKey: item.sessionKey,
                title: item.title,
              })
            }
            className="min-h-11 flex-row items-center gap-2 px-3 py-1.5"
          >
            <View className="min-w-0 flex-1">
              <AppText numberOfLines={1} className="text-sm font-t3-medium">
                {item.agentId} · {item.title}
              </AppText>
              {item.preview ? (
                <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                  {item.preview}
                </AppText>
              ) : null}
            </View>
            <AppText numberOfLines={1} className="text-xs text-foreground-muted">
              {m(openClawWorkStatusText[item.status])}
            </AppText>
            <SymbolView
              name="arrow.up.right"
              size={14}
              tintColorClassName="accent-foreground-muted"
            />
          </RowPressable>
        ))}
      </ScrollView>
      {items.length > 1 && (
        <Button
          size="compact"
          tone="text"
          label={expanded ? gt("Show fewer") : gt("Show more")}
          onPress={() => setExpanded(!expanded)}
        />
      )}
    </View>
  );
}

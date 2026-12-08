import { useAtomValue } from "@effect/atom-react";
import { openClawWorkStatusText } from "@renaissancemind/client-runtime/botWork";
import {
  AuthOrchestrationReadScope,
  offersOpenClawBots,
  type EnvironmentId,
  type ThreadId,
} from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useEnvironmentScope } from "../../../state/session";
import { useOpenClawNavigation } from "./controls";

export function OpenClawProjectReceipts({
  env,
  threadId,
}: {
  env: EnvironmentId;
  threadId: ThreadId;
}) {
  const m = useMessages();
  const gt = useGT();
  const open = useOpenClawNavigation(env);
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
  const shown = expanded ? items : items.slice(0, 1);

  return (
    <View className="min-w-0 px-2 pb-1.5">
      <View className="overflow-hidden rounded-2xl border border-border-subtle bg-grouped-card">
        <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled className="max-h-36">
          {shown.map((item, index) => (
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
              className={cn(
                "min-h-11 flex-row items-center gap-2.5 px-3.5 py-2",
                (index < shown.length - 1 || items.length > 1) && "border-b border-border-subtle",
              )}
            >
              <SymbolView
                name="robot"
                size={15}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
              <View className="min-w-0 flex-1">
                <AppText numberOfLines={1} className="font-t3-medium text-sm text-foreground">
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
                size={13}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            </RowPressable>
          ))}
        </ScrollView>
        {items.length > 1 && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            className="min-h-9 flex-row items-center justify-center gap-1 px-3 py-1.5 active:bg-subtle"
            onPress={() => setExpanded(!expanded)}
          >
            <AppText className="font-t3-medium text-xs text-foreground-muted">
              {expanded ? gt("Show fewer") : gt("Show more")}
            </AppText>
            <SymbolView
              name={expanded ? "chevron.up" : "chevron.down"}
              size={11}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
          </Pressable>
        )}
      </View>
    </View>
  );
}

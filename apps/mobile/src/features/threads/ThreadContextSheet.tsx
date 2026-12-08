import {
  activeThreadContext,
  CONTEXT_SOURCE_NOTE,
  presentContextDetails,
} from "@renaissancemind/client-runtime/state/context-details";
import { resolvePendingHandoff } from "@renaissancemind/client-runtime/handoff";
import type { ThreadStructure } from "@renaissancemind/client-runtime/state/models";
import type { ModelSelection, ScopedThreadRef, ServerProvider } from "@renaissancemind/contracts";
import { T, useGT, useLocale, useMessages } from "gt-react-native";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { ThreadContextHistory } from "./ThreadContextHistory";
import { useState } from "react";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";

export function ThreadContextSheet(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projection: ThreadStructure | null;
  readonly selection: ModelSelection | null;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly supportsSources: boolean;
  readonly supportsExplorer: boolean;
  readonly onClose: () => void;
}) {
  const [overview, setOverview] = useState(false);
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const context = activeThreadContext(props.projection);
  const nextProvider =
    resolvePendingHandoff(props.projection, props.selection, props.providers)?.to.instanceId ??
    null;
  const providerThreadId = context.thread?.id;
  const query = useEnvironmentQuery(
    (overview || !props.supportsExplorer) && props.supportsSources && providerThreadId !== undefined
      ? orchestrationEnvironment.contextSources({
          environmentId: props.threadRef.environmentId,
          input: {
            threadId: props.threadRef.threadId,
            providerThreadId,
            revision: context.revision,
          },
        })
      : null,
  );
  const detail = presentContextDetails(
    context,
    props.providers,
    nextProvider,
    query.data,
    locale,
    m,
  );
  return (
    <View className="flex-1 bg-sheet">
      <SheetHeader presentation="inline" title={gt("Context window")} onClose={props.onClose} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-4 px-5 pt-3"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) }}
      >
        <View className="gap-1">
          <Text className="text-sm text-foreground-secondary">{detail.owner}</Text>
          <Text className="font-t3-medium text-lg text-foreground">{detail.total}</Text>
          {detail.percentage !== null && (
            <Text className="text-xs text-foreground-secondary">
              {gt("{used}% used", { used: Math.round(detail.percentage) })}
            </Text>
          )}
        </View>
        {props.supportsExplorer && (
          <View className="flex-row gap-2">
            <Button
              label={gt("Context browser")}
              size="compact"
              tone={overview ? "secondary" : "primary"}
              onPress={() => setOverview(false)}
            />
            <Button
              label={gt("Usage breakdown")}
              size="compact"
              tone={overview ? "primary" : "secondary"}
              onPress={() => setOverview(true)}
            />
          </View>
        )}
        {props.supportsExplorer && !overview ? (
          <ThreadContextHistory
            threadRef={props.threadRef}
            revision={context.revision}
            progress={context.traceRevision}
          />
        ) : (
          <>
            {detail.usageRows.length > 0 && (
              <View className="gap-1">
                {detail.usageRows.map((row) => (
                  <View key={row.label} className="flex-row items-baseline justify-between">
                    <Text
                      className={
                        row.subset
                          ? "ps-4 text-xs text-foreground-secondary"
                          : "text-sm text-foreground"
                      }
                    >
                      {row.label}
                    </Text>
                    <Text className="text-sm text-foreground-secondary">{row.value}</Text>
                  </View>
                ))}
              </View>
            )}
            <View className="gap-2 border-t border-border pt-3">
              <Text className="font-t3-medium text-sm text-foreground">
                <T>Saved content in this session</T>
              </Text>
              {query.error ? (
                <Text className="text-sm text-danger-foreground">{query.error}</Text>
              ) : !props.supportsSources ? (
                <Text className="text-sm text-foreground-secondary">
                  <T>Update the environment server to see content estimates.</T>
                </Text>
              ) : query.isPending && !query.data ? (
                <Text>
                  <T>Loading…</T>
                </Text>
              ) : detail.rows.length === 0 ? (
                <Text className="text-sm text-foreground-secondary">
                  <T>No saved content to measure yet.</T>
                </Text>
              ) : (
                <>
                  {detail.rows.map((row) => (
                    <View key={row.label} className="flex-row items-baseline justify-between gap-2">
                      <View className="min-w-0 flex-1">
                        <Text className="text-sm text-foreground">{row.label}</Text>
                        <Text className="text-xs text-foreground-secondary">{row.count}</Text>
                      </View>
                      <Text className="text-sm text-foreground-secondary">
                        {row.tokens ?? gt("Unmeasured")}
                      </Text>
                    </View>
                  ))}
                  <Text className="text-xs text-foreground-secondary">
                    {m(CONTEXT_SOURCE_NOTE)}
                  </Text>
                </>
              )}
            </View>
            {detail.handoff && (
              <Text className="text-sm text-foreground-secondary">{detail.handoff}</Text>
            )}
            {props.supportsSources && providerThreadId !== undefined && (
              <Button
                label={gt("Refresh")}
                tone="secondary"
                disabled={query.isPending}
                onPress={query.refresh}
              />
            )}
          </>
        )}
        {detail.switchNotice && (
          <Text className="text-sm text-foreground">{detail.switchNotice}</Text>
        )}
      </ScrollView>
    </View>
  );
}

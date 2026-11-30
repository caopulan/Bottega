import { useAtomValue } from "@effect/atom-react";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts";
import { collectUsageLimitCards } from "@t3tools/shared/usageLimits";
import { useEffect, useEffectEvent } from "react";
import { Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { AppText as Text } from "../../components/ui/AppText";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useNowMinuteMs } from "../../lib/clock";
import { WindowRow } from "../usage/UsageLimitsSection";
import { usageProviderKind, useProviderColors } from "../usage/usageProviders";

export function BotWeeklyUsage({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const selected = new Map([...presentations].filter(([candidate]) => candidate === environmentId));
  const now = useNowMinuteMs();
  const rows = collectUsageLimitCards(selected, now).flatMap((card) => {
    const window = card.windows.find((candidate) => candidate.kind === "weekly");
    return window ? [{ card, window }] : [];
  });
  const navigation = useNavigation();
  const colors = useProviderColors();
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const refresh = useEffectEvent((id: EnvironmentId) => {
    void refreshUsageLimits(id, () => refreshProviders({ environmentId: id, input: {} }), true);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh quotas when the selected environment changes.
  useEffect(() => refresh(environmentId), [environmentId]);
  if (rows.length === 0) return null;
  return (
    <View className="gap-2">
      {rows.map(({ card, window }) => {
        const account = card.account;
        const color =
          normalizeProviderAccentColor(account.accentColor) ??
          colors[usageProviderKind(account.driver) ?? "codex"];
        return (
          <Pressable
            key={account.key}
            accessibilityRole="button"
            accessibilityLabel={`${card.label}, ${window.label}`}
            className="gap-2 rounded-xl border border-border-subtle bg-grouped-card p-3 active:opacity-70"
            onPress={() =>
              navigation.navigate("SettingsUsageAccount", {
                accountKey: account.key,
                windowId: window.id,
                windowKind: window.kind,
                environmentIds: [environmentId],
              })
            }
          >
            <View className="min-w-0">
              <Text className="text-sm font-t3-semibold text-foreground">{card.label}</Text>
              {card.subtitle ? (
                <Text numberOfLines={1} className="text-xs text-foreground-muted">
                  {card.subtitle}
                </Text>
              ) : null}
            </View>
            <WindowRow window={window} color={color} now={now} compact />
          </Pressable>
        );
      })}
    </View>
  );
}

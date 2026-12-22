import { useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId } from "@renaissancemind/contracts";
import { normalizeProviderAccentColor } from "@renaissancemind/client-runtime/state/provider-instance-display";
import {
  collectUsageLimitCards,
  formatCreditAmount,
  paceRemainingPercent,
  parseCreditBalance,
  remainingPercent,
  type UsageLimitCard,
} from "@renaissancemind/shared/usageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  usageWindowDetails,
} from "@renaissancemind/shared/usageLimitsCopy";
import { T, useGT, useMessages, Var } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useNowMinuteMs } from "../../lib/clock";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ProviderIcon } from "../../components/ProviderIcon";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { environmentPresentations } from "../../state/presentation";
import { refillLabel, ResetCredits, WindowRow } from "./UsageLimitsSection";
import { usageProviderKind, useProviderColors } from "./usageProviders";

export function UsageLimitsSection({
  now,
  failedLabels,
  selectedEnvironmentIds,
  wide = false,
}: {
  readonly now: number;
  readonly failedLabels: readonly string[];
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly wide?: boolean;
}) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const selected =
    selectedEnvironmentIds === null
      ? presentations
      : new Map([...presentations].filter(([id]) => selectedEnvironmentIds.has(id)));
  const cards = collectUsageLimitCards(selected, now);
  const navigation = useNavigation();
  const m = useMessages();
  const notices = collectLimitNotices(selected, m);
  const externalLinks = collectExternalUsageLinks(selected, m);
  const colors = useProviderColors();
  const gt = useGT();
  return (
    <View className="gap-6">
      {cards.length === 0 &&
      notices.length === 0 &&
      failedLabels.length === 0 &&
      externalLinks.length === 0 ? (
        <Text className="py-12 text-center text-base text-foreground-muted">
          {selected.size === 0
            ? gt("Select an environment to see limits.")
            : gt("No provider on the selected environments reports subscription limits.")}
        </Text>
      ) : null}
      <View className={wide ? "flex-row flex-wrap items-start gap-3" : "gap-3"}>
        {cards.map(({ account, label, subtitle, windows }) => {
          const color =
            normalizeProviderAccentColor(account.accentColor) ??
            colors[usageProviderKind(account.driver) ?? "codex"];
          const credits = account.limits.resetCredits?.availableCount ?? 0;
          const creditBalance =
            account.driver === "codex" ? parseCreditBalance(account.limits.credits) : null;
          return (
            <View
              key={account.key}
              className={
                wide
                  ? "w-[48%] rounded-xl border border-border-subtle bg-grouped-card p-3"
                  : "rounded-xl border border-border-subtle bg-grouped-card p-3"
              }
            >
              <View className="mb-1 flex-row items-center gap-2">
                {account.driver === "http" ? (
                  <SymbolView
                    name="chart.bar.xaxis"
                    size={18}
                    tintColorClassName="accent-foreground"
                  />
                ) : (
                  <ProviderIcon provider={account.driver} iconUrl={account.iconUrl} size={18} />
                )}
                <View className="min-w-0 flex-1">
                  <Text accessibilityRole="header" className="text-sm font-t3-bold text-foreground">
                    {label}
                  </Text>
                  {subtitle ? (
                    <Text numberOfLines={1} className="text-xs text-foreground-muted">
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
                {credits ? (
                  <Text className="text-xs tabular-nums text-foreground-muted">
                    {gt(
                      "{count, plural, one {{count} reset credit banked} other {{count} reset credits banked}}",
                      { count: credits },
                    )}
                  </Text>
                ) : null}
              </View>
              {windows.map((window) => {
                const title = usageWindowDetails(account.driver, window, m).label;
                return (
                  <Pressable
                    key={`${window.kind}:${window.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}, ${title}, ${gt("{remaining}% left", { remaining: remainingPercent(window) })}`}
                    className="min-h-11 justify-center"
                    onPress={() =>
                      navigation.navigate("SettingsUsageAccount", {
                        accountKey: account.key,
                        windowId: window.id,
                        windowKind: window.kind,
                        environmentIds:
                          selectedEnvironmentIds === null ? null : [...selectedEnvironmentIds],
                      })
                    }
                  >
                    <WindowRow
                      window={{ ...window, label: title }}
                      color={color}
                      now={now}
                      compact
                    />
                  </Pressable>
                );
              })}
              {creditBalance ? (
                <View className="mt-1 flex-row items-center justify-between gap-2">
                  <Text className="text-xs text-foreground-muted">
                    {gt("Credits", { $context: "remaining Codex credits balance" })}
                  </Text>
                  <Text className="text-xs font-t3-medium tabular-nums text-foreground">
                    {creditBalance.kind === "unlimited"
                      ? gt("Unlimited", { $context: "unlimited Codex credit balance" })
                      : formatCreditAmount(creditBalance.amount)}
                  </Text>
                </View>
              ) : null}
              {account.limits.zeroSpendCap ? (
                <Text className="text-xs text-foreground-muted">{gt("$0 cap")}</Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {externalLinks.map((link) => (
        <View key={link.key} className="gap-3 rounded-xl border border-border-subtle p-4">
          <Text className="text-base font-t3-medium text-foreground">{link.label}</Text>
          <Text className="text-xs text-foreground-muted">{link.accounts.join(", ")}</Text>
          {link.message ? (
            <Text className="text-sm text-foreground-muted">{link.message}</Text>
          ) : null}
          <Pressable
            accessibilityRole="link"
            className="min-h-11 justify-center"
            onPress={() => void tryOpenExternalUrl(link.url)}
          >
            <Text className="text-sm font-t3-medium text-primary">
              <T>Manage usage</T>
            </Text>
          </Pressable>
        </View>
      ))}
      {notices.length > 0 || failedLabels.length > 0 ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="flex-row items-start gap-2 rounded-xl border border-warning-border bg-warning px-3.5 py-3"
        >
          <SymbolView
            name="exclamationmark.triangle"
            size={16}
            tintColorClassName="accent-warning-foreground"
          />
          <View className="min-w-0 flex-1 gap-0.5">
            {notices.map((notice) => (
              <Text key={notice} className="text-sm font-t3-medium text-warning-foreground">
                {notice}
              </Text>
            ))}
            {failedLabels.length > 0 ? (
              <Text className="text-sm font-t3-medium text-warning-foreground">
                <T>
                  <Var>{failedLabels.join(", ")}</Var> could not refresh limits. Showing the last
                  known values.
                </T>
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

type AccountScreenProps = StaticScreenProps<{
  accountKey: string;
  windowId: string;
  windowKind: UsageLimitCard["windows"][number]["kind"];
  environmentIds: readonly string[] | null;
}>;

export function UsageLimitAccountScreen({ route }: AccountScreenProps) {
  const insets = useSafeAreaInsets();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const { accountKey, windowId, windowKind, environmentIds } = route.params;
  const now = useNowMinuteMs();
  const selectedIds =
    environmentIds === null ? null : new Set(environmentIds.map((id) => EnvironmentId.make(id)));
  const selected =
    selectedIds === null
      ? presentations
      : new Map([...presentations].filter(([id]) => selectedIds.has(id)));
  const card = collectUsageLimitCards(selected, now).find(
    (candidate) => candidate.account.key === accountKey,
  );
  const account = card?.account;
  const creditBalance =
    account?.driver === "codex" ? parseCreditBalance(account.limits.credits) : null;
  const window = card?.windows.find(
    (candidate) => candidate.id === windowId && candidate.kind === windowKind,
  );
  const evenPace = window ? paceRemainingPercent(window, now) : null;
  const m = useMessages();
  const [revealed, setRevealed] = useState(false);
  const gt = useGT();
  return (
    <SettingsScreen title={gt("Account", { $context: "screen title" })}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 p-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {!account || !window ? (
          <Text className="text-base text-foreground-muted">
            <T>This account is no longer reporting limits on the selected environments.</T>
          </Text>
        ) : (
          <>
            <View className="gap-2">
              <View className="flex-row items-center gap-2">
                {account.driver === "http" ? (
                  <SymbolView
                    name="chart.bar.xaxis"
                    size={24}
                    tintColorClassName="accent-foreground"
                  />
                ) : (
                  <ProviderIcon provider={account.driver} iconUrl={account.iconUrl} size={24} />
                )}
                <Text className="flex-1 text-xl font-t3-bold text-foreground">{card?.label}</Text>
              </View>
              {account.email ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    revealed ? gt("Hide account email") : gt("Reveal account email")
                  }
                  onPress={() => setRevealed((value) => !value)}
                  className="min-h-[44px] justify-center"
                >
                  <Text className="text-sm text-foreground-muted">
                    {revealed ? account.email : "••••••@••••••"}
                  </Text>
                </Pressable>
              ) : null}
              {account.plan ? (
                <Text selectable className="text-sm text-foreground-muted">
                  {account.plan}
                </Text>
              ) : null}
            </View>
            <View className="gap-3 rounded-[24px] border-continuous bg-grouped-card p-4">
              <Text className="text-sm font-t3-medium text-foreground">
                {usageWindowDetails(account.driver, window, m).label}
              </Text>
              <Text className="text-3xl font-t3-bold tabular-nums text-foreground">
                <T>
                  <Var>{remainingPercent(window)}</Var>% left
                </T>
              </Text>
              {creditBalance ? (
                <Text className="text-sm tabular-nums text-foreground-muted">
                  {creditBalance.kind === "unlimited"
                    ? gt("Credits: Unlimited")
                    : gt("Credits: {amount}", { amount: formatCreditAmount(creditBalance.amount) })}
                </Text>
              ) : null}
              {window.resetsAt ? (
                <Text selectable className="text-sm text-foreground-muted">
                  <T>
                    Resets{" "}
                    <Var>
                      {new Date(window.resetsAt).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </Var>
                  </T>
                </Text>
              ) : null}
              {evenPace !== null ? (
                <Text className="text-sm text-foreground-muted">
                  <T>
                    Even pace: <Var>{evenPace}</Var>% left by now
                  </T>
                </Text>
              ) : null}
              {window.resetsAt && Date.parse(window.resetsAt) > now && window.refillPercent > 0 ? (
                <Text className="text-sm text-foreground-muted">
                  {refillLabel(window, now, Math.round(window.refillPercent), m)}
                </Text>
              ) : null}
              {account.driver === "cursor" ? (
                <Text className="text-sm text-foreground-muted">
                  {usageWindowDetails(account.driver, window, m).description}
                </Text>
              ) : null}
            </View>
            <View className="gap-2 rounded-[24px] border-continuous bg-grouped-card p-4">
              <Text className="text-sm font-t3-medium text-foreground">
                {account.environments.length
                  ? gt("Signed in", {
                      $context: "heading for environments signed in to the account",
                    })
                  : gt("Source", { $context: "heading for where account limits come from" })}
              </Text>
              {account.environments.length ? (
                account.environments.map((environment) => (
                  <Text key={environment.environmentId} className="text-sm text-foreground-muted">
                    {environment.label}
                  </Text>
                ))
              ) : (
                <Text className="text-sm text-foreground-muted">{account.sourceLabel}</Text>
              )}
            </View>
            {account.redeem && account.limits.resetCredits ? (
              <View className="gap-3 rounded-[24px] border-continuous bg-grouped-card p-4">
                <Text className="text-sm font-t3-medium text-foreground">
                  <T>Reset credits</T>
                </Text>
                <ResetCredits
                  key={account.key}
                  environmentId={account.redeem.environmentId}
                  input={account.redeem.input}
                  credits={account.limits.resetCredits}
                  now={now}
                />
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SettingsScreen>
  );
}

import type {
  SidebarStatusGroup,
  SidebarStatusSessionItem,
  SidebarStatusSubKind,
} from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { msg } from "gt-react-native";
import { m, type MessageResolver } from "../i18n/messages";
import type { SubscriptionUsageSnapshot } from "./subscriptionUsageSnapshot";

export interface WorkspaceActivityProps {
  readonly usageUrl: string;
  readonly attentionUrl: string;
  readonly checkedAt: number;
  readonly connected: boolean;
  readonly quotas: ReadonlyArray<{
    readonly name: string;
    readonly colors?: { readonly light: string; readonly dark: string };
    readonly windows: ReadonlyArray<{ readonly label: string; readonly remaining: number }>;
    readonly expiresAt: number;
  }>;
  readonly attentionCount: number;
  readonly attention: ReadonlyArray<{
    readonly title: string;
    readonly project: string;
    readonly status: string;
    readonly url: string;
    readonly failed: boolean;
  }>;
  readonly text: {
    readonly usage: string;
    readonly needsAttention: string;
    readonly noAttention: string;
    readonly stale: string;
    readonly noUsage: string;
    readonly disconnected: string;
  };
}
const statusLabels: Partial<Record<SidebarStatusSubKind, string>> = {
  approval: msg("Approval", { $context: "thread status, waiting for approval" }),
  input: msg("Input", { $context: "thread status, waiting for user input" }),
  request: msg("Request", { $context: "thread status, a guest request is waiting" }),
  limited: msg("Limited", { $context: "thread status, usage limit reached" }),
  woke: msg("Woke", { $context: "thread came back from snooze" }),
  failed: msg("Failed", { $context: "thread status" }),
};
const statusPriority: Partial<Record<SidebarStatusSubKind, number>> = {
  approval: 0,
  input: 1,
  request: 2,
  limited: 3,
  failed: 4,
  woke: 5,
};
const shortText = (value: string, length: number) => Array.from(value).slice(0, length).join("");

/** One ActivityKit payload, bounded for the system's content-state size limit. */
export function buildWorkspaceActivitySnapshot(input: {
  readonly usage: SubscriptionUsageSnapshot;
  readonly groups: ReadonlyArray<SidebarStatusGroup>;
  readonly connected: boolean;
  readonly usageUrl: string;
  readonly homeUrl: string;
  readonly threadUrl: (item: SidebarStatusSessionItem) => string;
  readonly resolve?: MessageResolver;
}): WorkspaceActivityProps {
  const resolve = input.resolve ?? m;
  const attention = input.groups
    .filter((group) => group.kind === "attention" || group.kind === "failed")
    .flatMap((group) => group.items)
    .sort(
      (left, right) =>
        (statusPriority[left.subStatus] ?? 99) - (statusPriority[right.subStatus] ?? 99) ||
        right.activityTimestampMs - left.activityTimestampMs,
    );
  const quotas = input.usage.providers
    .filter((provider) => provider.windows.length > 0)
    .sort(
      (a, b) =>
        Math.min(...a.windows.map((w) => w.remaining)) -
        Math.min(...b.windows.map((w) => w.remaining)),
    )
    .slice(0, 3)
    .map((provider) => ({
      name: shortText(provider.name, 24),
      ...(provider.colors ? { colors: provider.colors } : {}),
      expiresAt: provider.expiresAt,
      windows: provider.windows.slice(0, 2).map((window) => ({
        label: shortText(window.label, 28),
        remaining: Math.max(0, Math.min(100, Math.round(window.remaining))),
      })),
    }));
  const snapshot: WorkspaceActivityProps = {
    usageUrl: input.usageUrl,
    attentionUrl: attention[0] ? input.threadUrl(attention[0]) : input.homeUrl,
    checkedAt: input.usage.checkedAt,
    connected: input.connected,
    quotas,
    attentionCount: attention.length,
    attention: attention.slice(0, 3).map((item) => ({
      title: shortText(item.thread.title, 96),
      project: shortText(item.projectDisplayName ?? "", 40),
      status: resolve(statusLabels[item.subStatus] ?? msg("Needs attention")),
      url: input.threadUrl(item),
      failed: item.group === "failed",
    })),
    text: {
      usage: resolve(msg("Subscription remaining")),
      needsAttention: resolve(msg("Needs attention")),
      noAttention: resolve(msg("No sessions need attention")),
      stale: resolve(msg("Open {app} to refresh", { app: "Bottega" })),
      noUsage: resolve(msg("No subscription limits available.")),
      disconnected: resolve(msg("Disconnected")),
    },
  };
  const bytes = (value: WorkspaceActivityProps) =>
    Array.from(JSON.stringify(value)).reduce((sum, char) => {
      const code = char.codePointAt(0)!;
      return sum + (code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4);
    }, 0);
  const bounded = { ...snapshot };
  while (bytes(bounded) > 3000 && bounded.attention.length > 1)
    Object.assign(bounded, { attention: bounded.attention.slice(0, -1) });
  while (bytes(bounded) > 3000 && bounded.quotas.length > 1)
    Object.assign(bounded, { quotas: bounded.quotas.slice(0, -1) });
  if (bytes(bounded) > 3000) Object.assign(bounded, { attention: [], attentionUrl: input.homeUrl });
  return bounded;
}

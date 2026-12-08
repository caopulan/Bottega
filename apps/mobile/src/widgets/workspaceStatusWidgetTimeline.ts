import type { SidebarStatusGroup } from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { msg } from "gt-react-native";
import { m, type MessageResolver } from "../i18n/messages";
import type { SubscriptionUsageSnapshot } from "./subscriptionUsageSnapshot";
import type { WorkspaceActivityProps } from "./workspaceActivitySnapshot";

export const WORKSPACE_WIDGET_STALE_AFTER_MS = 10 * 60_000;

export function buildWorkspaceStatusWidgetSnapshot(
  workspace: WorkspaceActivityProps,
  groups: ReadonlyArray<SidebarStatusGroup>,
  usage: SubscriptionUsageSnapshot,
  resolve: MessageResolver = m,
) {
  const quotas = usage.providers
    .flatMap((quota) => {
      const tightest = quota.windows.reduce<(typeof quota.windows)[number] | undefined>(
        (lowest, window) => (!lowest || window.remaining < lowest.remaining ? window : lowest),
        undefined,
      );
      return tightest
        ? [
            {
              name: quota.name,
              label: tightest.label,
              remaining: Math.max(0, Math.min(100, Math.round(tightest.remaining))),
              expiresAt: quota.expiresAt,
            },
          ]
        : [];
    })
    .sort((a, b) => a.remaining - b.remaining);
  return {
    connected: workspace.connected,
    workingCount: groups.find((group) => group.kind === "working")?.items.length ?? 0,
    attentionCount: workspace.attentionCount,
    url: workspace.attentionCount > 0 ? workspace.attentionUrl : workspace.usageUrl,
    quotas: quotas.slice(0, 4),
    hiddenQuotaCount: Math.max(0, quotas.length - 4),
    text: {
      working: resolve(msg("Working", { $context: "thread status" })),
      attention: workspace.text.needsAttention,
      disconnected: workspace.text.disconnected,
      stale: resolve(msg("Out of date")),
      noUsage: workspace.text.noUsage,
    },
  };
}

export type WorkspaceStatusWidgetSnapshot = ReturnType<typeof buildWorkspaceStatusWidgetSnapshot>;
export type WorkspaceStatusWidgetProps = WorkspaceStatusWidgetSnapshot & {
  readonly observedAt: number;
};

export function workspaceStatusWidgetTimeline(
  snapshot: WorkspaceStatusWidgetSnapshot,
  now: number,
) {
  const deadlines = new Set([now, now + WORKSPACE_WIDGET_STALE_AFTER_MS]);
  for (const quota of snapshot.quotas) if (quota.expiresAt > now) deadlines.add(quota.expiresAt);
  return [...deadlines]
    .sort((a, b) => a - b)
    .map((date) => ({
      date: new Date(date),
      props: { ...snapshot, observedAt: now },
    }));
}

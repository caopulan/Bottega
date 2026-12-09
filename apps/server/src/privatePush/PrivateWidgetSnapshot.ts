import {
  isBotExecutionThread,
  isListedThreadLineage,
  PROVIDER_DISPLAY_NAMES,
  ProviderDriverKind,
  type EnvironmentId,
  type PrivatePushAttentionSubStatus,
  type PrivateWidgetSnapshotAttentionItem,
  type PrivateWidgetSnapshotProvider,
  type PrivateWidgetSnapshotResponse,
  type Project,
  type ServerProvider,
  type UsageLimitSourceSnapshots,
} from "@renaissancemind/contracts";
import {
  projectThreadAwarenessV2,
  subagentAwaitsUser,
  type SubagentRequestAwareness,
} from "@renaissancemind/shared/agentAwareness";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitAccount,
  type LimitPoolWindow,
  type LimitPresentations,
} from "@renaissancemind/shared/usageLimits";
import * as DateTime from "effect/DateTime";

import type { AgentAwarenessThread } from "../orchestration-v2/ProjectionStore.ts";

export const PRIVATE_WIDGET_STALE_AFTER_MS = 10 * 60_000;
const SNAPSHOT_MAX_AGE_MS = 15 * 60_000;
const MAX_WINDOWS_PER_PROVIDER = 6;
const LIVE_ACTIVITY_PAYLOAD_MAX_BYTES = 2900;

export interface WorkspaceLiveActivityPropsPayload {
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

const DEFAULT_PROVIDER_COLORS: Readonly<
  Record<string, { readonly light: string; readonly dark: string }>
> = {
  codex: { light: "#10a37f", dark: "#34d399" },
  claude: { light: "#d97757", dark: "#f09470" },
  cursor: { light: "#2563eb", dark: "#60a5fa" },
  antigravity: { light: "#7c3aed", dark: "#a78bfa" },
  opencode: { light: "#0284c7", dark: "#38bdf8" },
  kiro: { light: "#6d28d9", dark: "#c4b5fd" },
  pi: { light: "#0d9488", dark: "#2dd4bf" },
};

const ATTENTION_PRIORITY: Readonly<Record<PrivatePushAttentionSubStatus, number>> = {
  approval: 0,
  input: 1,
  request: 2,
  limited: 3,
  failed: 4,
  woke: 5,
};

const ATTENTION_STATUS_LABEL: Readonly<Record<PrivatePushAttentionSubStatus, string>> = {
  approval: "Approval",
  input: "Input",
  request: "Request",
  limited: "Limited",
  failed: "Failed",
  woke: "Woke",
};

const shortText = (value: string, maxLength: number) =>
  Array.from(value.trim()).slice(0, maxLength).join("");

function normalizeAccentColor(color: string | null | undefined): string | undefined {
  if (!color) return undefined;
  const trimmed = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : undefined;
}

function redactedAccountName(account: LimitAccount): string {
  if (account.displayName && !account.displayName.includes("@")) {
    return shortText(account.displayName, 24);
  }
  const email = account.email ?? account.displayName;
  if (!email?.includes("@")) return "Account";
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "Account";
}

function isUpcomingReset(reset: LimitPoolWindow["resets"][number]): boolean {
  return reset.at > Date.parse(reset.member.account.limits.checkedAt);
}

function formatResetTimestamp(at: number): string {
  return DateTime.format(DateTime.makeUnsafe(at), {
    locale: "en-US",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function buildProviderSnapshots(input: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly providers: readonly ServerProvider[];
  readonly usageLimitSources: UsageLimitSourceSnapshots;
  readonly nowMs: number;
}): {
  readonly checkedAt: number;
  readonly providers: PrivateWidgetSnapshotProvider[];
} {
  const presentations: LimitPresentations = new Map([
    [
      input.environmentId,
      {
        entry: { target: { label: input.environmentLabel } },
        serverConfig: {
          providers: input.providers,
          usageLimitSources: input.usageLimitSources,
        },
      },
    ],
  ]);
  const configuredDrivers = new Set(
    input.providers
      .filter(
        (provider) =>
          provider.enabled &&
          provider.installed &&
          provider.usageLimits?.unavailable?.reason !== "unsupported",
      )
      .map((provider) => provider.driver),
  );
  const accounts = collectLimitAccounts(presentations);
  const pooledAccounts = accounts.filter(
    (account) => account.driver !== "acpRegistry" && account.driver !== "http",
  );
  const pools = collectLimitPools(pooledAccounts, input.nowMs);
  const checkedTimes = accounts
    .map((account) => Date.parse(account.limits.checkedAt))
    .filter(Number.isFinite);

  const drivers: ProviderDriverKind[] = [
    ...new Set<ProviderDriverKind>([
      ProviderDriverKind.make("codex"),
      ProviderDriverKind.make("claudeAgent"),
      ...pooledAccounts.map((account) => account.driver),
    ]),
  ].filter(
    (driver) =>
      configuredDrivers.has(driver) || pooledAccounts.some((account) => account.driver === driver),
  );

  const entries: Array<{
    readonly driver: string;
    readonly pool: ReturnType<typeof collectLimitPools>[number] | undefined;
    readonly name: string;
  }> = drivers.map((driver) => ({
    driver,
    pool: pools.find((candidate) => candidate.driver === driver),
    name:
      driver === "codex"
        ? "Codex"
        : driver === "claudeAgent"
          ? "Claude"
          : (PROVIDER_DISPLAY_NAMES[driver as keyof typeof PROVIDER_DISPLAY_NAMES] ?? driver),
  }));

  const usedNames = new Map<string, number>();
  for (const account of accounts.filter(
    (candidate) => candidate.driver === "acpRegistry" || candidate.driver === "http",
  )) {
    const base = redactedAccountName(account);
    const seen = (usedNames.get(base) ?? 0) + 1;
    usedNames.set(base, seen);
    entries.push({
      driver: account.driver,
      pool: collectLimitPools([account], input.nowMs)[0],
      name: seen === 1 ? base : `${base} ${seen}`,
    });
  }

  const providers: PrivateWidgetSnapshotProvider[] = entries.map(({ driver, pool, name }) => {
    const colorKey = driver === "claudeAgent" ? "claude" : driver;
    const baseColor = DEFAULT_PROVIDER_COLORS[colorKey] ?? {
      light: "#64748b",
      dark: "#94a3b8",
    };
    const accent = normalizeAccentColor(pool?.accounts[0]?.accentColor);
    const colors = {
      light: accent ?? baseColor.light,
      dark: accent ?? baseColor.dark,
    };

    if (!pool) {
      return {
        name,
        driver,
        colors,
        detail: "No limits available",
        expiresAt: 0,
        totalWindows: 0,
        windows: [],
      };
    }

    const poolCheckedAt = Math.min(...pool.accounts.map((a) => Date.parse(a.limits.checkedAt)));
    const expiresAt = Math.min(
      poolCheckedAt + SNAPSHOT_MAX_AGE_MS,
      ...pool.windows.flatMap((window) =>
        window.resets.filter(isUpcomingReset).map((reset) => reset.at),
      ),
    );
    const fresh = Number.isFinite(expiresAt) && expiresAt > input.nowMs;
    const sortedWindows = [...pool.windows].sort(
      (left, right) => left.remainingPercent - right.remainingPercent,
    );
    const selectedWindows = [
      ...new Set([
        sortedWindows.find((window) => window.kind === "session"),
        sortedWindows.find((window) => window.kind === "weekly"),
        ...sortedWindows,
      ]),
    ]
      .filter((window) => window !== undefined)
      .slice(0, MAX_WINDOWS_PER_PROVIDER)
      .sort((left, right) => left.remainingPercent - right.remainingPercent);

    return {
      name: shortText(name, 24),
      driver,
      colors,
      detail: !fresh
        ? "Open T3 to refresh"
        : pool.accounts.length > 1
          ? `${pool.accounts.length} accounts · pooled`
          : "Subscription remaining",
      expiresAt: fresh ? expiresAt : 0,
      totalWindows: fresh ? pool.windows.length : 0,
      windows: fresh
        ? selectedWindows.map((window) => ({
            ...(window.kind ? { kind: window.kind } : {}),
            label: shortText(window.label, 28),
            remaining: Math.max(0, Math.min(100, Math.round(window.remainingPercent))),
            reset: window.resets[0]
              ? isUpcomingReset(window.resets[0])
                ? `Next reset ${formatResetTimestamp(window.resets[0].at)}`
                : `Reset ${formatResetTimestamp(window.resets[0].at)}`
              : "Reset time unavailable",
          }))
        : [],
    };
  });

  return {
    checkedAt: checkedTimes.length > 0 ? Math.min(...checkedTimes) : input.nowMs,
    providers,
  };
}

function pendingSubagentRequestByParent(
  threads: readonly AgentAwarenessThread[],
): ReadonlyMap<string, SubagentRequestAwareness> {
  const result = new Map<string, SubagentRequestAwareness>();
  for (const thread of threads) {
    if (!subagentAwaitsUser(thread)) continue;
    const parentId = thread.lineage.parentThreadId;
    const requestId = thread.pendingRuntimeRequest?.id;
    if (!parentId || !requestId) continue;
    const existing = result.get(parentId);
    const candidate: SubagentRequestAwareness = {
      requestId,
      updatedAt: thread.updatedAt,
      ...(thread.pendingRuntimeRequest?.kind === "user_input" ? { waitsForInput: true } : {}),
    };
    if (
      !existing ||
      DateTime.toEpochMillis(candidate.updatedAt) > DateTime.toEpochMillis(existing.updatedAt)
    ) {
      result.set(parentId, candidate);
    }
  }
  return result;
}

export function buildPrivateWidgetSnapshot(input: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly threads: readonly AgentAwarenessThread[];
  readonly projects: readonly Project[];
  readonly providers: readonly ServerProvider[];
  readonly usageLimitSources: UsageLimitSourceSnapshots;
  readonly nowMs: number;
}): {
  readonly snapshot: PrivateWidgetSnapshotResponse;
  readonly checkedAt: number;
} {
  const projectById = new Map(input.projects.map((project) => [project.id, project]));
  const subagentRequests = pendingSubagentRequestByParent(input.threads);

  let workingCount = 0;
  const attentionItems: PrivateWidgetSnapshotAttentionItem[] = [];

  for (const thread of input.threads) {
    if (thread.archivedAt !== null) continue;
    if (isBotExecutionThread(thread.id)) continue;
    if (!isListedThreadLineage(thread.lineage)) continue;

    const snoozedUntilMs = thread.snoozedUntil ? DateTime.toEpochMillis(thread.snoozedUntil) : null;
    const isCurrentlySnoozed = snoozedUntilMs !== null && snoozedUntilMs > input.nowMs;
    if (isCurrentlySnoozed) continue;

    const project = projectById.get(thread.projectId);
    const awareness = projectThreadAwarenessV2({
      environmentId: input.environmentId,
      project: { title: project?.title ?? "" },
      thread,
      pendingSubagentRequest: subagentRequests.get(thread.id) ?? null,
    });

    if (awareness === null) {
      if ((thread.pendingGuestMessageCount ?? 0) > 0 && thread.settledOverride !== "settled") {
        attentionItems.push({
          threadId: thread.id,
          title: shortText(thread.title, 96),
          project: shortText(project?.title ?? "", 40),
          subStatus: "request",
          failed: false,
          updatedAt: DateTime.toEpochMillis(thread.updatedAt),
        });
      }
      continue;
    }

    if (
      thread.silent === true &&
      awareness.phase !== "waiting_for_approval" &&
      awareness.phase !== "waiting_for_input"
    ) {
      continue;
    }

    if (awareness.phase === "starting" || awareness.phase === "running") {
      workingCount += 1;
      continue;
    }

    if (
      awareness.phase === "waiting_for_approval" ||
      awareness.phase === "waiting_for_input" ||
      awareness.phase === "failed"
    ) {
      const subStatus: PrivatePushAttentionSubStatus =
        awareness.phase === "waiting_for_approval"
          ? "approval"
          : awareness.phase === "waiting_for_input"
            ? "input"
            : "failed";
      attentionItems.push({
        threadId: thread.id,
        title: shortText(thread.title, 96),
        project: shortText(project?.title ?? "", 40),
        subStatus,
        failed: subStatus === "failed",
        updatedAt: Date.parse(awareness.updatedAt) || DateTime.toEpochMillis(thread.updatedAt),
      });
      continue;
    }

    if ((thread.pendingGuestMessageCount ?? 0) > 0 && thread.settledOverride !== "settled") {
      attentionItems.push({
        threadId: thread.id,
        title: shortText(thread.title, 96),
        project: shortText(project?.title ?? "", 40),
        subStatus: "request",
        failed: false,
        updatedAt: DateTime.toEpochMillis(thread.updatedAt),
      });
    }
  }

  attentionItems.sort(
    (left, right) =>
      ATTENTION_PRIORITY[left.subStatus] - ATTENTION_PRIORITY[right.subStatus] ||
      right.updatedAt - left.updatedAt,
  );

  const { checkedAt, providers } = buildProviderSnapshots({
    environmentId: input.environmentId,
    environmentLabel: input.environmentLabel,
    providers: input.providers,
    usageLimitSources: input.usageLimitSources,
    nowMs: input.nowMs,
  });

  const snapshot: PrivateWidgetSnapshotResponse = {
    version: 1,
    environmentId: input.environmentId,
    environmentLabel: input.environmentLabel,
    generatedAt: input.nowMs,
    staleAfterMs: PRIVATE_WIDGET_STALE_AFTER_MS,
    workingCount,
    attentionCount: attentionItems.length,
    attention: attentionItems.slice(0, 6),
    providers,
  };

  return { snapshot, checkedAt };
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function buildWorkspaceLiveActivityProps(input: {
  readonly snapshot: PrivateWidgetSnapshotResponse;
  readonly checkedAt: number;
  readonly urlScheme?: string;
}): WorkspaceLiveActivityPropsPayload {
  const scheme = input.urlScheme ?? "bottega";
  const usageUrl = `${scheme}://settings/usage?tab=limits`;
  const homeUrl = `${scheme}://`;
  const threadUrl = (threadId: string) =>
    `${scheme}://threads/${encodeURIComponent(input.snapshot.environmentId)}/${encodeURIComponent(threadId)}`;

  const quotas = input.snapshot.providers
    .filter((provider) => provider.windows.length > 0)
    .sort(
      (left, right) =>
        Math.min(...left.windows.map((w) => w.remaining)) -
        Math.min(...right.windows.map((w) => w.remaining)),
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

  const attention = input.snapshot.attention.slice(0, 3).map((item) => ({
    title: shortText(item.title, 96),
    project: shortText(item.project, 40),
    status: ATTENTION_STATUS_LABEL[item.subStatus],
    url: threadUrl(item.threadId),
    failed: item.failed,
  }));

  const payload: {
    usageUrl: string;
    attentionUrl: string;
    checkedAt: number;
    connected: boolean;
    quotas: WorkspaceLiveActivityPropsPayload["quotas"];
    attentionCount: number;
    attention: WorkspaceLiveActivityPropsPayload["attention"];
    text: WorkspaceLiveActivityPropsPayload["text"];
  } = {
    usageUrl,
    attentionUrl: attention[0]?.url ?? homeUrl,
    checkedAt: input.checkedAt,
    connected: true,
    quotas,
    attentionCount: input.snapshot.attentionCount,
    attention,
    text: {
      usage: "Subscription remaining",
      needsAttention: "Needs attention",
      noAttention: "No sessions need attention",
      stale: "Open T3 to refresh",
      noUsage: "No subscription limits available.",
      disconnected: "Disconnected",
    },
  };

  while (
    utf8ByteLength(JSON.stringify(payload)) > LIVE_ACTIVITY_PAYLOAD_MAX_BYTES &&
    payload.attention.length > 1
  ) {
    payload.attention = payload.attention.slice(0, -1);
  }
  while (
    utf8ByteLength(JSON.stringify(payload)) > LIVE_ACTIVITY_PAYLOAD_MAX_BYTES &&
    payload.quotas.length > 1
  ) {
    payload.quotas = payload.quotas.slice(0, -1);
  }
  if (utf8ByteLength(JSON.stringify(payload)) > LIVE_ACTIVITY_PAYLOAD_MAX_BYTES) {
    payload.attention = [];
    payload.attentionUrl = homeUrl;
  }

  return payload;
}

/** Stable fingerprint for widget refresh deduplication (ignores timestamp jitter). */
export function computeWidgetRefreshFingerprint(snapshot: PrivateWidgetSnapshotResponse): string {
  return JSON.stringify({
    w: snapshot.workingCount,
    a: snapshot.attentionCount,
    p: snapshot.providers.map((provider) => ({
      n: provider.name,
      w: provider.windows.map((win) => [win.kind ?? "", win.label, win.remaining]),
    })),
  });
}

/** Stable fingerprint for Live Activity deduplication (ignores checkedAt churn). */
export function computeLiveActivityFingerprint(props: WorkspaceLiveActivityPropsPayload): string {
  return JSON.stringify({
    ac: props.attentionCount,
    a: props.attention.map((item) => [item.url, item.status, item.title]),
    q: props.quotas.map((quota) => [quota.name, quota.windows.map((w) => [w.label, w.remaining])]),
  });
}

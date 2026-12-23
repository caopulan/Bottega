import { openClawProjectSessions } from "@renaissancemind/contracts";
import type {
  CollaborationRoomSnapshot,
  EnvironmentId,
  OpenClawDirectory,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@renaissancemind/contracts";
import { collectLimitAccounts } from "@renaissancemind/shared/usageLimits";

import type { PrivateAlert } from "./PrivatePushService.ts";

export function makeOpenClawAlerts(environmentId: EnvironmentId) {
  let previous: Set<string> | null = null;
  return (directory: typeof OpenClawDirectory.Type, now: number): PrivateAlert[] => {
    if (directory.state !== "ready") return [];
    const waiting = new Set<string>();
    const alerts: PrivateAlert[] = [];
    for (const session of openClawProjectSessions(directory)) {
      if (session.status !== "needs_you") continue;
      const id = JSON.stringify([session.bindingId, session.agentId, session.sessionKey]);
      waiting.add(id);
      if (previous !== null && !previous.has(id)) {
        alerts.push({
          category: "threadAttention",
          key: id + ":" + session.runId + ":" + now,
          title: "OpenClaw needs your input",
          body: session.title,
          data: {
            kind: "openclaw.attention",
            environmentId,
            bindingId: session.bindingId,
            agentId: session.agentId,
            sessionKey: session.sessionKey,
          },
        });
      }
    }
    if (directory.bindingId) {
      for (const agent of directory.agents) {
        const main = agent.mainSessionKey ?? `agent:${agent.id}:main`;
        const keys = agent.pendingSessionKeys ?? [];
        for (const sessionKey of agent.mainStatus === "needs_you" ? [main, ...keys] : keys) {
          const id = JSON.stringify([directory.bindingId, agent.id, sessionKey]);
          if (waiting.has(id)) continue;
          waiting.add(id);
          if (previous !== null && !previous.has(id)) {
            alerts.push({
              category: "threadAttention",
              key: id + ":" + now,
              title: "OpenClaw needs your input",
              body: agent.name ?? agent.id,
              data: {
                kind: "openclaw.attention",
                environmentId,
                bindingId: directory.bindingId,
                agentId: agent.id,
                sessionKey,
                ...(sessionKey === main && { mainConversation: true }),
              },
            });
          }
        }
      }
    }
    previous = waiting;
    return alerts;
  };
}

const UNKNOWN_RESET_COOLDOWN_MS = 30 * 60_000;
const resetTimeFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "long",
  timeZone: "UTC",
});
// A provider may report the same reset to the second in a probe and to the minute in a turn error.
export const USAGE_RESET_TOLERANCE_MS = 60_000;

export function usageAlertKey(account: string, reset: number | null) {
  return JSON.stringify([account, reset]);
}

function sameUsageReset(left: number | null, right: number | null) {
  return (
    left === right ||
    (left !== null && right !== null && Math.abs(left - right) <= USAGE_RESET_TOLERANCE_MS)
  );
}

function usageAccountKey(
  driver: string,
  email: string | undefined,
  fingerprint: string | undefined,
  fallback: string,
) {
  return JSON.stringify([driver, email?.trim().toLowerCase() ?? fingerprint ?? fallback]);
}

export function makeUsageAlerts(environmentId: EnvironmentId) {
  const recent = new Map<string, Array<{ reset: number | null; expiresAt: number }>>();
  let previous: Map<string, number | null> | null = null;
  const alert = (input: {
    account: string;
    resetAt?: string | undefined;
    label: string;
    now: number;
    threadId?: string | undefined;
  }): PrivateAlert | null => {
    const reset = Date.parse(input.resetAt ?? "");
    const knownReset = reset > input.now ? reset : null;
    const active = (recent.get(input.account) ?? []).filter((entry) => entry.expiresAt > input.now);
    if (active.some((entry) => sameUsageReset(entry.reset, knownReset))) return null;
    const expiresAt = knownReset ?? input.now + UNKNOWN_RESET_COOLDOWN_MS;
    active.push({
      reset: knownReset,
      expiresAt: knownReset === null ? expiresAt : expiresAt + USAGE_RESET_TOLERANCE_MS,
    });
    recent.set(input.account, active);
    const key = usageAlertKey(input.account, knownReset);
    return {
      category: "usageLimits",
      key:
        knownReset === null ? key + ":" + Math.floor(input.now / UNKNOWN_RESET_COOLDOWN_MS) : key,
      dedupe:
        knownReset === null ? { key, expiresAt } : { usageResetAccount: input.account, expiresAt },
      title: "Account usage limit reached",
      body:
        input.label +
        (knownReset === null ? "" : " · Expected reset at " + resetTimeFormat.format(knownReset)),
      data: input.threadId
        ? { kind: "thread.notification", environmentId, threadId: input.threadId }
        : { kind: "usage.limit", environmentId },
    };
  };
  const observe = (
    providers: readonly ServerProvider[],
    sources: UsageLimitSourceSnapshots,
    now: number,
  ): PrivateAlert[] => {
    const active = providers.filter((provider) => provider.enabled && provider.installed);
    const drivers = new Set(active.map((provider) => provider.driver));
    const accounts = collectLimitAccounts(
      new Map([
        [
          environmentId,
          {
            entry: { target: { label: "" } },
            serverConfig: { providers: active, usageLimitSources: sources },
          },
        ],
      ]),
    );
    const current = new Map<string, number | null>();
    const alerts: PrivateAlert[] = [];
    for (const account of accounts) {
      if (!drivers.has(account.driver) || account.limits.unavailable) continue;
      const accountKey = usageAccountKey(
        account.driver,
        account.email,
        account.limits.credentialFingerprint,
        account.key,
      );
      const windows = account.limits.zeroSpendCap
        ? [{ id: "spend", label: "Spend cap", usedPercent: 100, resetsAt: undefined }]
        : account.limits.windows;
      for (const window of windows) {
        if (window.usedPercent < 100) continue;
        const reset = window.resetsAt ? Date.parse(window.resetsAt) : null;
        const key = JSON.stringify([accountKey, window.id]);
        current.set(key, reset);
        if (reset !== null && reset <= now) continue;
        const priorReset = previous?.get(key);
        if (
          previous === null ||
          (priorReset !== undefined &&
            (priorReset === null || priorReset > now || sameUsageReset(priorReset, reset)))
        )
          continue;
        const next = alert({
          account: accountKey,
          resetAt: window.resetsAt,
          label: (account.displayName ?? account.driver) + " · " + window.label,
          now,
        });
        if (next) alerts.push(next);
      }
    }
    previous = current;
    return alerts;
  };
  const blocked = (
    provider: ServerProvider,
    resetAt: string | null | undefined,
    threadId: string,
    now: number,
  ) => {
    if (!provider.enabled) return null;
    const knownWindow = provider.usageLimits?.windows.find(
      (window) =>
        window.usedPercent === 100 && window.resetsAt && Date.parse(window.resetsAt) > now,
    );
    return alert({
      account: usageAccountKey(
        provider.driver,
        provider.auth.email,
        provider.usageLimits?.credentialFingerprint,
        environmentId + ":" + provider.instanceId,
      ),
      resetAt: resetAt && Date.parse(resetAt) > now ? resetAt : knownWindow?.resetsAt,
      label: provider.displayName ?? provider.driver,
      now,
      threadId,
    });
  };
  return { observe, blocked };
}

export function makeCollaborationAlerts(environmentId: EnvironmentId, startedAt: number) {
  const alertedProposals = new Set<string>();
  const alertedRounds = new Set<string>();
  return (
    snapshot: CollaborationRoomSnapshot,
    manualProposalIds: ReadonlySet<string>,
  ): PrivateAlert[] => {
    const { room, messages, proposals } = snapshot;
    if (room.archived) return [];
    const alerts: PrivateAlert[] = [];
    const root = messages.findLast(
      (message) => message.author.kind === "user" || message.author.kind === "worker",
    );
    const last = messages.findLast(
      (message) => message.author.kind === "bot" && message.kind === "chat",
    );
    const round = room.id + ":" + (root?.id ?? last?.id ?? "");
    const data = { kind: "collaboration.room" as const, environmentId, roomId: room.id };
    for (const proposal of proposals) {
      if (
        proposal.state !== "pending" ||
        (!manualProposalIds.has(proposal.id) && room.settings?.autoDispatch !== false) ||
        alertedProposals.has(proposal.id)
      )
        continue;
      alertedProposals.add(proposal.id);
      if (!root || proposal.createdAt >= root.at) alertedRounds.add(round);
      if (proposal.createdAt < startedAt) continue;
      alerts.push({
        category: "collaborationRooms",
        key: "proposal:" + proposal.id,
        title: room.title,
        body: proposal.memberName + " needs approval: " + proposal.instruction,
        data,
      });
    }
    if (
      !last ||
      last.at < startedAt ||
      (root && root.ordinal > last.ordinal) ||
      alertedRounds.has(round) ||
      room.members.some((member) => member.state === "running")
    )
      return alerts;
    alertedRounds.add(round);
    if (last.author.kind === "bot") {
      alerts.push({
        category: "collaborationRooms",
        key: "summary:" + last.id,
        title: room.title,
        body: last.text || last.author.name,
        bot: {
          kind: "openclaw",
          bindingId: last.author.agent.bindingId,
          agentId: last.author.agent.agentId,
        },
        data,
      });
    }
    return alerts;
  };
}

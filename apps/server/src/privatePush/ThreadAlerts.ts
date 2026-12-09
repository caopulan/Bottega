import {
  isBotExecutionThread,
  isListedThreadLineage,
  type EnvironmentId,
  type RuntimeRequestId,
} from "@renaissancemind/contracts";
import {
  projectThreadAwarenessV2,
  subagentAwaitsUser,
  type SubagentRequestAwareness,
} from "@renaissancemind/shared/agentAwareness";
import * as DateTime from "effect/DateTime";

import type { AgentAwarenessThread } from "../orchestration-v2/ProjectionStore.ts";
import type { PrivateAlert } from "./PrivatePushService.ts";

const COMPLETION_MIN_DURATION_MS = 30_000;
const COMPLETION_CONFIRMATION_MS = 5_000;

export function makeThreadAlerts(startedAt: number) {
  const seen = new Map<string, Set<string>>();
  const pending = new Map<string, { key: string; dueAt: number }>();

  return (threads: readonly AgentAwarenessThread[], environmentId: EnvironmentId, now: number) => {
    const alerts: PrivateAlert[] = [];
    const byId = new Map(threads.map((thread) => [thread.id, thread]));
    const childrenByParent = new Map<string, SubagentRequestAwareness[]>();
    for (const thread of threads) {
      if (thread.archivedAt || !subagentAwaitsUser(thread)) continue;
      const request = thread.pendingRuntimeRequest;
      if (!request) continue;
      let parent = thread.lineage.parentThreadId;
      const visited = new Set<string>();
      while (parent && !visited.has(parent)) {
        visited.add(parent);
        const ancestor = byId.get(parent);
        if (!ancestor || isListedThreadLineage(ancestor.lineage)) break;
        parent = ancestor.lineage.parentThreadId;
      }
      if (!parent) continue;
      const requests = childrenByParent.get(parent) ?? [];
      requests.push({
        requestId: request.id,
        updatedAt: request.createdAt,
        waitsForInput: request.kind === "user_input",
      });
      childrenByParent.set(parent, requests);
    }
    const currentPending = new Set<string>();
    const live = new Set<string>();
    for (const thread of threads) {
      live.add(thread.id);
      const children = childrenByParent.get(thread.id) ?? [];
      const awareness = projectThreadAwarenessV2({
        environmentId,
        project: { title: "" },
        thread,
        pendingSubagentRequest: children[0] ?? null,
      });
      if (!awareness) continue;
      const request = thread.pendingRuntimeRequest;
      const waiting =
        awareness.phase === "waiting_for_input" || awareness.phase === "waiting_for_approval";
      const excluded =
        thread.archivedAt !== null ||
        (thread.snoozedUntil != null && DateTime.toEpochMillis(thread.snoozedUntil) > now);
      let threadSeen = seen.get(thread.id);
      if (!threadSeen) {
        threadSeen = new Set();
        seen.set(thread.id, threadSeen);
      }
      const makeAlert = (
        key: string,
        category: PrivateAlert["category"],
        title: string,
      ): PrivateAlert => ({
        category,
        key: JSON.stringify([thread.id, key]),
        title,
        body: thread.title,
        data: { kind: "thread.notification", environmentId, threadId: thread.id },
      });
      if (waiting) {
        const notifyRequest = (
          id: RuntimeRequestId,
          time: DateTime.Utc,
          waitsForInput: boolean,
        ) => {
          const key = "wait:" + id;
          if (threadSeen.has(key)) return;
          threadSeen.add(key);
          if (!excluded && DateTime.toEpochMillis(time) >= startedAt)
            alerts.push(
              makeAlert(
                key,
                "threadAttention",
                waitsForInput ? "Waiting for input" : "Approval needed",
              ),
            );
        };
        if (request && request.kind !== "auth_refresh")
          notifyRequest(request.id, request.createdAt, request.kind === "user_input");
        for (const child of children)
          notifyRequest(child.requestId, child.updatedAt, child.waitsForInput === true);
        continue;
      }
      const completion = awareness.phase === "completed";
      const failure = awareness.phase === "failed";
      if ((!completion && !failure) || isBotExecutionThread(thread.id)) continue;
      const completedAt = thread.latestRunCompletedAt
        ? DateTime.toEpochMillis(thread.latestRunCompletedAt)
        : 0;
      const key = awareness.phase + ":" + (thread.latestRunId ?? completedAt);
      if (threadSeen.has(key)) continue;
      if (thread.silent === true) {
        threadSeen.add(key);
        pending.delete(thread.id);
        continue;
      }
      if (completedAt < startedAt || excluded || thread.latestRunStopRequested === true) {
        threadSeen.add(key);
        continue;
      }
      if (completion) {
        if (
          !thread.latestRunStartedAt ||
          completedAt - DateTime.toEpochMillis(thread.latestRunStartedAt) <
            COMPLETION_MIN_DURATION_MS
        ) {
          threadSeen.add(key);
          continue;
        }
        let entry = pending.get(thread.id);
        if (entry?.key !== key) {
          entry = { key, dueAt: now + COMPLETION_CONFIRMATION_MS };
          pending.set(thread.id, entry);
        }
        currentPending.add(thread.id);
        if (entry.dueAt > now) continue;
      }
      threadSeen.add(key);
      pending.delete(thread.id);
      alerts.push(makeAlert(key, "threadCompletion", awareness.headline));
    }
    for (const [id, entry] of pending) {
      if (!currentPending.has(id)) {
        seen.get(id)?.add(entry.key);
        pending.delete(id);
      }
    }
    for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);
    return {
      alerts,
      next: Math.min(Infinity, ...Array.from(pending.values(), (item) => item.dueAt)),
    };
  };
}

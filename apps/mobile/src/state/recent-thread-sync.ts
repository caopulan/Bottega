import type { EnvironmentThreadShell } from "@renaissancemind/client-runtime/state/shell";
import { resolveThreadActivityTimestamp } from "@renaissancemind/client-runtime/state/thread-sort";
import type { EnvironmentId, ScopedThreadRef } from "@renaissancemind/contracts";

const RECENT_THREAD_LIMIT = 4;
type Candidate = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "updatedAt" | "latestUserMessageAt" | "lastVisitedAt"
> &
  Partial<Pick<EnvironmentThreadShell, "latestRun">>;

export function recentThreadsToSync(
  threads: ReadonlyArray<Candidate>,
  eligible: ReadonlySet<EnvironmentId>,
): ScopedThreadRef[] {
  const visited: Array<{ thread: Candidate; at: string }> = [];
  const active: typeof visited = [];
  function insert(list: typeof visited, thread: Candidate, at: string, limit: number) {
    if (list.length === limit && at <= list[limit - 1]!.at) return;
    const index = list.findIndex((entry) => at > entry.at);
    list.splice(index < 0 ? list.length : index, 0, { thread, at });
    if (list.length > limit) list.pop();
  }
  for (const thread of threads) {
    if (!eligible.has(thread.environmentId)) continue;
    if (thread.lastVisitedAt) insert(visited, thread, thread.lastVisitedAt, 2);
    const activity = resolveThreadActivityTimestamp(thread);
    if (activity) insert(active, thread, activity, RECENT_THREAD_LIMIT);
  }
  const selected = new Set([...visited, ...active].map(({ thread }) => thread));
  return Array.from(selected)
    .slice(0, RECENT_THREAD_LIMIT)
    .map(({ environmentId, id }) => ({
      environmentId,
      threadId: id,
    }));
}

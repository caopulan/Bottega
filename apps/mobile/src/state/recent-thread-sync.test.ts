import { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import { recentThreadsToSync } from "./recent-thread-sync";

describe("recentThreadsToSync", () => {
  it("reserves space for recently opened conversations and fills it with recent activity across connected environments", () => {
    const laptop = EnvironmentId.make("laptop");
    const remote = EnvironmentId.make("remote");
    const thread = (id: string, day: number, visited?: number, environmentId = laptop) => ({
      id: ThreadId.make(id),
      environmentId,
      updatedAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
      latestUserMessageAt: null,
      lastVisitedAt: visited ? new Date(Date.UTC(2026, 0, visited)).toISOString() : null,
    });
    const rows = [
      thread("old", 1),
      thread("first", 20),
      thread("second", 19),
      thread("shared", 18, undefined, remote),
      thread("shared", 1, 10),
      thread("offline", 31, undefined, EnvironmentId.make("offline")),
    ];
    expect(recentThreadsToSync(rows, new Set([remote, laptop]))).toEqual([
      { environmentId: laptop, threadId: ThreadId.make("shared") },
      { environmentId: laptop, threadId: ThreadId.make("first") },
      { environmentId: laptop, threadId: ThreadId.make("second") },
      { environmentId: remote, threadId: ThreadId.make("shared") },
    ]);
  });
});

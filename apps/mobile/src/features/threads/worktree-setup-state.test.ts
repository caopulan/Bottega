import { worktreeSetupCardMode } from "./worktree-setup-state";
import { MessageId, RunId, ThreadId, type WorktreeSetupSnapshot } from "@renaissancemind/contracts";
import { resolveVisibleWorktreeSetup } from "@renaissancemind/client-runtime/worktree-setup";
import { describe, expect, it } from "vite-plus/test";
import * as DateTime from "effect/DateTime";
import { matchesConfirmedStop, resolveWorktreeSetupSnapshot } from "./worktree-setup-state";

const threadId = ThreadId.make("setup-thread");
const running: WorktreeSetupSnapshot = {
  threadId,
  sequence: 1,
  phase: "running",
  startedAt: "2026-09-17T00:00:00.000Z",
  endedAt: null,
  branch: "feature",
  baseRef: "main",
  worktreePath: null,
  setupScript: null,
  stages: [],
  error: null,
};

describe("mobile worktree setup handoff", () => {
  it("only interrupts the confirmed run or the run launched by the confirmed setup", () => {
    const first = { id: RunId.make("first-run"), userMessageId: MessageId.make("setup-message") };
    const next = { id: RunId.make("next-run"), userMessageId: MessageId.make("follow-up") };
    const confirmation = {
      confirmedRunId: null,
      setupMessageId: first.userMessageId,
      runs: [first, next],
    };
    expect(matchesConfirmedStop({ ...confirmation, activeRunId: first.id })).toBe(true);
    expect(matchesConfirmedStop({ ...confirmation, activeRunId: next.id })).toBe(false);
    expect(
      matchesConfirmedStop({ ...confirmation, activeRunId: next.id, confirmedRunId: first.id }),
    ).toBe(false);
    expect(
      matchesConfirmedStop({ ...confirmation, activeRunId: next.id, confirmedRunId: next.id }),
    ).toBe(true);
  });

  it("keeps the setup identity after its card retires so the working header can take over", () => {
    const done = { ...running, phase: "done" as const, sequence: 2 };
    const held = resolveWorktreeSetupSnapshot(threadId, done, running);
    expect(held).toBe(done);
    expect(
      resolveVisibleWorktreeSetup({
        live: held,
        recorded: null,
        runs: [],
        followUpSent: false,
      }),
    ).toBe(done);
    expect(
      resolveVisibleWorktreeSetup({
        live: held,
        recorded: null,
        runs: [{ startedAt: DateTime.makeUnsafe(running.startedAt) }],
        followUpSent: false,
      }),
    ).toBeNull();
    const afterFirstMessageEdit = {
      live: held,
      recorded: null,
      followUpSent: false,
      runs: [{ startedAt: DateTime.makeUnsafe(running.startedAt) }, { startedAt: null }],
    };
    expect(resolveVisibleWorktreeSetup(afterFirstMessageEdit)).toBeNull();
    expect(resolveWorktreeSetupSnapshot(threadId, undefined, held)).toBe(done);
  });

  it.each(["failed", "cancelled"] as const)(
    "retains %s details after the stream closes",
    (phase) => {
      const settled = { ...running, phase, sequence: 3 };
      const held = resolveWorktreeSetupSnapshot(threadId, settled, running);
      expect(resolveWorktreeSetupSnapshot(threadId, null, held)).toBe(settled);
      expect(resolveWorktreeSetupSnapshot(threadId, running, held)).toBe(settled);
      expect(
        resolveVisibleWorktreeSetup({
          live: held,
          recorded: null,
          runs: [],
          followUpSent: false,
        }),
      ).toBe(settled);
      expect(
        resolveVisibleWorktreeSetup({
          live: held,
          recorded: null,
          runs: [],
          followUpSent: true,
        }),
      ).toBeNull();
    },
  );

  it("does not carry a previous thread's progress across navigation", () => {
    const otherId = ThreadId.make("other-thread");
    expect(resolveWorktreeSetupSnapshot(otherId, running, running)).toBeNull();
    const other = { ...running, threadId: otherId };
    expect(resolveWorktreeSetupSnapshot(otherId, other, running)).toBe(other);
  });

  it("keeps handed-off running setup in view when no Working fold carries its chip", () => {
    expect(worktreeSetupCardMode(running, true, true)).toBeNull();
    expect(worktreeSetupCardMode(running, true, false)).toBe("card");
    expect(worktreeSetupCardMode({ ...running, phase: "done" }, true, false)).toBeNull();
  });
});

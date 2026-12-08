import type {
  MessageId,
  OrchestrationV2Run,
  RunId,
  ThreadId,
  WorktreeSetupSnapshot,
} from "@renaissancemind/contracts";

/** A subscription can close or replay an older value during the setup handoff. */
export function resolveWorktreeSetupSnapshot(
  threadId: ThreadId | null,
  latest: WorktreeSetupSnapshot | null | undefined,
  held: WorktreeSetupSnapshot | null,
): WorktreeSetupSnapshot | null {
  const current = latest?.threadId === threadId ? latest : null;
  const previous = held?.threadId === threadId ? held : null;
  return current && (!previous || current.sequence >= previous.sequence) ? current : previous;
}

function setupWentWrong(snapshot: WorktreeSetupSnapshot): boolean {
  return (
    snapshot.phase === "failed" ||
    snapshot.phase === "cancelled" ||
    (snapshot.phase === "done" &&
      snapshot.stages.some((stage) => stage.id === "setup-script" && stage.status === "failed"))
  );
}

/**
 * Before handoff the full card shows. After it, running setup is a chip on the live Working
 * fold, so the card stays only while no fold carries that chip; setup that went wrong shows a summary.
 */
export function worktreeSetupCardMode(
  snapshot: WorktreeSetupSnapshot,
  handedOff: boolean,
  chipCarried: boolean,
): "card" | "summary" | null {
  if (!handedOff) return "card";
  if (snapshot.phase === "running") return chipCarried ? null : "card";
  return setupWentWrong(snapshot) ? "summary" : null;
}

/** Setup can finish while the stop dialog or the cancellation RPC is pending. */
export function matchesConfirmedStop(input: {
  readonly activeRunId: RunId;
  readonly confirmedRunId: RunId | null;
  readonly setupMessageId: MessageId | null;
  readonly runs: ReadonlyArray<Pick<OrchestrationV2Run, "id" | "userMessageId">>;
}) {
  if (input.confirmedRunId !== null) return input.activeRunId === input.confirmedRunId;
  return input.runs.some(
    (run) => run.id === input.activeRunId && run.userMessageId === input.setupMessageId,
  );
}

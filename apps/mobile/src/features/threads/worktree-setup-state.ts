import type {
  MessageId,
  OrchestrationV2Run,
  RunId,
  ThreadId,
  WorktreeSetupSnapshot,
} from "@t3tools/contracts";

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

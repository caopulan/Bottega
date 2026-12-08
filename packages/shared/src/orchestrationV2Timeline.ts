import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2ProviderThread,
  OrchestrationV2Run,
  OrchestrationV2RunAttempt,
  OrchestrationV2TurnItem,
  OrchestrationV2UserMessageInputIntent,
} from "@renaissancemind/contracts";

type TimelineRun = Pick<OrchestrationV2Run, "id" | "status"> &
  Partial<Pick<OrchestrationV2Run, "startedAt">>;
type TimelineRunAttempt = Pick<OrchestrationV2RunAttempt, "runId" | "rootNodeId" | "status">;
type TimelineTurnItem = Pick<OrchestrationV2TurnItem, "type" | "runId" | "nodeId"> & {
  readonly inputIntent?: OrchestrationV2UserMessageInputIntent;
};

function isOrchestrationV2SupersededInterrupt(input: {
  readonly item: TimelineTurnItem;
  readonly attempts: ReadonlyArray<TimelineRunAttempt>;
  readonly items: ReadonlyArray<TimelineTurnItem>;
}): boolean {
  const { item } = input;
  if (item.type !== "run_interrupt_result" || item.runId === null || item.nodeId === null) {
    return false;
  }

  const isSuperseded = input.attempts.some(
    (attempt) =>
      attempt.runId === item.runId &&
      attempt.rootNodeId === item.nodeId &&
      attempt.status === "superseded",
  );
  if (!isSuperseded) {
    return false;
  }

  // Show paired stop-then-steer results; hide legacy plain-steer results without matching requests.
  const hasMatchingRequest = input.items.some(
    (candidate) => candidate.type === "run_interrupt_request" && candidate.runId === item.runId,
  );
  return !hasMatchingRequest;
}

// A run that started received its queued input, even if recovery cancelled it later.
function isHeldRun(run: TimelineRun): boolean {
  return run.status === "queued" || (run.status === "cancelled" && run.startedAt == null);
}

export function isOrchestrationV2TurnItemVisible(input: {
  readonly item: TimelineTurnItem;
  readonly runs: ReadonlyArray<TimelineRun>;
  readonly attempts: ReadonlyArray<TimelineRunAttempt>;
  readonly items: ReadonlyArray<TimelineTurnItem>;
}): boolean {
  const { item } = input;
  if (
    item.runId !== null &&
    input.runs.some((run) => run.id === item.runId && run.status === "rolled_back")
  ) {
    return false;
  }

  // A steer can return to the queue before delivery. Keep its retained item out
  // of conversation history until its run starts; cancelled undelivered inputs stay hidden.
  if (
    item.type === "user_message" &&
    item.inputIntent === "queued_turn" &&
    item.runId !== null &&
    input.runs.some((run) => run.id === item.runId && isHeldRun(run))
  ) {
    return false;
  }

  return !isOrchestrationV2SupersededInterrupt({
    item,
    attempts: input.attempts,
    items: input.items,
  });
}

export function createOrchestrationV2TurnItemVisibility(input: {
  readonly runs: ReadonlyArray<TimelineRun>;
  readonly attempts: ReadonlyArray<TimelineRunAttempt>;
  readonly items: ReadonlyArray<TimelineTurnItem>;
}): (item: TimelineTurnItem) => boolean {
  const statuses = new Map<TimelineRun["id"], TimelineRun["status"]>();
  for (const run of input.runs) {
    if (run.status === "rolled_back" || isHeldRun(run)) statuses.set(run.id, run.status);
    else statuses.delete(run.id);
  }
  const supersededRoots = new Map<
    TimelineRunAttempt["runId"],
    Set<TimelineRunAttempt["rootNodeId"]>
  >();
  for (const attempt of input.attempts) {
    if (attempt.status !== "superseded") continue;
    let roots = supersededRoots.get(attempt.runId);
    if (roots === undefined) supersededRoots.set(attempt.runId, (roots = new Set()));
    roots.add(attempt.rootNodeId);
  }
  if (statuses.size === 0 && supersededRoots.size === 0) return () => true;
  const interruptRuns = new Set<TimelineTurnItem["runId"]>();
  if (supersededRoots.size > 0) {
    for (const item of input.items) {
      if (item.type === "run_interrupt_request") interruptRuns.add(item.runId);
    }
  }
  return (item) => {
    const status = item.runId === null ? undefined : statuses.get(item.runId);
    if (status === "rolled_back") return false;
    if (
      (status === "queued" || status === "cancelled") &&
      item.type === "user_message" &&
      item.inputIntent === "queued_turn"
    )
      return false;
    return !(
      item.type === "run_interrupt_result" &&
      item.runId !== null &&
      item.nodeId !== null &&
      supersededRoots.get(item.runId)?.has(item.nodeId) === true &&
      !interruptRuns.has(item.runId)
    );
  };
}

const INTERIM_NARRATION_START_RE =
  /^(?:now )?(?:let me|i(?:['’]ll| will| am|['’]m) (?:now |going to )?(?:check|read|look|inspect|run|search|edit|update|fix|test|verify|start|open|create|write|build|investigate|fetch|pull|push|commit|wait|watch|review|compare|trace|find|grep|scan|query|continue|proceed|try|clean|kill|stop)|i(?:['’]m| am) (?:now |still |currently )?(?:checking|reading|looking|inspecting|running|searching|editing|updating|fixing|testing|verifying|starting|opening|creating|writing|building|investigating|fetching|pulling|pushing|committing|waiting|watching|reviewing|comparing|tracing|finding|grepping|scanning|querying|continuing|proceeding|trying|cleaning|killing|stopping))\b/i;
// "Let me" also opens answers and sign-offs, such as "Let me be clear: ..." or "Let me know ...".
const ANSWER_OPENER_RE =
  /^(?:now )?let me\s+(?:just |briefly )?(?:take a (?:moment|second) to )?(?:know|be (?:clear|honest|direct|upfront|explicit)|summarize|explain|clarify|recap|answer|restate|reiterate)\b/i;

/** First-person progress notes such as "Let me check" or "I'm running". English only. */
export function looksLikeInterimNarration(text: string): boolean {
  const trimmed = text.trim();
  return INTERIM_NARRATION_START_RE.test(trimmed) && !ANSWER_OPENER_RE.test(trimmed);
}

/** Attempts and root turns belonging to this native conversation, even when a provider-thread row was reused. */
export function contextSessionRecords(
  records: Pick<OrchestrationV2ThreadProjection, "attempts" | "runs" | "providerTurns">,
  thread: OrchestrationV2ProviderThread,
) {
  const nativeId = thread.nativeThreadRef?.nativeId;
  const attemptsById = new Map(records.attempts.map((attempt) => [attempt.id, attempt]));
  const turnsById = new Map(records.providerTurns.map((turn) => [turn.id, turn]));
  const rootTurnsByAttempt = new Map(
    records.providerTurns.flatMap((turn) =>
      turn.runAttemptId !== null && attemptsById.get(turn.runAttemptId)?.rootNodeId === turn.nodeId
        ? [[turn.runAttemptId, turn] as const]
        : [],
    ),
  );
  const rolledBack = new Set(
    records.runs.filter((run) => run.status === "rolled_back").map((run) => run.id),
  );
  const attempts = records.attempts.filter((attempt) => {
    const turn =
      (attempt.providerTurnId === null ? undefined : turnsById.get(attempt.providerTurnId)) ??
      rootTurnsByAttempt.get(attempt.id);
    const destination = turn?.nativeThreadRef?.nativeId ?? attempt.nativeThreadId;
    return (
      attempt.providerThreadId === thread.id &&
      !rolledBack.has(attempt.runId) &&
      turn?.promptDropped !== true &&
      (nativeId === undefined || destination === undefined || destination === nativeId)
    );
  });
  const attemptIds = new Set(attempts.map((attempt) => attempt.id));
  const turns = records.providerTurns.filter((turn) => {
    if (turn.providerThreadId !== thread.id || turn.promptDropped) return false;
    const attempt = turn.runAttemptId === null ? undefined : attemptsById.get(turn.runAttemptId);
    return (
      (attempt === undefined ||
        (attemptIds.has(attempt.id) && attempt.rootNodeId === turn.nodeId)) &&
      (nativeId === undefined ||
        turn.nativeThreadRef === undefined ||
        turn.nativeThreadRef.nativeId === nativeId)
    );
  });
  const runIds = new Set(
    attempts.filter((attempt) => attempt.startedAt !== null).map((attempt) => attempt.runId),
  );
  const runs = records.runs.filter((run) => runIds.has(run.id));
  const turnIds = new Set(turns.map((turn) => turn.id));
  const includesItem = (
    item: Pick<OrchestrationV2TurnItem, "runId" | "providerThreadId" | "providerTurnId">,
  ) =>
    (item.runId === null ? item.providerThreadId === thread.id : runIds.has(item.runId)) &&
    (item.providerThreadId === null || item.providerThreadId === thread.id) &&
    (item.providerTurnId === null || turnIds.has(item.providerTurnId));
  return { runs, attempts, turns, includesItem };
}

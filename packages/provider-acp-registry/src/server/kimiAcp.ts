import type { OrchestrationV2ProviderFailure } from "@renaissancemind/contracts";
import { makeProviderFailure } from "@renaissancemind/provider-core/server/failure";
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type * as EffectAcpSchema from "effect-acp/compat";

const NATIVE_SESSION_ID = /^[\w-]+$/;
const READ_CHUNK_BYTES = 65_536;
const KIMI_MAX_CONTINUATION_RESUMES = 8;
const KIMI_CONTINUATION_RESUME_PROMPT =
  "Continue from the latest tool result and background task notification above and complete your current task. Do not restart finished work.";

const KimiWireRecord = Schema.fromJsonString(
  Schema.Struct({
    type: Schema.String,
    agentId: Schema.optional(Schema.String),
    reason: Schema.optional(Schema.String),
    continuation: Schema.optional(Schema.String),
    error: Schema.optional(
      Schema.Struct({
        code: Schema.optional(Schema.String),
        name: Schema.optional(Schema.NullOr(Schema.String)),
        message: Schema.optional(Schema.String),
        details: Schema.optional(
          Schema.NullOr(
            Schema.Struct({
              statusCode: Schema.optional(Schema.NullOr(Schema.Number)),
            }),
          ),
        ),
        retryable: Schema.optional(Schema.Boolean),
      }),
    ),
    event: Schema.optional(
      Schema.Struct({
        type: Schema.optional(Schema.String),
      }),
    ),
  }),
);
const decodeWireRecord = Schema.decodeUnknownOption(KimiWireRecord);

interface KimiTurnEnded {
  readonly reason: string;
  readonly continuation?: string | undefined;
  readonly error?:
    | {
        readonly code?: string | undefined;
        readonly name?: string | null | undefined;
        readonly message?: string | undefined;
        readonly details?: { readonly statusCode?: number | null | undefined } | null | undefined;
        readonly retryable?: boolean | undefined;
      }
    | undefined;
}

export interface KimiPromptOutcome {
  readonly failure: OrchestrationV2ProviderFailure;
  readonly resumeWith?: string;
  readonly restartRuntimeBeforeResume?: boolean;
  readonly maxResumes?: number;
  readonly silentResume?: boolean;
}

interface TrackedKimiSession {
  wirePath: string | undefined;
  offset: bigint;
  turnOpen: boolean;
}

class KimiTurnNotEnded extends Schema.TaggedError<KimiTurnNotEnded>()("KimiTurnNotEnded", {}) {}

const noOutcome = (
  _result: EffectAcpSchema.PromptResponse,
  _options?: { readonly retired?: boolean },
) => Effect.succeed<KimiPromptOutcome | undefined>(undefined);

/** Kimi Code >= 2.9.0 streams background-task notification turns over ACP after end_turn. */
export function kimiStreamsBackgroundTurns(
  initializeResult: EffectAcpSchema.InitializeResponse | undefined,
): boolean {
  const version = initializeResult?.agentInfo?.version;
  if (typeof version !== "string") return false;
  const match = /^(\d+)\.(\d+)\./.exec(version.trim());
  if (match === null) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 2 || (major === 2 && minor >= 9);
}

const KIMI_USAGE_LIMIT_NAME = /(?:QuotaExhausted|RateLimit)/i;
const KIMI_USAGE_LIMIT_MESSAGE =
  /\b(?:reached your (?:\S+\s+)?usage limit|usage limit(?: reached| exceeded)?|quota(?: has been)? exhausted|rate limit(?:ed| exceeded)?)\b/i;

export function isKimiUsageLimitMessage(message: string | undefined): boolean {
  return typeof message === "string" && KIMI_USAGE_LIMIT_MESSAGE.test(message);
}

// Kimi records 5-hour quota exhaustion as provider.api_error with 429 and APIProviderQuotaExhaustedError.
function isKimiUsageLimitError(error: KimiTurnEnded["error"]): boolean {
  if (error === undefined) return false;
  if (error.code === "provider.rate_limit" || error.code === "provider.quota_exhausted") {
    return true;
  }
  if (error.details?.statusCode === 429) return true;
  if (error.details?.statusCode === 402) return false;
  if (typeof error.name === "string" && KIMI_USAGE_LIMIT_NAME.test(error.name)) return true;
  return isKimiUsageLimitMessage(error.message);
}

function turnFailure(ended: KimiTurnEnded): OrchestrationV2ProviderFailure | undefined {
  if (ended.reason !== "failed") return undefined;
  const code = ended.error?.code;
  return makeProviderFailure({
    message: ended.error?.message ?? "Kimi stopped this turn because of an error.",
    code: code ?? null,
    class: isKimiUsageLimitError(ended.error)
      ? "usage_limit"
      : code === "provider.connection_error"
        ? "transport_error"
        : "provider_error",
    retryable: ended.error?.retryable ?? null,
  });
}

function busyBackgroundTurnFailure(): OrchestrationV2ProviderFailure {
  return makeProviderFailure({
    message:
      "Kimi was busy running an untracked background turn and dropped this prompt. Send a message to continue on a fresh Kimi runtime.",
    code: "turn.agent_busy",
    class: "provider_error",
    retryable: true,
  });
}

function splitContinuationOutcome(): KimiPromptOutcome {
  return {
    failure: makeProviderFailure({
      message:
        "Kimi split this turn for an internal background task notification. Send a message to continue on a fresh Kimi runtime.",
      code: "turn.split_continuation",
      class: "provider_error",
      retryable: true,
    }),
    resumeWith: KIMI_CONTINUATION_RESUME_PROMPT,
    restartRuntimeBeforeResume: true,
    maxResumes: KIMI_MAX_CONTINUATION_RESUMES,
    silentResume: true,
  };
}

function maybeTurnLifecycleLine(line: string): boolean {
  return (
    line.includes('"turn.ended"') ||
    line.includes('"turn.prompt"') ||
    line.includes('"step.begin"') ||
    line.includes('"context.append_message"') ||
    line.includes('"context.clear"')
  );
}

/**
 * Reads Kimi Code's main-agent `wire.jsonl` to catch turns that fail behind `end_turn`
 * and untracked post-settle background turns that cause `session/prompt` to return `end_turn` immediately.
 */
export const makeKimiSessionWatch = Effect.fn("KimiTurnOutcome.make")(function* (
  configuredHome: string | undefined,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sessionsDirectory = path.join(
    configuredHome || path.join(yield* HostProcess.HomeDirectory, ".kimi-code"),
    "sessions",
  );
  const trackedSessions = new Map<string, TrackedKimiSession>();

  const findWireForSession = (sessionId: string) => {
    const wirePath = (workspace: string) =>
      path.join(sessionsDirectory, workspace, sessionId, "agents", "main", "wire.jsonl");
    return fileSystem.readDirectory(sessionsDirectory).pipe(
      Effect.flatMap((workspaces) =>
        Effect.findFirst(workspaces, (workspace) => fileSystem.exists(wirePath(workspace))),
      ),
      Effect.map(Option.map(wirePath)),
      Effect.orElseSucceed(() => Option.none<string>()),
    );
  };

  const readCompleteLinesFrom = (wireFile: string, startOffset: bigint) =>
    Effect.scoped(
      Effect.gen(function* () {
        const info = yield* fileSystem.stat(wireFile);
        const initialOffset = info.size < startOffset ? 0n : startOffset;
        const file = yield* fileSystem.open(wireFile, { flag: "r" });
        const chunks: Array<Uint8Array> = [];
        let position = initialOffset;
        while (true) {
          const chunk = yield* file.readAlloc(READ_CHUNK_BYTES, { position });
          if (Option.isNone(chunk) || chunk.value.length === 0) break;
          chunks.push(chunk.value);
          position += BigInt(chunk.value.length);
        }
        const bytes = Buffer.concat(chunks);
        const complete = bytes.lastIndexOf(0x0a) + 1;
        return {
          reset: initialOffset === 0n && startOffset > 0n,
          nextOffset: initialOffset + BigInt(complete),
          text: complete > 0 ? bytes.subarray(0, complete).toString("utf8") : "",
        };
      }),
    );

  const scanWireTurnState = (
    text: string,
    initial: {
      turnOpen: boolean;
      preexistingOpenTurn: boolean;
      sawTurnStart: boolean;
      ended: KimiTurnEnded | undefined;
      continuationPersisted: boolean;
    },
  ) => {
    let { turnOpen, preexistingOpenTurn, sawTurnStart, ended, continuationPersisted } = initial;
    for (const line of text.split("\n")) {
      if (!maybeTurnLifecycleLine(line)) continue;
      const decoded = decodeWireRecord(line);
      if (Option.isNone(decoded)) continue;
      const record = decoded.value;
      if (record.agentId !== "main") continue;
      if (record.type === "turn.prompt") {
        turnOpen = true;
        sawTurnStart = true;
      } else if (record.type === "context.append_message") {
        if (ended?.continuation === "turn" && turnOpen) {
          continuationPersisted = true;
        }
      } else if (
        record.type === "context.append_loop_event" &&
        record.event?.type === "step.begin"
      ) {
        turnOpen = true;
        if (ended?.continuation === "turn") {
          continuationPersisted = true;
        }
      } else if (record.type === "context.clear") {
        turnOpen = false;
        preexistingOpenTurn = false;
      } else if (record.type === "turn.ended") {
        turnOpen = false;
        if (!preexistingOpenTurn || sawTurnStart) {
          ended = {
            reason: record.reason ?? "completed",
            ...(record.continuation === undefined ? {} : { continuation: record.continuation }),
            ...(record.error === undefined ? {} : { error: record.error }),
          };
          continuationPersisted = false;
        } else {
          preexistingOpenTurn = false;
        }
      }
    }
    return { turnOpen, preexistingOpenTurn, sawTurnStart, ended, continuationPersisted };
  };

  const syncTrackedSession = Effect.fnUntraced(function* (
    sessionId: string,
    tracked: TrackedKimiSession,
  ) {
    const wireFile =
      tracked.wirePath ?? Option.getOrUndefined(yield* findWireForSession(sessionId));
    if (wireFile === undefined) return tracked;
    tracked.wirePath = wireFile;
    const read = yield* readCompleteLinesFrom(wireFile, tracked.offset).pipe(
      Effect.orElseSucceed(() => undefined),
    );
    if (read === undefined) return tracked;
    const scanned = scanWireTurnState(read.text, {
      turnOpen: read.reset ? false : tracked.turnOpen,
      preexistingOpenTurn: false,
      sawTurnStart: false,
      ended: undefined,
      continuationPersisted: false,
    });
    tracked.offset = read.nextOffset;
    tracked.turnOpen = scanned.turnOpen;
    return tracked;
  });

  const shouldRestartBeforeTurn = Effect.fn("KimiTurnOutcome.shouldRestartBeforeTurn")(function* (
    sessionId: string,
  ) {
    if (!NATIVE_SESSION_ID.test(sessionId)) return false;
    const tracked = trackedSessions.get(sessionId);
    if (tracked === undefined) return false;
    const updated = yield* syncTrackedSession(sessionId, tracked);
    if (!updated.turnOpen) return false;
    trackedSessions.delete(sessionId);
    yield* Effect.logWarning(
      "Kimi session has an unfinished background turn; restarting runtime before next prompt.",
      { sessionId },
    );
    return true;
  });

  const watchPromptOutcome = Effect.fn("KimiTurnOutcome.watch")(function* (
    sessionId: string,
    options?: {
      readonly freshSession?: boolean;
      readonly initializeResult?: EffectAcpSchema.InitializeResponse | undefined;
    },
  ) {
    if (!NATIVE_SESSION_ID.test(sessionId)) return noOutcome;
    const streamsBackgroundTurns = kimiStreamsBackgroundTurns(options?.initializeResult);
    const existing = options?.freshSession === true ? undefined : trackedSessions.get(sessionId);
    const before =
      existing?.wirePath !== undefined
        ? Option.some(existing.wirePath)
        : yield* findWireForSession(sessionId);
    let wasOpenAtStart = false;
    let startOffset = 0n;
    if (existing !== undefined) {
      const synced = yield* syncTrackedSession(sessionId, existing);
      wasOpenAtStart = synced.turnOpen;
      startOffset = synced.offset;
    } else if (Option.isSome(before)) {
      startOffset = yield* fileSystem.stat(before.value).pipe(
        Effect.map((info) => info.size),
        Effect.orElseSucceed(() => 0n),
      );
    }
    const tracked: TrackedKimiSession = existing ?? {
      wirePath: Option.getOrUndefined(before),
      offset: startOffset,
      turnOpen: wasOpenAtStart,
    };
    trackedSessions.set(sessionId, tracked);

    return Effect.fn("KimiTurnOutcome.check")(function* (
      result: EffectAcpSchema.PromptResponse,
      checkOptions?: { readonly retired?: boolean },
    ) {
      if (result.stopReason !== "end_turn") {
        yield* syncTrackedSession(sessionId, tracked);
        return undefined;
      }
      // A new session's log can first appear with its first prompt.
      const wire = Option.isSome(before) ? before : yield* findWireForSession(sessionId);
      if (Option.isNone(wire)) return undefined;
      tracked.wirePath = wire.value;
      let offset = startOffset;
      let turnOpen = wasOpenAtStart;
      let preexistingOpenTurn = wasOpenAtStart;
      let sawTurnStart = false;
      let ended: KimiTurnEnded | undefined;
      let continuationPersisted = false;
      const isHiddenSplitContinuation = (candidate: KimiTurnEnded) =>
        checkOptions?.retired !== true &&
        !streamsBackgroundTurns &&
        candidate.reason === "completed" &&
        candidate.continuation === "turn";
      // Each poll decodes only the complete lines appended since the last one.
      const readAppended = Effect.gen(function* () {
        const read = yield* readCompleteLinesFrom(wire.value, offset);
        if (read.reset) {
          turnOpen = false;
          preexistingOpenTurn = false;
          continuationPersisted = false;
        }
        offset = read.nextOffset;
        const scanned = scanWireTurnState(read.text, {
          turnOpen,
          preexistingOpenTurn,
          sawTurnStart,
          ended,
          continuationPersisted,
        });
        turnOpen = scanned.turnOpen;
        preexistingOpenTurn = scanned.preexistingOpenTurn;
        sawTurnStart = scanned.sawTurnStart;
        ended = scanned.ended;
        continuationPersisted = scanned.continuationPersisted;
        tracked.offset = offset;
        tracked.turnOpen = turnOpen;
        if (ended === undefined || (isHiddenSplitContinuation(ended) && !continuationPersisted)) {
          return yield* new KimiTurnNotEnded();
        }
        return ended;
      });
      // Kimi writes `turn.ended` on a microtask after it answers the prompt.
      return yield* readAppended.pipe(
        Effect.retry({
          times: 40,
          schedule: Schedule.spaced("50 millis"),
          while: (error) => error._tag === "KimiTurnNotEnded",
        }),
        Effect.flatMap((outcome): Effect.Effect<KimiPromptOutcome | undefined> => {
          const failure = turnFailure(outcome);
          if (failure !== undefined) {
            trackedSessions.delete(sessionId);
            return Effect.succeed({ failure });
          }
          if (isHiddenSplitContinuation(outcome)) {
            trackedSessions.delete(sessionId);
            return Effect.logInfo(
              "Kimi ended turn with an invisible background-task continuation; restarting runtime to resume turn.",
              { sessionId },
            ).pipe(Effect.as(splitContinuationOutcome()));
          }
          return Effect.undefined;
        }),
        Effect.catch((): Effect.Effect<KimiPromptOutcome | undefined> => {
          if (ended !== undefined && isHiddenSplitContinuation(ended)) {
            trackedSessions.delete(sessionId);
            return Effect.logWarning(
              "Kimi ended turn with continuation=turn; restarting runtime to resume turn.",
              { sessionId },
            ).pipe(Effect.as(splitContinuationOutcome()));
          }
          if (checkOptions?.retired !== true && (turnOpen || wasOpenAtStart)) {
            trackedSessions.delete(sessionId);
            return Effect.logWarning(
              "Kimi returned end_turn while a background turn remained open; marking turn failed so the runtime restarts.",
              { sessionId },
            ).pipe(Effect.as({ failure: busyBackgroundTurnFailure() }));
          }
          return Effect.logWarning("Kimi's session log has no outcome for this turn.").pipe(
            Effect.as(undefined),
          );
        }),
      );
    });
  });

  const hasPendingReply = Effect.fn("KimiTurnOutcome.hasPendingReply")(function* (
    sessionId: string,
  ) {
    if (!NATIVE_SESSION_ID.test(sessionId)) return false;
    const tracked = trackedSessions.get(sessionId);
    if (tracked === undefined) return false;
    const updated = yield* syncTrackedSession(sessionId, tracked);
    return updated.turnOpen;
  });

  return {
    hasPendingReply,
    shouldRestartBeforeTurn,
    watchPromptOutcome,
  };
});

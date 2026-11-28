import type { OrchestrationV2ProviderFailure } from "@t3tools/contracts";
import { makeProviderFailure } from "@t3tools/provider-core/server/failure";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type * as EffectAcpSchema from "effect-acp/compat";

const NATIVE_SESSION_ID = /^[\w-]+$/;
const READ_CHUNK_BYTES = 65_536;

const KimiWireRecord = Schema.fromJsonString(
  Schema.Struct({
    type: Schema.String,
    agentId: Schema.optional(Schema.String),
    reason: Schema.optional(Schema.String),
    error: Schema.optional(
      Schema.Struct({
        code: Schema.optional(Schema.String),
        message: Schema.optional(Schema.String),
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
  readonly error?:
    | {
        readonly code?: string | undefined;
        readonly message?: string | undefined;
        readonly retryable?: boolean | undefined;
      }
    | undefined;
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
) => Effect.succeed<OrchestrationV2ProviderFailure | undefined>(undefined);

function turnFailure(ended: KimiTurnEnded): OrchestrationV2ProviderFailure | undefined {
  if (ended.reason !== "failed") return undefined;
  const code = ended.error?.code;
  return makeProviderFailure({
    message: ended.error?.message ?? "Kimi stopped this turn because of an error.",
    code: code ?? null,
    class:
      code === "provider.rate_limit"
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

function maybeTurnLifecycleLine(line: string): boolean {
  return (
    line.includes('"turn.ended"') ||
    line.includes('"turn.prompt"') ||
    line.includes('"step.begin"') ||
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
    },
  ) => {
    let { turnOpen, preexistingOpenTurn, sawTurnStart, ended } = initial;
    for (const line of text.split("\n")) {
      if (!maybeTurnLifecycleLine(line)) continue;
      const decoded = decodeWireRecord(line);
      if (Option.isNone(decoded)) continue;
      const record = decoded.value;
      if (record.agentId !== "main") continue;
      if (record.type === "turn.prompt") {
        turnOpen = true;
        sawTurnStart = true;
      } else if (
        record.type === "context.append_loop_event" &&
        record.event?.type === "step.begin"
      ) {
        turnOpen = true;
      } else if (record.type === "context.clear") {
        turnOpen = false;
        preexistingOpenTurn = false;
      } else if (record.type === "turn.ended") {
        turnOpen = false;
        if (!preexistingOpenTurn || sawTurnStart) {
          ended = {
            reason: record.reason ?? "completed",
            ...(record.error === undefined ? {} : { error: record.error }),
          };
        } else {
          preexistingOpenTurn = false;
        }
      }
    }
    return { turnOpen, preexistingOpenTurn, sawTurnStart, ended };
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
    options?: { readonly freshSession?: boolean },
  ) {
    if (!NATIVE_SESSION_ID.test(sessionId)) return noOutcome;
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
      // Each poll decodes only the complete lines appended since the last one.
      const readAppended = Effect.gen(function* () {
        const read = yield* readCompleteLinesFrom(wire.value, offset);
        if (read.reset) {
          turnOpen = false;
          preexistingOpenTurn = false;
        }
        offset = read.nextOffset;
        const scanned = scanWireTurnState(read.text, {
          turnOpen,
          preexistingOpenTurn,
          sawTurnStart,
          ended,
        });
        turnOpen = scanned.turnOpen;
        preexistingOpenTurn = scanned.preexistingOpenTurn;
        sawTurnStart = scanned.sawTurnStart;
        ended = scanned.ended;
        tracked.offset = offset;
        tracked.turnOpen = turnOpen;
        if (ended === undefined) return yield* new KimiTurnNotEnded();
        return ended;
      });
      // Kimi writes `turn.ended` on a microtask after it answers the prompt.
      return yield* readAppended.pipe(
        Effect.retry({
          times: 40,
          schedule: Schedule.spaced("50 millis"),
          while: (error) => error._tag === "KimiTurnNotEnded",
        }),
        Effect.map((outcome) => {
          const failure = turnFailure(outcome);
          if (failure !== undefined) {
            trackedSessions.delete(sessionId);
          }
          return failure;
        }),
        Effect.catch(() => {
          if (checkOptions?.retired !== true && (turnOpen || wasOpenAtStart)) {
            trackedSessions.delete(sessionId);
            return Effect.logWarning(
              "Kimi returned end_turn while a background turn remained open; marking turn failed so the runtime restarts.",
              { sessionId },
            ).pipe(Effect.as(busyBackgroundTurnFailure()));
          }
          return Effect.logWarning("Kimi's session log has no outcome for this turn.").pipe(
            Effect.as(undefined),
          );
        }),
      );
    });
  });

  return {
    shouldRestartBeforeTurn,
    watchPromptOutcome,
  };
});

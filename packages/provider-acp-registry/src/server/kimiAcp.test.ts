import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";

import { kimiStreamsBackgroundTurns, makeKimiSessionWatch } from "./kimiAcp.ts";

const SESSION_ID = "session_06abd65a-ab8c-4f7a-a504-9b105fc7cd0d";
const endTurn = { stopReason: "end_turn" } as const;
const initWithVersion = (version: string) =>
  ({ protocolVersion: 1, agentInfo: { name: "Kimi Code CLI", version } }) as const;
// Records trimmed from Kimi Code 2.5.3's wire.jsonl after the follow-up model request failed.
const failedTurn = (turnId: number) =>
  JSON.stringify({
    type: "turn.ended",
    agentId: "main",
    turnId,
    reason: "failed",
    error: {
      code: "provider.overloaded",
      message: "upstream overloaded",
      name: "APIProviderOverloadedError",
      details: { statusCode: 500 },
      retryable: true,
    },
    durationMs: 138873,
    time: 1794813146537,
  }) + "\n";
const completedTurn = (turnId: number, continuation?: "turn" | "background" | "none") =>
  JSON.stringify({
    type: "turn.ended",
    agentId: "main",
    turnId,
    reason: "completed",
    ...(continuation === undefined ? {} : { continuation }),
  }) + "\n";
const backgroundTaskPrompt = (taskId: string) =>
  JSON.stringify({
    type: "turn.prompt",
    agentId: "main",
    input: [
      {
        type: "text",
        text: `<notification id="task:${taskId}:failed" category="task" type="task.failed">`,
      },
    ],
  }) + "\n";
const appendedUserMessage = (text: string) =>
  JSON.stringify({
    type: "context.append_message",
    agentId: "main",
    message: { role: "user", content: [{ type: "text", text }] },
  }) + "\n";
const stepBegin = (turnId: number, step: number) =>
  JSON.stringify({
    type: "context.append_loop_event",
    agentId: "main",
    event: { type: "step.begin", turnId: String(turnId), step },
  }) + "\n";

it.layer(NodeServices.layer)("makeKimiSessionWatch", (it) => {
  it.effect("fails only the turn this prompt ended, once Kimi writes its outcome", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fileSystem.makeTempDirectoryScoped();
      const agentDirectory = path.join(home, "sessions", "wd_proj_1", SESSION_ID, "agents", "main");
      yield* fileSystem.makeDirectory(agentDirectory, { recursive: true });
      const wire = path.join(agentDirectory, "wire.jsonl");
      // An earlier turn's failure is history, not this prompt's outcome.
      yield* fileSystem.writeFileString(wire, failedTurn(0));
      const append = (text: string) => fileSystem.writeFileString(wire, text, { flag: "a" });
      // Signals once a poll has closed the log, so the check is already waiting for its next poll.
      const polls = yield* Queue.unbounded<void>();
      const sessionWatch = yield* makeKimiSessionWatch(home).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fileSystem,
          open: (path, options) =>
            Effect.addFinalizer(() => Queue.offer(polls, undefined)).pipe(
              Effect.andThen(fileSystem.open(path, options)),
            ),
        }),
      );

      const completed = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: true });
      yield* append(completedTurn(1));
      assert.isUndefined(yield* completed(endTurn));
      yield* Queue.take(polls);

      // Kimi answers the prompt before `turn.ended` reaches disk.
      const failed = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: false });
      yield* Queue.take(polls);
      yield* append(failedTurn(2).slice(0, 40));
      const pending = yield* failed(endTurn).pipe(Effect.forkChild);
      yield* Queue.take(polls);
      yield* append(failedTurn(2).slice(40));
      yield* TestClock.adjust("50 millis");
      assert.deepStrictEqual(yield* Fiber.join(pending), {
        failure: {
          class: "provider_error",
          message: "upstream overloaded",
          code: "provider.overloaded",
          retryable: true,
        },
      });
    }),
  );

  it.effect(
    "requests a runtime restart before the next turn when a background turn stays open",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fileSystem.makeTempDirectoryScoped();
        const agentDirectory = path.join(
          home,
          "sessions",
          "wd_proj_1",
          SESSION_ID,
          "agents",
          "main",
        );
        yield* fileSystem.makeDirectory(agentDirectory, { recursive: true });
        const wire = path.join(agentDirectory, "wire.jsonl");
        const append = (text: string) => fileSystem.writeFileString(wire, text, { flag: "a" });

        const sessionWatch = yield* makeKimiSessionWatch(home);

        // Turn 0 settles cleanly, then Kimi immediately starts an untracked background turn.
        const turn0 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: true });
        yield* append(completedTurn(0));
        assert.isUndefined(yield* turn0(endTurn));
        assert.isFalse(yield* sessionWatch.shouldRestartBeforeTurn(SESSION_ID));

        yield* append(backgroundTaskPrompt("bash-1") + stepBegin(1, 1));
        assert.isTrue(yield* sessionWatch.shouldRestartBeforeTurn(SESSION_ID));

        // After restarting into a fresh session, the pre-restart orphan turn on disk must not re-trigger a restart.
        const afterRestart = yield* sessionWatch.watchPromptOutcome(SESSION_ID, {
          freshSession: true,
        });
        yield* append(completedTurn(2));
        assert.isUndefined(yield* afterRestart(endTurn));
        assert.isFalse(yield* sessionWatch.shouldRestartBeforeTurn(SESSION_ID));

        // If a background turn starts AND finishes before the next user message, no restart is needed.
        yield* append(backgroundTaskPrompt("bash-2") + stepBegin(3, 1) + completedTurn(3));
        assert.isFalse(yield* sessionWatch.shouldRestartBeforeTurn(SESSION_ID));
      }),
  );

  it.effect(
    "fails with turn.agent_busy when Kimi returns end_turn while a background turn is open",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fileSystem.makeTempDirectoryScoped();
        const agentDirectory = path.join(
          home,
          "sessions",
          "wd_proj_1",
          SESSION_ID,
          "agents",
          "main",
        );
        yield* fileSystem.makeDirectory(agentDirectory, { recursive: true });
        const wire = path.join(agentDirectory, "wire.jsonl");
        const append = (text: string) => fileSystem.writeFileString(wire, text, { flag: "a" });
        const polls = yield* Queue.unbounded<void>();
        const sessionWatch = yield* makeKimiSessionWatch(home).pipe(
          Effect.provideService(FileSystem.FileSystem, {
            ...fileSystem,
            open: (filePath, options) =>
              Effect.addFinalizer(() => Queue.offer(polls, undefined)).pipe(
                Effect.andThen(fileSystem.open(filePath, options)),
              ),
          }),
        );
        const exhaustOutcomePolls = <A, E>(fiber: Fiber.Fiber<A, E>) =>
          Effect.gen(function* () {
            // 1 initial attempt + 40 retries = 41 file opens before retry exhausts.
            for (let i = 0; i < 40; i++) {
              yield* Queue.take(polls);
              yield* TestClock.adjust("50 millis");
            }
            yield* Queue.take(polls);
            return yield* Fiber.join(fiber);
          });

        // Turn 0 completes normally.
        const turn0 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: true });
        yield* append(completedTurn(0));
        assert.isUndefined(yield* turn0(endTurn));
        yield* Queue.take(polls);

        // Race: a background turn opens right as Turn 1 is dispatched, and Kimi immediately returns end_turn
        // without running Turn 1.
        const turn1 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: false });
        yield* Queue.take(polls);
        yield* append(backgroundTaskPrompt("bash-race") + stepBegin(1, 1));
        const pending = yield* turn1(endTurn).pipe(Effect.forkChild);
        const outcome = yield* exhaustOutcomePolls(pending);
        assert.isDefined(outcome);
        assert.strictEqual(outcome?.failure.code, "turn.agent_busy");
        assert.strictEqual(outcome?.failure.retryable, true);

        // Inactivity retirement (`retired: true`) leaves the watchdog's own timeout message intact.
        const turn2 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: true });
        yield* append(backgroundTaskPrompt("bash-hang") + stepBegin(2, 1));
        const retiredPending = yield* turn2(endTurn, { retired: true }).pipe(Effect.forkChild);
        assert.isUndefined(yield* exhaustOutcomePolls(retiredPending));

        // Built-in slash commands write no turn events and no open turn exists -> succeed cleanly.
        const turn3 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: true });
        const slashPending = yield* turn3(endTurn).pipe(Effect.forkChild);
        assert.isUndefined(yield* exhaustOutcomePolls(slashPending));
      }),
  );

  it.effect(
    "requests runtime restart and resume on Kimi < 2.9.0 when turn.ended has continuation=turn",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fileSystem.makeTempDirectoryScoped();
        const agentDirectory = path.join(
          home,
          "sessions",
          "wd_proj_1",
          SESSION_ID,
          "agents",
          "main",
        );
        yield* fileSystem.makeDirectory(agentDirectory, { recursive: true });
        const wire = path.join(agentDirectory, "wire.jsonl");
        const append = (text: string) => fileSystem.writeFileString(wire, text, { flag: "a" });
        const polls = yield* Queue.unbounded<void>();
        const sessionWatch = yield* makeKimiSessionWatch(home).pipe(
          Effect.provideService(FileSystem.FileSystem, {
            ...fileSystem,
            open: (filePath, options) =>
              Effect.addFinalizer(() => Queue.offer(polls, undefined)).pipe(
                Effect.andThen(fileSystem.open(filePath, options)),
              ),
          }),
        );

        assert.isFalse(kimiStreamsBackgroundTurns(initWithVersion("2.8.1")));
        assert.isTrue(kimiStreamsBackgroundTurns(initWithVersion("2.9.0-canary.20261127")));
        assert.isTrue(kimiStreamsBackgroundTurns(initWithVersion("2.9.0")));
        assert.isTrue(kimiStreamsBackgroundTurns(initWithVersion("3.0.0")));

        // Kimi 2.8.1 splits the turn for a completed background task notification.
        const turn0 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, {
          freshSession: true,
          initializeResult: initWithVersion("2.8.1"),
        });
        yield* append(completedTurn(0, "turn"));
        const pending = yield* turn0(endTurn).pipe(Effect.forkChild);
        // Poll 1 sees turn.ended(continuation=turn) and waits until the notification is persisted.
        yield* Queue.take(polls);
        yield* append(
          backgroundTaskPrompt("bash-1") + appendedUserMessage('<notification id="task:bash-1">'),
        );
        yield* TestClock.adjust("50 millis");
        const splitOutcome = yield* Fiber.join(pending);
        assert.isDefined(splitOutcome);
        assert.strictEqual(splitOutcome?.failure.code, "turn.split_continuation");
        assert.strictEqual(splitOutcome?.restartRuntimeBeforeResume, true);
        assert.strictEqual(splitOutcome?.silentResume, true);
        assert.isDefined(splitOutcome?.resumeWith);

        // continuation=background keeps the background process alive and settles cleanly.
        const turn1 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, {
          freshSession: true,
          initializeResult: initWithVersion("2.8.1"),
        });
        yield* append(completedTurn(1, "background"));
        assert.isUndefined(yield* turn1(endTurn));

        // Kimi >= 2.9.0 streams background turns natively, so it does not restart-resume;
        // hasPendingReply reports the open continuation turn instead.
        const turn2 = yield* sessionWatch.watchPromptOutcome(SESSION_ID, {
          freshSession: true,
          initializeResult: initWithVersion("2.9.0-canary.20261127"),
        });
        yield* append(completedTurn(2, "turn") + backgroundTaskPrompt("bash-2") + stepBegin(3, 1));
        assert.isUndefined(yield* turn2(endTurn));
        assert.isTrue(yield* sessionWatch.hasPendingReply(SESSION_ID));
        yield* append(completedTurn(3, "none"));
        assert.isFalse(yield* sessionWatch.hasPendingReply(SESSION_ID));
      }),
  );

  it.effect(
    "classifies Kimi quota exhaustion and 429 responses as usage_limit while leaving billing/5xx errors as provider_error",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fileSystem.makeTempDirectoryScoped();
        const agentDirectory = path.join(
          home,
          "sessions",
          "wd_proj_1",
          SESSION_ID,
          "agents",
          "main",
        );
        yield* fileSystem.makeDirectory(agentDirectory, { recursive: true });
        const wire = path.join(agentDirectory, "wire.jsonl");
        const append = (text: string) => fileSystem.writeFileString(wire, text, { flag: "a" });
        const sessionWatch = yield* makeKimiSessionWatch(home);

        const cases = [
          {
            error: {
              code: "provider.api_error",
              name: "APIProviderQuotaExhaustedError",
              message:
                "You've reached your 5-hour usage limit. Your quota will reset when the current 5-hour window ends.",
              details: { requestId: null, statusCode: 429, traceId: "trace-1" },
              retryable: false,
            },
            expectedClass: "usage_limit",
          },
          {
            error: {
              code: "provider.api_error",
              message: "Too many requests",
              details: { statusCode: 429 },
              retryable: true,
            },
            expectedClass: "usage_limit",
          },
          {
            error: {
              code: "provider.api_error",
              message: "You've reached your 5-hour usage limit.",
              retryable: false,
            },
            expectedClass: "usage_limit",
          },
          {
            error: {
              code: "provider.api_error",
              message: "Insufficient balance; usage limit requires top-up.",
              details: { statusCode: 402 },
              retryable: false,
            },
            expectedClass: "provider_error",
          },
        ] as const;

        for (const [index, entry] of cases.entries()) {
          const check = yield* sessionWatch.watchPromptOutcome(SESSION_ID, { freshSession: true });
          yield* append(
            JSON.stringify({
              type: "turn.ended",
              agentId: "main",
              turnId: index,
              reason: "failed",
              error: entry.error,
              continuation: "none",
            }) + "\n",
          );
          const outcome = yield* check(endTurn);
          assert.strictEqual(outcome?.failure.class, entry.expectedClass);
          assert.strictEqual(outcome?.failure.code, entry.error.code);
          assert.strictEqual(outcome?.failure.retryable, entry.error.retryable);
        }
      }),
  );
});

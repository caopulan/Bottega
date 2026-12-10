import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ThreadId,
  type OpenClawBotOrigin,
  type OpenClawVisibleSession,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as BotHandlers from "./handlers.ts";
import { BotToolkit, OpenClawRuntime, type ProjectOpenClaw } from "./tools.ts";

const threadId = ThreadId.make("thread:openclaw-notify");
const chatKey = `agent:main:t3-chat-${"a".repeat(64)}`;
const modes = { runtimeMode: "full-access", interactionMode: "default" } as const;
const thread = liveThreadShell(threadId, modes);

const scope: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("env-local"),
  thread: {
    threadId,
    providerSessionId: "provider-session",
    providerInstanceId: thread.providerInstanceId,
  },
  requestNamespace: "provider-session",
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 0,
};

function makeHarness(initialOrigin: OpenClawBotOrigin | null) {
  const notified: Array<Parameters<ProjectOpenClaw["notifySession"]>[0]> = [];
  const sessions: OpenClawVisibleSession[] = [
    {
      agentId: "main",
      sessionKey: chatKey,
      kind: "chat",
      title: "新开的会话",
      updatedAt: 2000,
      active: false,
    },
    {
      agentId: "main",
      sessionKey: "agent:main:main",
      kind: "main",
      title: "笨笨",
      updatedAt: 1000,
      active: false,
    },
  ];
  const openClaw: ProjectOpenClaw = {
    directory: () => Stream.empty,
    assign: () => Effect.die("unused"),
    source: () => Stream.empty,
    recordThreadOrigin: () => Effect.succeed(true),
    getThreadOrigin: () => Effect.succeed(initialOrigin),
    visibleSessions: (input) =>
      Effect.succeed({
        bindingId: "gw-1",
        origin: initialOrigin,
        sessions: sessions.slice(0, input.limit ?? 20),
      }),
    notifySession: (input) =>
      Effect.sync(() => {
        notified.push(input);
        return {
          bindingId: "gw-1",
          agentId: input.agentId ?? initialOrigin?.agentId ?? "main",
          sessionKey: input.sessionKey ?? initialOrigin?.sessionKey ?? "agent:main:main",
          runId: "run-notify-1",
          status: input.status,
        };
      }),
  };

  const dependencies = Layer.mergeAll(
    Layer.succeed(McpInvocationContext.McpInvocationContext, scope),
    Layer.succeed(Threads.ThreadManagementService, {
      getThreadShell: (id: ThreadId) => Effect.succeed(id === threadId ? thread : null),
    } as unknown as Threads.ThreadManagementService["Service"]),
    Layer.succeed(OpenClawRuntime, openClaw),
  );
  const layer = McpToolAccess.HandlersLayer.layer(BotHandlers.layer).pipe(
    Layer.provideMerge(dependencies),
  );
  return { layer, notified };
}

it.effect("lists visible sessions and replies to the recorded originating bot session", () =>
  Effect.gen(function* () {
    const { layer, notified } = makeHarness({ agentId: "main", sessionKey: chatKey });
    const result = yield* Effect.gen(function* () {
      const toolkit = yield* BotToolkit;
      const listed = (yield* toolkit
        .handle("bottega_openclaw_sessions", { agentId: "main" })
        .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
      const sent = (yield* toolkit
        .handle("bottega_openclaw_notify", {
          message: "任务已完成",
          status: "completed",
        })
        .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
      return { listed, sent };
    }).pipe(Effect.provide(layer));

    expect(result.listed?.isFailure).toBe(false);
    expect(result.listed?.result).toEqual({
      bindingId: "gw-1",
      origin: { agentId: "main", sessionKey: chatKey },
      sessions: [
        expect.objectContaining({ sessionKey: chatKey, kind: "chat" }),
        expect.objectContaining({ sessionKey: "agent:main:main", kind: "main" }),
      ],
    });
    expect(result.sent?.isFailure).toBe(false);
    expect(result.sent?.result).toEqual({
      bindingId: "gw-1",
      agentId: "main",
      sessionKey: chatKey,
      runId: "run-notify-1",
      status: "completed",
    });
    expect(notified).toEqual([
      {
        sourceThreadId: threadId,
        message: "任务已完成",
        status: "completed",
      },
    ]);
  }),
);

it.effect(
  "requires an explicit target when no origin exists and forwards explicit bot/session overrides",
  () =>
    Effect.gen(function* () {
      const { layer, notified } = makeHarness(null);
      const outcome = yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        const missing = (yield* toolkit
          .handle("bottega_openclaw_notify", {
            message: "无默认来源",
            status: "update",
          })
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        const explicit = (yield* toolkit
          .handle("bottega_openclaw_notify", {
            agentId: "main",
            sessionKey: chatKey,
            message: "定向发往指定会话",
            status: "completed",
            requestId: "req-explicit",
          })
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        return { missing, explicit };
      }).pipe(Effect.provide(layer));

      expect(outcome.missing?.isFailure).toBe(true);
      expect(outcome.explicit?.isFailure).toBe(false);
      expect(outcome.explicit?.result).toEqual({
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: chatKey,
        runId: "run-notify-1",
        status: "completed",
      });
      expect(notified).toEqual([
        {
          sourceThreadId: threadId,
          agentId: "main",
          sessionKey: chatKey,
          message: "定向发往指定会话",
          status: "completed",
          requestId: "req-explicit",
        },
      ]);
    }),
);

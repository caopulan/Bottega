import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  OpenClawError,
  OrchestratorMcpFailure,
  ThreadId,
  type OpenClawDirectory,
  type OpenClawPeerNotifyInput,
  type OpenClawPeerSessionsInput,
  type OpenClawStoredThreadOrigin,
  type OpenClawVisibleSession,
  type OrchestrationV2LinkedSender,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as BotHandlers from "./handlers.ts";
import {
  BotToolkit,
  CollaborationPeerRuntime,
  CollaborationRuntime,
  OpenClawPeerGateway,
  type OpenClawPeerGatewayService,
  OpenClawRuntime,
  type ProjectOpenClaw,
} from "./tools.ts";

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

const readyDirectory: typeof OpenClawDirectory.Type = {
  state: "ready",
  auth: "token",
  bindingId: "gw-1",
  url: "ws://127.0.0.1:18789",
  consoleUrl: null,
  publicConsoleUrl: null,
  detail: null,
  scopes: ["operator.read", "operator.write"],
  agents: [{ id: "main", name: "笨笨", mainSessionKey: "agent:main:main" }],
};

const unconfiguredDirectory: typeof OpenClawDirectory.Type = {
  ...readyDirectory,
  state: "unconfigured",
  auth: null,
  bindingId: null,
  url: null,
  scopes: [],
  agents: [],
};

function makeHarness(
  initialOrigin: OpenClawStoredThreadOrigin | null,
  options?: {
    readonly localReady?: boolean;
    readonly peerGateway?: OpenClawPeerGatewayService | null;
    readonly collaboration?: (typeof CollaborationRuntime)["Service"];
    readonly collaborationPeer?: (typeof CollaborationPeerRuntime)["Service"];
    readonly invocationScope?: McpInvocationContext.McpInvocationScope;
  },
) {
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
  const localReady = options?.localReady ?? true;
  const openClaw: ProjectOpenClaw = {
    directory: () => Stream.make(localReady ? readyDirectory : unconfiguredDirectory),
    assign: () => Effect.die("unused"),
    source: () => Stream.empty,
    recordThreadOrigin: () => Effect.succeed(true),
    getThreadOrigin: () => Effect.succeed(initialOrigin),
    visibleSessions: (input) =>
      localReady
        ? Effect.succeed({
            bindingId: "gw-1",
            origin:
              input.originOverride !== undefined
                ? input.originOverride
                : initialOrigin && !initialOrigin.environmentId
                  ? { agentId: initialOrigin.agentId, sessionKey: initialOrigin.sessionKey }
                  : null,
            sessions: sessions.slice(0, input.limit ?? 20),
          })
        : Effect.fail(new OpenClawError({ reason: "unconfigured" })),
    notifySession: (input) =>
      localReady
        ? Effect.sync(() => {
            notified.push(input);
            const useOrigin =
              !input.agentId && !input.sessionKey && initialOrigin && !initialOrigin.environmentId;
            return {
              bindingId: "gw-1",
              agentId: input.agentId ?? (useOrigin ? initialOrigin.agentId : "main"),
              sessionKey:
                input.sessionKey ?? (useOrigin ? initialOrigin.sessionKey : "agent:main:main"),
              runId: "run-notify-1",
              status: input.status,
            };
          })
        : Effect.fail(new OpenClawError({ reason: "unconfigured" })),
  };

  const dependencies = Layer.mergeAll(
    Layer.succeed(McpInvocationContext.McpInvocationContext, options?.invocationScope ?? scope),
    Layer.succeed(Threads.ThreadManagementService, {
      getThreadShell: (id: ThreadId) => Effect.succeed(id === threadId ? thread : null),
    } as unknown as Threads.ThreadManagementService["Service"]),
    Layer.succeed(OpenClawRuntime, openClaw),
    Layer.succeed(OpenClawPeerGateway, options?.peerGateway ?? null),
    Layer.succeed(CollaborationRuntime, options?.collaboration ?? null),
    Layer.succeed(CollaborationPeerRuntime, options?.collaborationPeer ?? null),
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
      environmentId: scope.environmentId,
      origin: expect.objectContaining({ agentId: "main", sessionKey: chatKey }),
      sessions: [
        expect.objectContaining({
          sessionKey: chatKey,
          kind: "chat",
          link: `[新开的会话](bottega://openclaw/env-local/chat?bindingId=gw-1&agentId=main&sessionKey=${encodeURIComponent(chatKey)})`,
        }),
        expect.objectContaining({ sessionKey: "agent:main:main", kind: "main" }),
      ],
    });
    expect(result.sent?.isFailure).toBe(false);
    expect(result.sent?.result).toEqual({
      environmentId: scope.environmentId,
      link: expect.stringContaining(`sessionKey=${encodeURIComponent(chatKey)}`),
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
  "falls back to the default bot when no origin exists and forwards explicit bot/session overrides",
  () =>
    Effect.gen(function* () {
      const { layer, notified } = makeHarness(null);
      const outcome = yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        const defaultTarget = (yield* toolkit
          .handle("bottega_openclaw_notify", {
            message: "无默认来源，发往默认主助手",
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
        return { defaultTarget, explicit };
      }).pipe(Effect.provide(layer));

      expect(outcome.defaultTarget?.isFailure).toBe(false);
      expect(outcome.defaultTarget?.result).toEqual({
        environmentId: scope.environmentId,
        link: expect.stringContaining("sessionKey=agent%3Amain%3Amain"),
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: "agent:main:main",
        runId: "run-notify-1",
        status: "update",
      });
      expect(outcome.explicit?.isFailure).toBe(false);
      expect(outcome.explicit?.result).toEqual({
        environmentId: scope.environmentId,
        link: expect.stringContaining(`sessionKey=${encodeURIComponent(chatKey)}`),
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: chatKey,
        runId: "run-notify-1",
        status: "completed",
      });
      expect(notified).toEqual([
        {
          sourceThreadId: threadId,
          message: "无默认来源，发往默认主助手",
          status: "update",
        },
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

it.effect(
  "routes cross-device notifications back to the remote originating OpenClaw Gateway or discovers the default linked Gateway",
  () =>
    Effect.gen(function* () {
      const sleepingEnv = EnvironmentId.make("env-sleeping");
      const gatewayEnv = EnvironmentId.make("env-gateway-mac");
      const peerNotifications: Array<{
        environmentId: EnvironmentId;
        sender: OrchestrationV2LinkedSender;
        input: OpenClawPeerNotifyInput;
      }> = [];
      const peerSessionReads: Array<{
        environmentId: EnvironmentId;
        input: OpenClawPeerSessionsInput;
      }> = [];

      const peerGateway: OpenClawPeerGatewayService = {
        listFullAccessPeers: Effect.succeed([sleepingEnv, gatewayEnv]),
        assistants: (environmentId) =>
          environmentId === sleepingEnv
            ? Effect.fail(
                new OrchestratorMcpFailure({
                  code: "orchestration_error",
                  message: "Peer asleep.",
                }),
              )
            : Effect.succeed({
                ready: true,
                bindingId: "gw-remote",
                agents: [{ id: "main", name: "OpenClaw" }],
              }),
        sessions: (environmentId, input) =>
          Effect.sync(() => {
            peerSessionReads.push({ environmentId, input });
            return {
              bindingId: "gw-remote",
              origin: input.origin ?? null,
              sessions: [
                {
                  agentId: "main",
                  sessionKey: chatKey,
                  kind: "chat",
                  title: "跨设备会话",
                  updatedAt: 3000,
                  active: false,
                },
              ],
            };
          }),
        notify: (environmentId, sender, input) =>
          Effect.sync(() => {
            peerNotifications.push({ environmentId, sender, input });
            return {
              bindingId: "gw-remote",
              agentId: input.agentId ?? "main",
              sessionKey: input.sessionKey ?? "agent:main:main",
              runId: "run-remote-1",
              status: input.status,
            };
          }),
      };

      // 1) Remote-launched thread with cross-device origin replies straight to the originating Gateway + session.
      const withRemoteOrigin = makeHarness(
        { environmentId: gatewayEnv, agentId: "main", sessionKey: chatKey },
        { localReady: false, peerGateway },
      );
      const remoteOriginResult = yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        const listed = (yield* toolkit
          .handle("bottega_openclaw_sessions", {})
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        const sent = (yield* toolkit
          .handle("bottega_openclaw_notify", {
            message: "远端任务已完成",
            status: "completed",
            requestId: "req-remote-origin",
          })
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        return { listed, sent };
      }).pipe(Effect.provide(withRemoteOrigin.layer));

      expect(remoteOriginResult.listed?.isFailure).toBe(false);
      expect(remoteOriginResult.listed?.result).toMatchObject({
        environmentId: gatewayEnv,
        sessions: [
          {
            link: expect.stringContaining(
              `bottega://openclaw/${gatewayEnv}/chat?bindingId=gw-remote`,
            ),
          },
        ],
        bindingId: "gw-remote",
        origin: { agentId: "main", sessionKey: chatKey },
      });
      expect(remoteOriginResult.sent?.isFailure).toBe(false);
      expect(remoteOriginResult.sent?.result).toEqual({
        environmentId: gatewayEnv,
        link: expect.stringContaining(`bottega://openclaw/${gatewayEnv}/chat`),
        bindingId: "gw-remote",
        agentId: "main",
        sessionKey: chatKey,
        runId: "run-remote-1",
        status: "completed",
      });
      expect(peerNotifications[0]).toEqual({
        environmentId: gatewayEnv,
        sender: { environmentId: scope.environmentId, threadId, title: thread.title },
        input: {
          message: "远端任务已完成",
          status: "completed",
          agentId: "main",
          sessionKey: chatKey,
          requestId: "req-remote-origin",
        },
      });

      // 2) Device without a local Gateway (e.g. Windows) and no origin discovers the ready linked Gateway automatically.
      const withoutOrigin = makeHarness(null, { localReady: false, peerGateway });
      const discoveredResult = yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        const roster = (yield* toolkit
          .handle("bottega_openclaw_assistants", {})
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        const listed = (yield* toolkit
          .handle("bottega_openclaw_sessions", { agentId: "main" })
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        const sent = (yield* toolkit
          .handle("bottega_openclaw_notify", {
            message: "Windows 本地任务已完成",
            status: "completed",
          })
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        return { roster, listed, sent };
      }).pipe(Effect.provide(withoutOrigin.layer));

      expect(discoveredResult.roster?.isFailure).toBe(false);
      expect(discoveredResult.listed?.result).toMatchObject({
        environmentId: gatewayEnv,
        sessions: [
          {
            link: `[跨设备会话](bottega://openclaw/${gatewayEnv}/chat?bindingId=gw-remote&agentId=main&sessionKey=${encodeURIComponent(chatKey)})`,
          },
        ],
      });
      expect(discoveredResult.roster?.result).toEqual({
        environmentId: gatewayEnv,
        bindingId: "gw-remote",
        agents: [
          {
            id: "main",
            name: "OpenClaw",
            link: `[OpenClaw](bottega://openclaw/${gatewayEnv}/agent?bindingId=gw-remote&agentId=main)`,
          },
        ],
      });
      expect(discoveredResult.sent?.isFailure).toBe(false);
      expect(discoveredResult.sent?.result).toEqual({
        environmentId: gatewayEnv,
        link: expect.stringContaining(`bottega://openclaw/${gatewayEnv}/chat`),
        bindingId: "gw-remote",
        agentId: "main",
        sessionKey: "agent:main:main",
        runId: "run-remote-1",
        status: "completed",
      });
      expect(peerNotifications[1]).toEqual({
        environmentId: gatewayEnv,
        sender: { environmentId: scope.environmentId, threadId, title: thread.title },
        input: {
          message: "Windows 本地任务已完成",
          status: "completed",
        },
      });

      // 3) Peer receiver accepts full-access linked peers and rejects mismatched sender environments.
      const linkedPeerScope: McpInvocationContext.McpInvocationScope = {
        environmentId: gatewayEnv,
        thread: undefined,
        requestNamespace: "peer-win",
        client: {
          sessionId: "peer-session-win",
          label: "Bottega · Windows",
          access: "full-access",
          linked: true,
          environmentId: EnvironmentId.make("env-win"),
          senderThread: {
            environmentId: EnvironmentId.make("env-win"),
            threadId: ThreadId.make("win-thread-1"),
            title: "Windows 任务",
          },
        },
        capabilities: new Set(["orchestration"]),
        issuedAt: 0,
      };
      const receiver = makeHarness(null, { localReady: true, invocationScope: linkedPeerScope });
      const peerAccepted = (yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        return yield* toolkit
          .handle("bottega_openclaw_peer_notify", {
            message: "跨设备投递",
            status: "needs_user",
          })
          .pipe(Stream.unwrap, Stream.runCollect);
      }).pipe(Effect.provide(receiver.layer))).at(-1);
      expect(peerAccepted?.isFailure).toBe(false);
      expect(receiver.notified[0]).toEqual({
        sourceThreadId: ThreadId.make("win-thread-1"),
        sourceEnvironmentId: EnvironmentId.make("env-win"),
        sourceThreadTitle: "Windows 任务",
        message: "跨设备投递",
        status: "needs_user",
      });

      const mismatchedScope: McpInvocationContext.McpInvocationScope = {
        ...linkedPeerScope,
        client: {
          ...linkedPeerScope.client!,
          environmentId: EnvironmentId.make("env-other"),
        },
      };
      const mismatchedReceiver = makeHarness(null, {
        localReady: true,
        invocationScope: mismatchedScope,
      });
      const peerRejected = (yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        return yield* toolkit
          .handle("bottega_openclaw_peer_notify", {
            message: "伪造来源",
            status: "needs_user",
          })
          .pipe(Stream.unwrap, Stream.runCollect);
      }).pipe(Effect.provide(mismatchedReceiver.layer))).at(-1);
      expect(peerRejected?.isFailure).toBe(true);
    }),
);

it.effect(
  "routes room-origin notifications into CollaborationService and allows agent-tools only for full-access peer rooms",
  () =>
    Effect.gen(function* () {
      const roomId = "c".repeat(64);
      const roomSessionKey = `agent:main:t3:group:${roomId}`;
      const roomReports: Array<unknown> = [];
      const collaboration: NonNullable<(typeof CollaborationRuntime)["Service"]> = {
        readForWorker: () => Effect.succeed(null),
        postFromWorker: () => Effect.die("unused"),
        deliverThreadReport: (input) =>
          Effect.sync(() => {
            roomReports.push(input);
            return {
              bindingId: "gw-1",
              agentId: input.agentId,
              sessionKey: input.sessionKey,
              runId: "room-report-1",
              status: input.status,
            };
          }),
      };
      const roomHarness = makeHarness(
        { agentId: "main", sessionKey: roomSessionKey },
        { localReady: false, collaboration },
      );
      const roomNotify = (yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        return yield* toolkit
          .handle("bottega_openclaw_notify", {
            message: "编码任务已完成并附上回归测试结果",
            status: "completed",
            requestId: "req-room-1",
          })
          .pipe(Stream.unwrap, Stream.runCollect);
      }).pipe(Effect.provide(roomHarness.layer))).at(-1);

      expect(roomNotify?.isFailure).toBe(false);
      expect(roomNotify?.result).toEqual({
        environmentId: scope.environmentId,
        link: expect.stringContaining(`bottega://openclaw/env-local/room?roomId=${roomId}`),
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: roomSessionKey,
        runId: "room-report-1",
        status: "completed",
      });
      expect(roomReports).toEqual([
        expect.objectContaining({
          roomId,
          agentId: "main",
          sessionKey: roomSessionKey,
          sourceThreadId: threadId,
          status: "completed",
          message: "编码任务已完成并附上回归测试结果",
          requestId: "req-room-1",
        }),
      ]);

      const peerRoomCalls: Array<string> = [];
      const collaborationPeer: NonNullable<(typeof CollaborationPeerRuntime)["Service"]> = {
        directory: () => Stream.make(readyDirectory),
        collaborationStatus: () =>
          Effect.succeed({
            state: "ready",
            detail: null,
            uploads: true,
            stop: true,
            agentTools: true,
          }),
        discuss: (_bindingId, input) =>
          Effect.sync(() => {
            peerRoomCalls.push("discuss");
            return {
              policy: "text-only" as const,
              agentId: input.agentId,
              sessionKey: roomSessionKey,
              sessionId: "peer-sess",
              text: "text-only reply",
              proposal: null,
              error: null,
            };
          }),
        chatInRoom: (_bindingId, input) =>
          Effect.sync(() => {
            peerRoomCalls.push(`chat:${input.policy ?? "text-only"}`);
            return {
              policy: "agent-tools" as const,
              agentId: input.agentId,
              sessionKey: roomSessionKey,
              sessionId: "peer-sess",
              text: "agent-tools reply",
              proposal: "Run vitest",
              error: null,
            };
          }),
        discussionProgress: () => Effect.succeed(null),
        stopDiscussion: () => Effect.succeed({ stopped: true }),
      };
      const fullAccessPeerScope: McpInvocationContext.McpInvocationScope = {
        environmentId: EnvironmentId.make("env-m1"),
        thread: undefined,
        requestNamespace: "peer-m4",
        client: {
          sessionId: "peer-session-m4",
          label: "Bottega · M4",
          access: "full-access",
          linked: true,
          environmentId: EnvironmentId.make("env-m4"),
        },
        capabilities: new Set(["orchestration"]),
        issuedAt: 0,
      };
      const peerHarness = makeHarness(null, {
        collaborationPeer,
        invocationScope: fullAccessPeerScope,
      });
      const discussionPayload = {
        deliveryId: "d".repeat(64),
        roomId,
        agentId: "main",
        title: "Cross-device room",
        text: "Inspect architecture",
        workerLinked: true,
        policy: "agent-tools" as const,
      };
      const peerResult = yield* Effect.gen(function* () {
        const toolkit = yield* BotToolkit;
        const roster = (yield* toolkit
          .handle("bottega_collaboration_peer_roster", {})
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        const discuss = (yield* toolkit
          .handle("bottega_collaboration_peer_discuss", {
            bindingId: "gw-1",
            discussion: discussionPayload,
          })
          .pipe(Stream.unwrap, Stream.runCollect)).at(-1);
        return { roster, discuss };
      }).pipe(Effect.provide(peerHarness.layer));

      expect(peerResult.roster?.isFailure).toBe(false);
      expect(peerResult.roster?.result).toMatchObject({
        bindingId: "gw-1",
        uploads: true,
        stop: true,
        agentTools: true,
      });
      expect(peerResult.discuss?.isFailure).toBe(false);
      expect(peerResult.discuss?.result).toMatchObject({
        policy: "agent-tools",
        text: "agent-tools reply",
        proposal: "Run vitest",
      });
      expect(peerRoomCalls).toEqual(["chat:agent-tools"]);
    }),
);

import * as EffectNodeCrypto from "@effect/platform-node/NodeCrypto";
import {
  EnvironmentId,
  EventId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type OpenClawChat,
  type OpenClawOperate,
} from "@renaissancemind/contracts";
import { expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as Sqlite from "../../persistence/Sqlite.ts";
import type { ActiveGateway } from "./assignments.ts";
import { isOpenClawError } from "./gateway.ts";
import { makeThreadNotifications } from "./threadNotifications.ts";

const environmentId = EnvironmentId.make("env-test");
const projectId = ProjectId.make("project-test");
const threadId = ThreadId.make("thread-source-1");
const chatKey = `agent:main:t3-chat-${"a".repeat(64)}`;
const otherChatKey = `agent:bupt:t3-chat-${"b".repeat(64)}`;
const projectKey = `agent:main:t3-project-${"c".repeat(64)}`;
const groupKey = `agent:main:t3:group:${"d".repeat(64)}`;

const testLayer = Layer.mergeAll(
  Sqlite.layerMemory,
  ProjectionStore.layer.pipe(Layer.provide(Sqlite.layerMemory)),
  EffectNodeCrypto.layer,
  Layer.succeed(ServerEnvironment.ServerEnvironmentIdentity, {
    getEnvironmentId: Effect.succeed(environmentId),
  }),
);

function makeFakeGateway(options?: {
  readonly existingSessions?: ReadonlyMap<string, { agentId: string; sessionId: string }>;
}) {
  const sent: Array<Extract<typeof OpenClawOperate.Type, { kind: "send" }>> = [];
  let seq = 0;
  const existing =
    options?.existingSessions ??
    new Map([
      ["agent:main:main", { agentId: "main", sessionId: "sid-main" }],
      [chatKey, { agentId: "main", sessionId: "sid-chat" }],
      [otherChatKey, { agentId: "bupt", sessionId: "sid-bupt-chat" }],
      [projectKey, { agentId: "main", sessionId: "sid-project" }],
      ["agent:bupt:main", { agentId: "bupt", sessionId: "sid-bupt-main" }],
    ]);

  const active = {
    gateway: {
      binding: { id: "gw-1", url: "ws://127.0.0.1:18789" },
      status: () => ({ state: "ready" as const }),
      scopes: ["operator.read", "operator.write"],
      request: async (method: string, params: Record<string, unknown>) => {
        if (method === "sessions.describe") {
          const key = String(params.key ?? "");
          const hit = existing.get(key);
          return {
            session: hit ? { key, agentId: hit.agentId, sessionId: hit.sessionId } : null,
          };
        }
        throw new Error(`Unexpected gateway request: ${method}`);
      },
    },
    operations: {
      agents: async () => [
        { id: "main", name: "笨笨", mainSessionKey: "agent:main:main" },
        { id: "bupt", name: "BUPT助手", mainSessionKey: "agent:bupt:main" },
      ],
      ensureSession: async (input: { agentId: string; sessionKey?: string }) => ({
        sessionKey: input.sessionKey ?? "agent:main:main",
        sessionId: "sid-ensured",
        runId: null,
      }),
      operate: async (op: typeof OpenClawOperate.Type) => {
        if (op.kind !== "send") throw new Error(`Unexpected op: ${op.kind}`);
        sent.push(op);
        seq++;
        return {
          sessionKey: op.sessionKey,
          sessionId: op.sessionId ?? null,
          runId: `run-${seq}`,
        };
      },
    },
  } as unknown as ActiveGateway;

  return { active, sent };
}

const seedThread = Effect.gen(function* () {
  const store = yield* ProjectionStore.ProjectionStoreV2;
  const providerInstanceId = ProviderInstanceId.make("antigravity");
  const now = DateTime.makeUnsafe("2026-12-10T00:00:00Z");
  yield* store.apply({
    id: EventId.make("evt-create"),
    type: "thread.created",
    threadId,
    providerInstanceId,
    occurredAt: now,
    payload: {
      createdBy: "agent",
      creationSource: "mcp",
      id: threadId,
      projectId,
      title: "整理备份方案",
      providerInstanceId,
      modelSelection: { instanceId: providerInstanceId, model: "gemini" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeProviderThreadId: null,
      lineage: {
        parentThreadId: null,
        relationshipToParent: null,
        rootThreadId: threadId,
      },
      forkedFrom: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: null,
      deletedAt: null,
    },
  });
});

it.effect(
  "routes notifications back to the recorded originating bot session and decorates chat history",
  () =>
    Effect.gen(function* () {
      yield* seedThread;
      const notifications = yield* makeThreadNotifications;
      const { active, sent } = makeFakeGateway();

      expect(
        yield* notifications.recordOrigin(threadId, {
          agentId: "main",
          sessionKey: "agent:main:t3:group:not-hex",
        }),
      ).toBe(false);
      expect(
        yield* notifications.recordOrigin(threadId, {
          agentId: "main",
          sessionKey: "agent:main:cron:job-1",
        }),
      ).toBe(false);
      expect(yield* notifications.getOrigin(threadId)).toBeNull();

      expect(
        yield* notifications.recordOrigin(threadId, { agentId: "main", sessionKey: groupKey }),
      ).toBe(true);
      expect(yield* notifications.getOrigin(threadId)).toEqual({
        agentId: "main",
        sessionKey: groupKey,
      });

      expect(
        yield* notifications.recordOrigin(threadId, { agentId: "main", sessionKey: chatKey }),
      ).toBe(true);
      expect(yield* notifications.getOrigin(threadId)).toEqual({
        agentId: "main",
        sessionKey: chatKey,
      });

      const receipt = yield* notifications.notify(active, {
        sourceThreadId: threadId,
        message: "NAS 备份方案已整理完成。",
        status: "completed",
        requestId: "req-1",
      });
      expect(receipt).toEqual({
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: chatKey,
        runId: "run-1",
        status: "completed",
      });
      expect(sent).toHaveLength(1);
      expect(sent[0]?.sessionKey).toBe(chatKey);
      expect(sent[0]?.queueMode).toBe("followup");
      expect(sent[0]?.text).toContain("NAS 备份方案已整理完成。");
      expect(sent[0]?.text).toContain("已完成");

      // Idempotent retry returns the same receipt without sending a second turn.
      const replayed = yield* notifications.notify(active, {
        sourceThreadId: threadId,
        message: "NAS 备份方案已整理完成。",
        status: "completed",
        requestId: "req-1",
      });
      expect(replayed).toEqual(receipt);
      expect(sent).toHaveLength(1);

      const rawChat: typeof OpenClawChat.Type = {
        sessionKey: chatKey,
        sessionId: "sid-chat",
        active: false,
        activeRunIds: [],
        liveReplies: [],
        pendingInputs: [],
        earlier: null,
        questions: [],
        approvals: [],
        messages: [
          { id: "m-user", role: "user", text: "普通用户消息", at: 1000 },
          { id: "m-note", role: "user", text: sent[0]!.text, at: 2000, runId: "run-1" },
        ],
      };
      const presented = yield* notifications.presentChat(
        { bindingId: "gw-1", agentId: "main", sessionKey: chatKey },
        rawChat,
      );
      expect(presented.messages[0]).toEqual(rawChat.messages[0]);
      expect(presented.messages[1]).toMatchObject({
        id: "m-note",
        role: "system",
        text: "NAS 备份方案已整理完成。",
        senderLabel: "整理备份方案",
        origin: {
          kind: "t3-notification",
          status: "completed",
          sender: "整理备份方案",
          thread: {
            environmentId,
            threadId,
            title: "整理备份方案",
          },
        },
      });
    }).pipe(Effect.provide(testLayer)),
);

it.effect(
  "supports targeting another bot or session explicitly while rejecting group rooms and unknown chats",
  () =>
    Effect.gen(function* () {
      yield* seedThread;
      const notifications = yield* makeThreadNotifications;
      const { active, sent } = makeFakeGateway();

      // Explicit agentId + sessionKey targets another bot's independent session.
      const explicit = yield* notifications.notify(active, {
        sourceThreadId: threadId,
        agentId: "bupt",
        sessionKey: otherChatKey,
        message: "请核对一下 BUPT 资料。",
        status: "needs_user",
        requestId: "req-bupt",
      });
      expect(explicit).toEqual({
        bindingId: "gw-1",
        agentId: "bupt",
        sessionKey: otherChatKey,
        runId: "run-1",
        status: "needs_user",
      });

      // Explicit agentId without sessionKey falls back to that bot's main session.
      const mainFallback = yield* notifications.notify(active, {
        sourceThreadId: threadId,
        agentId: "bupt",
        message: "主会话同步进展。",
        status: "update",
        requestId: "req-bupt-main",
      });
      expect(mainFallback.sessionKey).toBe("agent:bupt:main");

      // Explicit project session key works too.
      const projectTarget = yield* notifications.notify(active, {
        sourceThreadId: threadId,
        sessionKey: projectKey,
        message: "项目会话同步。",
        status: "update",
        requestId: "req-project",
      });
      expect(projectTarget.agentId).toBe("main");
      expect(projectTarget.sessionKey).toBe(projectKey);
      expect(sent).toHaveLength(3);

      // Routes valid collaboration room targets through the room bridge with idempotency, while rejecting malformed room keys.
      const roomDeliveries: Array<unknown> = [];
      const roomBridge = {
        notifyRoom: (input: {
          agentId: string;
          sessionKey: string;
          status: "update" | "completed" | "blocked" | "failed" | "needs_user" | "test";
        }) =>
          Effect.sync(() => {
            roomDeliveries.push(input);
            return {
              bindingId: "gw-1",
              agentId: input.agentId,
              sessionKey: input.sessionKey,
              runId: "room-run-1",
              status: input.status,
            };
          }),
      };
      const roomReceipt = yield* notifications.notify(
        active,
        {
          sourceThreadId: threadId,
          agentId: "main",
          sessionKey: groupKey,
          message: "编码线程向协作群聊汇报进展。",
          status: "update",
          requestId: "req-group-1",
        },
        roomBridge,
      );
      expect(roomReceipt).toEqual({
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: groupKey,
        runId: "room-run-1",
        status: "update",
      });
      const roomReplay = yield* notifications.notify(
        active,
        {
          sourceThreadId: threadId,
          agentId: "main",
          sessionKey: groupKey,
          message: "编码线程向协作群聊汇报进展。",
          status: "update",
          requestId: "req-group-1",
        },
        roomBridge,
      );
      expect(roomReplay).toEqual(roomReceipt);
      expect(roomDeliveries).toHaveLength(1);

      const badGroupErr = yield* notifications
        .notify(active, {
          sourceThreadId: threadId,
          agentId: "main",
          sessionKey: "agent:main:t3:group:not-hex",
          message: "非法群聊 key",
          status: "update",
        })
        .pipe(Effect.flip);
      expect(isOpenClawError(badGroupErr) ? badGroupErr.reason : null).toBe("invalid");

      const missingChatErr = yield* notifications
        .notify(active, {
          sourceThreadId: threadId,
          agentId: "main",
          sessionKey: `agent:main:t3-chat-${"f".repeat(64)}`,
          message: "不存在的会话",
          status: "update",
        })
        .pipe(Effect.flip);
      expect(isOpenClawError(missingChatErr) ? missingChatErr.reason : null).toBe("missing");
    }).pipe(Effect.provide(testLayer)),
);

it.effect(
  "defaults to the primary OpenClaw bot when no origin is recorded and preserves cross-device thread attribution",
  () =>
    Effect.gen(function* () {
      yield* seedThread;
      const notifications = yield* makeThreadNotifications;
      const { active, sent } = makeFakeGateway();
      const remoteEnvId = EnvironmentId.make("env-windows");
      const remoteThreadId = ThreadId.make("thread-windows-1");

      // Local thread with no recorded origin falls back to the default bot's main session.
      const defaultReceipt = yield* notifications.notify(active, {
        sourceThreadId: threadId,
        message: "定时巡检已完成。",
        status: "completed",
        requestId: "req-default-main",
      });
      expect(defaultReceipt).toEqual({
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: "agent:main:main",
        runId: "run-1",
        status: "completed",
      });
      expect(sent[0]?.sessionKey).toBe("agent:main:main");

      // Cross-device origin persists the remote Gateway environmentId.
      expect(
        yield* notifications.recordOrigin(threadId, {
          environmentId: remoteEnvId,
          agentId: "main",
          sessionKey: chatKey,
        }),
      ).toBe(true);
      expect(yield* notifications.getOrigin(threadId)).toEqual({
        environmentId: remoteEnvId,
        agentId: "main",
        sessionKey: chatKey,
      });

      // Remote thread notification delivers without a local thread row and formats a cross-device link.
      const remoteReceipt = yield* notifications.notify(active, {
        sourceThreadId: remoteThreadId,
        sourceEnvironmentId: remoteEnvId,
        sourceThreadTitle: "Windows GPU 训练巡检",
        message: "Windows 端实验跑批已完成。",
        status: "completed",
        requestId: "req-win-1",
      });
      expect(remoteReceipt).toEqual({
        bindingId: "gw-1",
        agentId: "main",
        sessionKey: "agent:main:main",
        runId: "run-2",
        status: "completed",
      });
      expect(sent[1]?.text).toContain(`bottega-thread://v2/${remoteEnvId}/${remoteThreadId}`);
      expect(sent[1]?.text).toContain("Windows GPU 训练巡检");

      // Idempotent retry from the same remote environment + thread + requestId reuses the receipt.
      const remoteRetry = yield* notifications.notify(active, {
        sourceThreadId: remoteThreadId,
        sourceEnvironmentId: remoteEnvId,
        sourceThreadTitle: "Windows GPU 训练巡检",
        message: "Windows 端实验跑批已完成。",
        status: "completed",
        requestId: "req-win-1",
      });
      expect(remoteRetry).toEqual(remoteReceipt);
      expect(sent).toHaveLength(2);

      const rawChat: typeof OpenClawChat.Type = {
        sessionKey: "agent:main:main",
        sessionId: "sid-main",
        active: false,
        activeRunIds: [],
        liveReplies: [],
        pendingInputs: [],
        earlier: null,
        questions: [],
        approvals: [],
        messages: [{ id: "m-win", role: "user", text: sent[1]!.text, at: 3000, runId: "run-2" }],
      };
      const presented = yield* notifications.presentChat(
        { bindingId: "gw-1", agentId: "main", sessionKey: "agent:main:main" },
        rawChat,
      );
      expect(presented.messages[0]).toMatchObject({
        id: "m-win",
        role: "system",
        text: "Windows 端实验跑批已完成。",
        senderLabel: "Windows GPU 训练巡检",
        origin: {
          kind: "t3-notification",
          status: "completed",
          sender: "Windows GPU 训练巡检",
          thread: {
            environmentId: remoteEnvId,
            threadId: remoteThreadId,
            title: "Windows GPU 训练巡检",
          },
        },
      });
    }).pipe(Effect.provide(testLayer)),
);

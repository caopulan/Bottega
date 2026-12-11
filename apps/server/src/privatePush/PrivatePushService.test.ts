// @effect-diagnostics nodeBuiltinImport:off -- Generates ephemeral P-256 keys for local APNs tests.
import * as NodeCrypto from "node:crypto";
import {
  AuthSessionId,
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  RunId,
  RuntimeRequestId,
  ProviderInstanceId,
  ThreadId,
  type ExecutionEnvironmentDescriptor,
  type Project,
  type ServerProvider,
} from "@renaissancemind/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as EffectNodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProjectionStoreV2 from "../orchestration-v2/ProjectionStore.ts";
import type { AgentAwarenessThread } from "../orchestration-v2/ProjectionStore.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as AuthSessions from "../persistence/AuthSessions.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as UsageLimitSources from "../usage/UsageLimitSources.ts";
import * as ApnsClient from "./ApnsClient.ts";
import * as PrivatePushService from "./PrivatePushService.ts";
import { makeThreadAlerts } from "./ThreadAlerts.ts";
import { makeUsageAlerts } from "./OtherAlerts.ts";
import * as PrivatePushStore from "./PrivatePushStore.ts";

function makeP256Pem(): string {
  return NodeCrypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" })
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString();
}

function makeThread(
  overrides: Partial<AgentAwarenessThread> & { readonly id: ThreadId; readonly title: string },
): AgentAwarenessThread {
  const now = DateTime.makeUnsafe("2026-11-29T10:00:00.000Z");
  return {
    projectId: ProjectId.make("proj-1"),
    creationSource: "web",
    archivedAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pendingGuestMessageCount: 0,
    activeRunId: null,
    latestRunId: null,
    hasActionableProposedPlan: false,
    lineage: { relationshipToParent: null, parentThreadId: null, rootThreadId: overrides.id },
    modelSelection: {
      instanceId: ProviderInstanceId.make("claude-1"),
      model: "claude-sonnet-4-5",
    },
    settledOverride: null,
    updatedAt: now,
    status: "idle",
    activityRunStatus: null,
    latestRunCompletedAt: null,
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    pendingRuntimeRequest: null,
    pendingBackgroundTasks: [],
    ...overrides,
  };
}

function makeHarness(options?: {
  readonly initialThreads?: readonly AgentAwarenessThread[];
  readonly beforeResponse?: Effect.Effect<void>;
  readonly initialProviders?: readonly ServerProvider[];
  readonly respond?: (
    req: ApnsClient.ApnsHttp2TransportRequest,
  ) => ApnsClient.ApnsHttp2TransportResponse;
}) {
  const state = {
    threads: [...(options?.initialThreads ?? [])] as AgentAwarenessThread[],
    providers: [...(options?.initialProviders ?? [])] as ServerProvider[],
    sentRequests: [] as ApnsClient.ApnsHttp2TransportRequest[],
  };

  const descriptor: ExecutionEnvironmentDescriptor = {
    environmentId: EnvironmentId.make("env-mac-1"),
    label: "MacBook Pro",
    platform: { os: "darwin", arch: "arm64" },
    serverVersion: "2.3.0",
    capabilities: {
      repositoryIdentity: true,
    },
  };

  const project: Project = {
    id: ProjectId.make("proj-1"),
    title: "ShowAI",
    workspaceRoot: "/tmp/showai",
    createdAt: DateTime.makeUnsafe("2026-11-29T00:00:00.000Z"),
    updatedAt: DateTime.makeUnsafe("2026-11-29T00:00:00.000Z"),
    scripts: [],
  } as unknown as Project;
  const projectWithIcon: Project = {
    ...project,
    id: ProjectId.make("proj-icon"),
    title: "PayAPI",
    projectIcon: { kind: "monogram", text: "PA", color: "emerald" },
  };

  const layer = Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-private-push-" });
      const configLayer = ServerConfig.layerTest(dir, path.join(dir, "cwd"));
      const secretStoreLayer = ServerSecretStore.layer.pipe(Layer.provide(configLayer));
      const sqliteLayer = Sqlite.layerMemory;

      const apnsLayer = Layer.effect(
        ApnsClient.ApnsClient,
        ApnsClient.makeFromTransport({
          request: (req) =>
            Effect.sync(() => {
              state.sentRequests.push(req);
              return (
                options?.respond?.(req) ?? {
                  status: 200,
                  apnsId: `apns-${state.sentRequests.length}`,
                  retryAfterSeconds: null,
                  bodyText: "",
                }
              );
            }).pipe(Effect.tap(() => options?.beforeResponse ?? Effect.void)),
          close: Effect.void,
        }),
      );

      const envLayer = Layer.succeed(ServerEnvironment.ServerEnvironment, {
        getEnvironmentId: Effect.succeed(descriptor.environmentId),
        getDescriptor: Effect.succeed(descriptor),
      });

      const projectionLayer = Layer.succeed(ProjectionStoreV2.ProjectionStoreV2, {
        getThreadShell: (threadId: ThreadId) =>
          Effect.succeed(state.threads.find((thread) => thread.id === threadId) ?? null),
        getAgentAwarenessSnapshot: () =>
          Effect.succeed({ snapshotSequence: 1, threads: state.threads }),
      } as unknown as ProjectionStoreV2.ProjectionStoreV2["Service"]);

      const projectLayer = Layer.succeed(ProjectService.ProjectService, {
        snapshot: Effect.succeed({ projects: [project, projectWithIcon], revision: 1 }),
        getById: (id: ProjectId) =>
          Effect.succeed(
            id === project.id
              ? Option.some(project)
              : id === projectWithIcon.id
                ? Option.some(projectWithIcon)
                : Option.none(),
          ),
      } as unknown as ProjectService.ProjectService["Service"]);

      const providerLayer = Layer.succeed(ProviderRegistry.ProviderRegistry, {
        getProviders: Effect.sync(() => state.providers),
        streamChanges: Stream.empty,
      } as unknown as ProviderRegistry.ProviderRegistry["Service"]);

      const usageSourcesLayer = Layer.succeed(UsageLimitSources.UsageLimitSources, {
        current: Effect.succeed([]),
        streamChanges: Stream.empty,
        refresh: Effect.void,
        refreshProvider: () => Effect.void,
        consumeResetCredit: () => Effect.die("unused"),
      });

      const storeLayer = PrivatePushStore.layer.pipe(
        Layer.provide(Layer.mergeAll(sqliteLayer, secretStoreLayer)),
      );

      const serviceLayer = PrivatePushService.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            storeLayer,
            apnsLayer,
            projectionLayer,
            projectLayer,
            providerLayer,
            usageSourcesLayer,
            envLayer,
          ),
        ),
      );

      return Layer.mergeAll(serviceLayer, storeLayer, secretStoreLayer, sqliteLayer);
    }),
  ).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)));

  return { state, layer };
}

it("deduplicates new parent and child requests; ignores historical requests and auth refresh", () => {
  const env = EnvironmentId.make("mac");
  const parentId = ThreadId.make("parent");
  const childId = ThreadId.make("child");
  const observe = makeThreadAlerts(100);
  const parent = makeThread({ id: parentId, title: "Parent", status: "running" });
  const request = (id: string, at: number) => ({
    id: RuntimeRequestId.make(id),
    kind: "user_input" as const,
    createdAt: DateTime.makeUnsafe(at),
    userOnly: true,
  });
  const child = makeThread({
    id: childId,
    title: "Child",
    activityRunStatus: "waiting",
    lineage: { parentThreadId: parentId, rootThreadId: parentId, relationshipToParent: "subagent" },
    pendingRuntimeRequest: request("old", 80),
  });
  expect(observe([parent, child], env, 110).alerts).toEqual([]);
  const waiting = { ...child, pendingRuntimeRequest: request("new", 120) };
  expect(observe([{ ...parent, silent: true }, waiting], env, 120).alerts).toMatchObject([
    { category: "threadAttention", data: { threadId: parentId } },
  ]);
  expect(observe([parent, waiting], env, 130).alerts).toEqual([]);
  expect(
    observe([parent, { ...waiting, pendingRuntimeRequest: request("newer", 140) }], env, 140)
      .alerts,
  ).toHaveLength(1);
  expect(
    observe(
      [{ ...parent, pendingRuntimeRequest: { ...request("auth", 150), kind: "auth_refresh" } }],
      env,
      150,
    ).alerts,
  ).toEqual([]);
});

it("confirms long completion after five seconds, ignores short/stopped and snoozed tasks, and immediately alerts on failure", () => {
  const env = EnvironmentId.make("mac");
  const observe = makeThreadAlerts(1_000);
  const base = makeThread({
    id: ThreadId.make("thread"),
    title: "Build",
    latestRunId: RunId.make("run"),
    latestRunStartedAt: DateTime.makeUnsafe(2_000),
    latestRunCompletedAt: DateTime.makeUnsafe(32_000),
    status: "completed",
  });
  expect(observe([base], env, 32_000)).toEqual({ alerts: [], next: 37_000 });
  expect(observe([base], env, 36_999).alerts).toEqual([]);
  expect(observe([base], env, 37_000).alerts).toMatchObject([{ category: "threadCompletion" }]);
  expect(observe([base], env, 38_000).alerts).toEqual([]);
  const next = { ...base, latestRunId: RunId.make("next") };
  expect(observe([next], env, 40_000).alerts).toEqual([]);
  expect(observe([{ ...next, settledOverride: "settled" }], env, 44_000).alerts).toEqual([]);
  expect(observe([next], env, 47_000).alerts).toEqual([]);
  const held: AgentAwarenessThread = {
    ...base,
    latestRunId: RunId.make("held"),
    pendingBackgroundTasks: [{ taskId: "watch", kind: "monitor" as const, awaited: true }],
  };
  expect(observe([held], env, 47_001)).toEqual({ alerts: [], next: Infinity });
  expect(observe([{ ...held, pendingBackgroundTasks: [] }], env, 47_002)).toEqual({
    alerts: [],
    next: 52_002,
  });
  expect(
    observe([{ ...held, status: "running", pendingBackgroundTasks: [] }], env, 48_000),
  ).toEqual({ alerts: [], next: Infinity });
  const short = {
    ...base,
    latestRunId: RunId.make("short"),
    latestRunStartedAt: DateTime.makeUnsafe(31_999),
  };
  expect(observe([short], env, 48_000).alerts).toEqual([]);
  expect(observe([{ ...short, status: "failed" }], env, 48_000).alerts).toMatchObject([
    { category: "threadCompletion", title: "Agent failed" },
  ]);
  const silentFailure = {
    ...short,
    latestRunId: RunId.make("silent"),
    status: "failed" as const,
    silent: true,
  };
  expect(observe([silentFailure], env, 48_000).alerts).toEqual([]);
  expect(observe([{ ...silentFailure, silent: false }], env, 48_000).alerts).toEqual([]);
  expect(
    observe(
      [
        {
          ...short,
          latestRunId: RunId.make("stopped"),
          status: "failed",
          latestRunStopRequested: true,
        },
      ],
      env,
      48_000,
    ).alerts,
  ).toEqual([]);
  expect(
    observe(
      [
        {
          ...short,
          latestRunId: RunId.make("snoozed"),
          status: "failed",
          snoozedUntil: DateTime.makeUnsafe(60_000),
        },
      ],
      env,
      48_000,
    ).alerts,
  ).toEqual([]);
});

describe("PrivatePushService", () => {
  it.effect(
    "queues explicit alerts by category, rate limits per caller, and applies mute at delivery",
    () =>
      Effect.gen(function* () {
        const thread = makeThread({ id: ThreadId.make("caller"), title: "Build" });
        const harness = makeHarness({ initialThreads: [thread] });
        yield* Effect.gen(function* () {
          const service = yield* PrivatePushService.PrivatePushService;
          const sessions = yield* AuthSessions.make;
          const sessionId = AuthSessionId.make("paired");
          const at = Date.parse("2026-12-08T01:00:00Z");
          yield* TestClock.setTime(at);
          const input = {
            callerThreadId: thread.id,
            title: "Build complete",
            body: "Finished compiling",
          };
          expect(yield* service.sendNotification(input)).toEqual({
            status: "not_configured",
            queued: 0,
          });
          yield* service.saveConfig({
            enabled: true,
            keyId: "XYZ1234567",
            teamId: "ABC1234567",
            bundleId: "ai.renaissancemind.bottega",
            privateKeyPem: makeP256Pem(),
          });
          expect(yield* service.sendNotification(input)).toEqual({
            status: "no_devices",
            queued: 0,
          });
          yield* sessions.create({
            sessionId,
            subject: "iphone",
            scopes: ["orchestration:read"],
            method: "bearer-access-token",
            client: {
              label: null,
              ipAddress: null,
              userAgent: null,
              deviceType: "unknown",
              os: null,
              browser: null,
            },
            issuedAt: DateTime.makeUnsafe(at),
            expiresAt: DateTime.makeUnsafe(at + 86_400_000),
          });
          const device = {
            deviceId: "iphone",
            label: "Phone",
            bundleId: "ai.renaissancemind.bottega",
            apsEnvironment: "sandbox" as const,
            alertToken: "ab".repeat(32),
          };
          const categories = {
            botMessages: true,
            threadAttention: false,
            threadCompletion: true,
            collaborationRooms: true,
            usageLimits: true,
            agentNotifications: true,
          };
          yield* service.registerDevice(
            { ...device, categories, categoriesRevision: 1 },
            sessionId,
          );
          yield* service.setDeviceCategories({
            deviceId: device.deviceId,
            categories: { ...categories, agentNotifications: false },
          });
          expect(
            (yield* service.registerDevice(
              { ...device, categories, categoriesRevision: 1 },
              sessionId,
            )).device.categories?.agentNotifications,
          ).toBe(false);
          expect(yield* service.sendNotification(input)).toEqual({
            status: "no_devices",
            queued: 0,
          });
          expect(
            (yield* service.registerDevice(
              { ...device, categories, categoriesRevision: 2 },
              sessionId,
            )).device.categories?.agentNotifications,
          ).toBe(true);
          expect(
            yield* service.enqueueAlert({
              category: "threadAttention",
              key: "approval",
              title: "Approval",
              body: "Needs you",
              data: {
                kind: "thread.notification",
                environmentId: EnvironmentId.make("env-mac-1"),
                threadId: thread.id,
              },
            }),
          ).toBe(0);
          expect(yield* service.sendNotification(input)).toEqual({ status: "queued", queued: 1 });
          expect(yield* service.sendNotification(input)).toEqual({
            status: "rate_limited",
            queued: 0,
          });
          const target = {
            kind: "openclaw" as const,
            bindingId: "gateway",
            agentId: "atlas",
            sessionKey: "agent:atlas:main",
          };
          yield* service.enqueueBotMessage({
            target,
            messageId: "m",
            title: "Atlas",
            text: "Done",
            createdAt: at,
          });
          const status = yield* service.setMutedBot({ target, label: "Atlas", muted: true });
          expect(status.mutedBots).toHaveLength(1);
          yield* service.deliverPendingAlerts;
          expect(harness.state.sentRequests).toHaveLength(1);
          expect(
            JSON.parse(new TextDecoder().decode(harness.state.sentRequests[0]!.body)),
          ).toMatchObject({ body: { kind: "agent.notification", threadId: thread.id } });
          yield* service.setMutedBot({ target, label: "Atlas", muted: false });
          yield* service.enqueueBotMessage({
            target,
            messageId: "new",
            title: "Atlas",
            text: "Done again",
            createdAt: at,
          });
          yield* service.deliverPendingAlerts;
          expect(harness.state.sentRequests).toHaveLength(2);
          const usageAlert = {
            category: "usageLimits" as const,
            title: "Quota reached",
            body: "Account",
            data: { kind: "usage.limit" as const, environmentId: EnvironmentId.make("env-mac-1") },
            dedupe: { key: "account", expiresAt: at + 30 * 60_000 },
          };
          expect(yield* service.enqueueAlert({ ...usageAlert, key: "first-window" })).toBe(1);
          expect(yield* service.enqueueAlert({ ...usageAlert, key: "another-window" })).toBe(0);
          const blockedAlert = (email: string, reset: number) => {
            const provider: ServerProvider = {
              instanceId: ProviderInstanceId.make("codex"),
              driver: ProviderDriverKind.make("codex"),
              enabled: true,
              installed: true,
              version: null,
              status: "ready",
              auth: { status: "authenticated", email },
              checkedAt: DateTime.formatIso(DateTime.makeUnsafe(at)),
              models: [],
              slashCommands: [],
              skills: [],
            };
            const alert = makeUsageAlerts(usageAlert.data.environmentId).blocked(
              provider,
              DateTime.formatIso(DateTime.makeUnsafe(reset)),
              thread.id,
              at,
            );
            if (!alert) throw new Error("Expected a blocked Codex turn to report exhaustion");
            return alert;
          };
          const reset = at + 2 * 3_600_000 - 3000;
          const first = blockedAlert("first@example.com", reset);
          // Previous versions stored the account-bound key with the exact estimate.
          expect(
            yield* service.enqueueAlert({ ...first, dedupe: { key: first.key, expiresAt: reset } }),
          ).toBe(1);
          expect(
            yield* service.enqueueAlert(blockedAlert("first@example.com", reset + 24_000)),
          ).toBe(0);
          expect(
            yield* service.enqueueAlert(blockedAlert("second@example.com", reset + 24_000)),
          ).toBe(1);
          expect(
            yield* service.enqueueAlert(blockedAlert("first@example.com", reset + 5 * 3_600_000)),
          ).toBe(1);
          yield* TestClock.adjust("31 minutes");
          expect(
            yield* service.enqueueAlert({
              ...usageAlert,
              key: "after-cooldown",
              dedupe: { key: "account", expiresAt: at + 61 * 60_000 },
            }),
          ).toBe(1);
          yield* service.saveConfig({ alertsEnabled: false });
          expect(yield* service.sendNotification(input)).toEqual({ status: "disabled", queued: 0 });
        }).pipe(Effect.provide(harness.layer));
      }),
  );
  it.effect("delivers each Bot reply once per opted-in phone, retries and respects unpairing", () =>
    Effect.gen(function* () {
      let unavailable = true;
      const harness = makeHarness({
        beforeResponse: TestClock.adjust("300 millis"),
        respond: () => ({
          status: unavailable ? 503 : 200,
          apnsId: null,
          retryAfterSeconds: null,
          bodyText: "",
        }),
      });
      yield* Effect.gen(function* () {
        const service = yield* PrivatePushService.PrivatePushService;
        const sessions = yield* AuthSessions.make;
        const sessionId = AuthSessionId.make("paired-iphone");
        const at = Date.parse("2026-12-08T01:00:00Z");
        yield* TestClock.setTime(at);
        yield* sessions.create({
          sessionId,
          subject: "iphone",
          scopes: ["orchestration:read"],
          method: "bearer-access-token",
          client: {
            label: null,
            ipAddress: null,
            userAgent: null,
            deviceType: "unknown",
            os: null,
            browser: null,
          },
          issuedAt: DateTime.makeUnsafe(at),
          expiresAt: DateTime.makeUnsafe(at + 86_400_000),
        });
        yield* service.saveConfig({
          enabled: true,
          keyId: "XYZ1234567",
          teamId: "ABC1234567",
          bundleId: "ai.renaissancemind.bottega",
          privateKeyPem: makeP256Pem(),
        });
        const device = {
          deviceId: "duo",
          label: "Duo",
          bundleId: "ai.renaissancemind.bottega",
          apsEnvironment: "sandbox" as const,
          alertToken: "ab".repeat(32),
        };
        yield* service.registerDevice({ ...device, alertsEnabled: true }, sessionId);
        const message = {
          messageId: "m1",
          title: "Atlas",
          text: "**结果**已准备好。",
          createdAt: at,
          target: {
            kind: "openclaw" as const,
            bindingId: "gateway",
            agentId: "atlas",
            sessionKey: "agent:atlas:inbox",
          },
          avatar: { kind: "text" as const, text: "🦊" },
        };
        yield* service.enqueueBotMessage({ ...message, messageId: "before-opt-in" });
        yield* service.registerDevice(
          { ...device, alertsEnabled: false, botMessagesEnabled: true },
          sessionId,
        );
        yield* service.enqueueBotMessage(message);
        yield* service.enqueueBotMessage(message);
        yield* service.enqueueBotMessage({ ...message, messageId: "m2" });
        const nextRetry = yield* service.deliverPendingAlerts;
        expect(harness.state.sentRequests).toHaveLength(1);
        expect(nextRetry).toBe(at + 10_300);
        const sql = yield* SqlClient.SqlClient;
        const attempts = yield* sql<{
          attempts: number;
        }>`SELECT attempts FROM private_bot_push_deliveries ORDER BY attempts`;
        expect(attempts.map((row) => row.attempts)).toEqual([0, 1]);
        unavailable = false;
        yield* TestClock.setTime(at + 10_300);
        yield* service.deliverPendingAlerts;
        expect(harness.state.sentRequests).toHaveLength(3);
        const delivered = harness.state.sentRequests.slice(1);
        expect(new Set(delivered.map((r) => r.headers["apns-collapse-id"])).size).toBe(2);
        expect(delivered[0]?.headers["apns-id"]).toBe(
          harness.state.sentRequests[0]?.headers["apns-id"],
        );
        expect(delivered[0]?.headers["apns-id"]).toMatch(
          /^[a-f\d]{8}-[a-f\d]{4}-8[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/,
        );
        expect(delivered[1]?.headers["apns-id"]).not.toBe(delivered[0]?.headers["apns-id"]);
        const accepted = yield* service.getStatus;
        const expectedReceipt = DateTime.formatIso(DateTime.makeUnsafe(at + 10_900));
        expect(accepted.config.lastDeliveryAt).toBe(expectedReceipt);
        expect(accepted.devices[0]?.lastPushAt).toBe(expectedReceipt);
        const bodies = delivered.map((r) => JSON.parse(new TextDecoder().decode(r.body)));
        expect(bodies[0]).toMatchObject({
          aps: { alert: { title: "Atlas", body: "结果已准备好。" }, "mutable-content": 1 },
          body: { kind: "bot.message", environmentId: "env-mac-1", target: message.target },
          botAvatar: message.avatar,
        });
        expect(bodies[0].aps["thread-id"]).toBe(bodies[1].aps["thread-id"]);
        expect(delivered[0]?.authority).toContain("sandbox");
        yield* service.enqueueBotMessage(message);
        yield* service.deliverPendingAlerts;
        expect(harness.state.sentRequests).toHaveLength(3);
        yield* service.enqueueBotMessage({ ...message, messageId: "m3" });
        yield* sessions.revoke({ sessionId, revokedAt: yield* DateTime.now });
        yield* service.deliverPendingAlerts;
        expect(harness.state.sentRequests).toHaveLength(3);
      }).pipe(Effect.provide(harness.layer));
    }),
  );
  it.effect(
    "stores .p8 key only in ServerSecretStore and never exposes secrets or raw tokens",
    () =>
      Effect.gen(function* () {
        const harness = makeHarness();
        yield* Effect.gen(function* () {
          const service = yield* PrivatePushService.PrivatePushService;
          const secrets = yield* ServerSecretStore.ServerSecretStore;
          const pem = makeP256Pem();

          const saved = yield* service.saveConfig({
            enabled: true,
            teamId: "ab12cd34ef",
            keyId: "xy98zw76vu",
            bundleId: "ai.renaissancemind.bottega",
            apsEnvironment: "sandbox",
            alertsEnabled: true,
            privateKeyPem: pem,
          });

          expect(saved.config.enabled).toBe(true);
          expect(saved.config.configured).toBe(true);
          expect(saved.config.teamId).toBe("AB12CD34EF");
          expect(saved.config.keyId).toBe("XY98ZW76VU");
          expect(saved.config.keyFingerprint).toMatch(/^[0-9a-f]{16}$/);
          expect(JSON.stringify(saved)).not.toContain("BEGIN PRIVATE KEY");

          const storedBytes = yield* secrets.get(PrivatePushStore.APNS_PRIVATE_KEY_SECRET_NAME);
          expect(Option.isSome(storedBytes)).toBe(true);

          const widgetToken = "a1".repeat(32);
          const startToken = "b2".repeat(32);
          const reg = yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "My iPhone",
              bundleId: "ai.renaissancemind.bottega",
              apsEnvironment: "sandbox",
              iosMajorVersion: 26,
              widgetPushToken: widgetToken,
              widgetKinds: ["WorkspaceStatus", "SubscriptionUsage"],
              liveActivityPushToStartToken: startToken,
              issueWidgetSnapshotCredential: true,
            },
            AuthSessionId.make("session-1"),
          );

          expect(reg.apnsConfigured).toBe(true);
          expect(reg.device.hasWidgetPushToken).toBe(true);
          expect(reg.device.hasLiveActivityPushToStartToken).toBe(true);
          expect(reg.widgetSnapshotToken?.startsWith("t3w1.")).toBe(true);
          expect(JSON.stringify(reg.device)).not.toContain(widgetToken);
          expect(JSON.stringify(reg.device)).not.toContain(startToken);

          // Minimal widget snapshot bearer verifies cleanly and invalidates on re-issue or unregister.
          const verified = yield* service.verifyWidgetSnapshotBearer(reg.widgetSnapshotToken!);
          expect(verified?.deviceId).toBe("iphone-1");

          const rotated = yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "My iPhone",
              bundleId: "ai.renaissancemind.bottega",
              apsEnvironment: "sandbox",
              issueWidgetSnapshotCredential: true,
            },
            AuthSessionId.make("session-1"),
          );
          expect(yield* service.verifyWidgetSnapshotBearer(reg.widgetSnapshotToken!)).toBeNull();
          expect(
            (yield* service.verifyWidgetSnapshotBearer(rotated.widgetSnapshotToken!))?.deviceId,
          ).toBe("iphone-1");

          yield* service.unregisterDevice("iphone-1");
          expect(
            yield* service.verifyWidgetSnapshotBearer(rotated.widgetSnapshotToken!),
          ).toBeNull();
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect(
    "keeps session changes silent while refreshing widgets and updating activities already on the phone",
    () =>
      Effect.gen(function* () {
        let failUpdateTokenWithUnregistered = false;
        const harness = makeHarness({
          respond: (req) => {
            if (
              failUpdateTokenWithUnregistered &&
              req.headers["apns-push-type"] === "liveactivity"
            ) {
              return {
                status: 410,
                apnsId: "apns-gone",
                retryAfterSeconds: null,
                bodyText: JSON.stringify({ reason: "Unregistered" }),
              };
            }
            return {
              status: 200,
              apnsId: `apns-${harness.state.sentRequests.length}`,
              retryAfterSeconds: null,
              bodyText: "",
            };
          },
        });

        yield* Effect.gen(function* () {
          const service = yield* PrivatePushService.PrivatePushService;
          yield* TestClock.setTime(Date.parse("2026-11-29T10:00:00.000Z"));
          yield* service.saveConfig({
            enabled: true,
            teamId: "TEAM123456",
            keyId: "KEY1234567",
            bundleId: "ai.renaissancemind.bottega",
            apsEnvironment: "production",
            alertsEnabled: true,
            privateKeyPem: makeP256Pem(),
          });

          yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "iPhone 16 Pro",
              bundleId: "ai.renaissancemind.bottega",
              apsEnvironment: "production",
              iosMajorVersion: 26,
              widgetPushToken: "11".repeat(32),
              liveActivityPushToStartToken: "22".repeat(32),
              alertToken: "33".repeat(32),
              alertsEnabled: true,
              liveActivitiesEnabled: true,
              widgetsEnabled: true,
            },
            null,
          );

          // A pending approval must not start a lock-screen activity or send an alert.
          harness.state.threads = [
            makeThread({
              id: ThreadId.make("thread-1"),
              title: "Deploy migration",
              status: "waiting",
              activityRunStatus: "waiting",
              pendingRuntimeRequest: {
                requestId: "req-1",
                kind: "approval",
                title: "Run SQL",
              } as unknown as AgentAwarenessThread["pendingRuntimeRequest"],
            }),
          ];

          yield* service.syncNow;
          expect(harness.state.sentRequests.map((r) => r.headers["apns-push-type"])).toEqual([
            "widgets",
          ]);
          const countAfterStep1 = harness.state.sentRequests.length;
          yield* service.syncNow;
          expect(harness.state.sentRequests.length).toBe(countAfterStep1);

          // Step 3: Device registers per-activity update token; new input thread appears -> sends update (not start),
          // while widget push is still rate-limited until 60s elapse.
          yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "iPhone 16 Pro",
              bundleId: "ai.renaissancemind.bottega",
              apsEnvironment: "production",
              liveActivityUpdateToken: "44".repeat(32),
              activeActivityId: "act-1",
            },
            null,
          );
          yield* TestClock.adjust("25 seconds");
          harness.state.threads = [
            ...harness.state.threads,
            makeThread({
              id: ThreadId.make("thread-2"),
              title: "Need API key",
              status: "waiting",
              activityRunStatus: "waiting",
              pendingRuntimeRequest: {
                requestId: "req-2",
                kind: "user_input",
                title: "Provide key",
              } as unknown as AgentAwarenessThread["pendingRuntimeRequest"],
            }),
          ];

          yield* service.syncNow;
          const step3Reqs = harness.state.sentRequests.slice(countAfterStep1);
          expect(step3Reqs.map((r) => r.headers["apns-push-type"])).toEqual(["liveactivity"]);
          const updateBody = JSON.parse(new TextDecoder().decode(step3Reqs[0]!.body));
          expect(updateBody.aps.event).toBe("update");
          expect(JSON.parse(updateBody.aps["content-state"].props).attentionCount).toBe(2);

          // Step 4: After 60s, all attention clears -> widget push fires + Live Activity sends "end" and clears update token.
          const countBeforeEnd = harness.state.sentRequests.length;
          yield* TestClock.adjust("40 seconds");
          harness.state.threads = [];
          yield* service.syncNow;

          const endReqs = harness.state.sentRequests.slice(countBeforeEnd);
          expect(endReqs.map((r) => r.headers["apns-push-type"])).toEqual([
            "widgets",
            "liveactivity",
          ]);
          const endBody = JSON.parse(new TextDecoder().decode(endReqs[1]!.body));
          expect(endBody.aps.event).toBe("end");
          const statusAfterEnd = yield* service.getStatus;
          expect(statusAfterEnd.devices[0]?.hasLiveActivityUpdateToken).toBe(false);

          // Step 5: 410 Unregistered automatically prunes the offending token.
          yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "iPhone 16 Pro",
              bundleId: "ai.renaissancemind.bottega",
              apsEnvironment: "production",
              liveActivityUpdateToken: "55".repeat(32),
            },
            null,
          );
          failUpdateTokenWithUnregistered = true;
          harness.state.threads = [
            makeThread({
              id: ThreadId.make("thread-3"),
              title: "Failing run",
              status: "failed",
              activityRunStatus: null,
            }),
          ];
          yield* TestClock.adjust("65 seconds");
          yield* service.syncNow;

          const statusAfter410 = yield* service.getStatus;
          expect(statusAfter410.devices[0]?.hasLiveActivityUpdateToken).toBe(false);
          expect(statusAfter410.devices[0]?.hasWidgetPushToken).toBe(true);
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect("builds read-only widget snapshot without leaking provider emails", () =>
    Effect.gen(function* () {
      const harness = makeHarness({
        initialProviders: [
          {
            driver: "claudeAgent",
            instanceId: ProviderInstanceId.make("claude-1"),
            displayName: "alice@example.com",
            enabled: true,
            installed: true,
            status: "ready",
            auth: { status: "authenticated", email: "alice@example.com" },
            models: [],
            usageLimits: {
              checkedAt: "2026-11-29T09:59:00.000Z",
              windows: [
                {
                  id: "session",
                  kind: "session",
                  label: "5h session",
                  usedPercent: 35,
                  resetsAt: "2026-11-29T12:00:00.000Z",
                },
              ],
            },
          } as unknown as ServerProvider,
        ],
      });

      yield* Effect.gen(function* () {
        const service = yield* PrivatePushService.PrivatePushService;
        yield* TestClock.setTime(Date.parse("2026-11-29T10:00:00.000Z"));
        const snapshot = yield* service.getWidgetSnapshot();
        expect(snapshot.version).toBe(1);
        expect(snapshot.environmentLabel).toBe("MacBook Pro");
        expect(snapshot.providers[0]?.name).toBe("Claude");
        expect(snapshot.providers[0]?.windows[0]?.remaining).toBe(65);
        expect(JSON.stringify(snapshot)).not.toContain("alice@example.com");
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect(
    "attaches project icon metadata and thread grouping to non-Bot thread alerts only",
    () =>
      Effect.gen(function* () {
        const harness = makeHarness();
        yield* Effect.gen(function* () {
          const service = yield* PrivatePushService.PrivatePushService;
          const sessions = yield* AuthSessions.make;
          const at = Date.parse("2026-11-29T10:00:00.000Z");
          yield* TestClock.setTime(at);
          const sessionId = AuthSessionId.make("session-project-icon");
          yield* sessions.create({
            sessionId,
            subject: "iphone",
            scopes: ["orchestration:read"],
            method: "bearer-access-token",
            client: {
              label: "iPhone",
              os: "iOS",
              deviceType: "mobile",
              ipAddress: null,
              userAgent: null,
              browser: null,
            },
            issuedAt: DateTime.makeUnsafe(at),
            expiresAt: DateTime.makeUnsafe(at + 86_400_000),
          });
          yield* service.saveConfig({
            enabled: true,
            teamId: "A1B2C3D4E5",
            keyId: "9X8Y7Z6W5V",
            bundleId: "ai.renaissancemind.bottega",
            apsEnvironment: "production",
            alertsEnabled: true,
            privateKeyPem: makeP256Pem(),
          });
          yield* service.registerDevice(
            {
              deviceId: "iphone-icon",
              label: "iPhone 16 Pro",
              bundleId: "ai.renaissancemind.bottega",
              apsEnvironment: "production",
              alertToken: "66".repeat(32),
              botMessagesEnabled: true,
              categories: {
                botMessages: true,
                threadAttention: true,
                threadCompletion: true,
                collaborationRooms: true,
                usageLimits: true,
                agentNotifications: true,
              },
              categoriesRevision: 1,
            },
            sessionId,
          );
          harness.state.threads = [
            makeThread({
              id: ThreadId.make("thread-icon-1"),
              projectId: ProjectId.make("proj-icon"),
              title: "Ship icon support",
            }),
            makeThread({
              id: ThreadId.make("thread-fallback-1"),
              projectId: ProjectId.make("proj-1"),
              title: "No icon project thread",
            }),
          ];
          expect(
            yield* service.enqueueAlert({
              category: "threadAttention",
              key: "icon-approval",
              title: "Approval needed",
              body: "Ship icon support",
              data: {
                kind: "thread.notification",
                environmentId: EnvironmentId.make("env-mac-1"),
                threadId: ThreadId.make("thread-icon-1"),
              },
            }),
          ).toBe(1);
          expect(
            yield* service.enqueueAlert({
              category: "threadAttention",
              key: "fallback-approval",
              title: "Approval needed",
              body: "No icon project thread",
              data: {
                kind: "thread.notification",
                environmentId: EnvironmentId.make("env-mac-1"),
                threadId: ThreadId.make("thread-fallback-1"),
              },
            }),
          ).toBe(1);
          expect(
            yield* service.enqueueAlert({
              category: "usageLimits",
              key: "icon-limit",
              title: "Account usage limit reached",
              body: "Claude",
              data: {
                kind: "usage.limit",
                environmentId: EnvironmentId.make("env-mac-1"),
              },
            }),
          ).toBe(1);

          yield* service.deliverPendingAlerts;
          expect(harness.state.sentRequests).toHaveLength(3);
          const threadPayload = JSON.parse(
            new TextDecoder().decode(harness.state.sentRequests[0]!.body),
          ) as {
            aps: Record<string, unknown>;
            botAvatar?: { kind: string; text?: string; color?: string };
          };
          expect(threadPayload.aps["mutable-content"]).toBe(1);
          expect(typeof threadPayload.aps["thread-id"]).toBe("string");
          expect(threadPayload.botAvatar).toEqual({
            kind: "text",
            text: "PA",
            color: "#10b981",
          });

          const fallbackPayload = JSON.parse(
            new TextDecoder().decode(harness.state.sentRequests[1]!.body),
          ) as {
            aps: Record<string, unknown>;
            botAvatar?: unknown;
          };
          expect(typeof fallbackPayload.aps["thread-id"]).toBe("string");
          expect(fallbackPayload.aps["mutable-content"]).toBeUndefined();
          expect(fallbackPayload.botAvatar).toBeUndefined();

          const usagePayload = JSON.parse(
            new TextDecoder().decode(harness.state.sentRequests[2]!.body),
          ) as {
            aps: Record<string, unknown>;
            botAvatar?: unknown;
          };
          expect(usagePayload.aps["mutable-content"]).toBeUndefined();
          expect(usagePayload.botAvatar).toBeUndefined();
        }).pipe(Effect.provide(harness.layer));
      }),
  );
});

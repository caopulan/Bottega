// @effect-diagnostics nodeBuiltinImport:off -- Generates ephemeral P-256 keys for local APNs tests.
import * as NodeCrypto from "node:crypto";
import {
  AuthSessionId,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type ExecutionEnvironmentDescriptor,
  type Project,
  type ServerProvider,
} from "@t3tools/contracts";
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

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProjectionStoreV2 from "../orchestration-v2/ProjectionStore.ts";
import type { AgentAwarenessThread } from "../orchestration-v2/ProjectionStore.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as UsageLimitSources from "../usage/UsageLimitSources.ts";
import * as ApnsClient from "./ApnsClient.ts";
import * as PrivatePushService from "./PrivatePushService.ts";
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

  const layer = Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-private-push-" });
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
            }),
          close: Effect.void,
        }),
      );

      const envLayer = Layer.succeed(ServerEnvironment.ServerEnvironment, {
        getEnvironmentId: Effect.succeed(descriptor.environmentId),
        getDescriptor: Effect.succeed(descriptor),
      });

      const projectionLayer = Layer.succeed(ProjectionStoreV2.ProjectionStoreV2, {
        getAgentAwarenessSnapshot: () =>
          Effect.succeed({ snapshotSequence: 1, threads: state.threads }),
      } as unknown as ProjectionStoreV2.ProjectionStoreV2["Service"]);

      const projectLayer = Layer.succeed(ProjectService.ProjectService, {
        snapshot: Effect.succeed({ projects: [project], revision: 1 }),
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

      return Layer.mergeAll(serviceLayer, storeLayer, secretStoreLayer);
    }),
  ).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)));

  return { state, layer };
}

describe("PrivatePushService", () => {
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
            bundleId: "app.chunqiu.t3.mobile",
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
              bundleId: "app.chunqiu.t3.mobile",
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
              bundleId: "app.chunqiu.t3.mobile",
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
    "drives widget push dedupe/rate-limit, ActivityKit start/update/end, alert gating, and dead-token cleanup",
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
            bundleId: "app.chunqiu.t3.mobile",
            apsEnvironment: "production",
            alertsEnabled: true,
            privateKeyPem: makeP256Pem(),
          });

          yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "iPhone 16 Pro",
              bundleId: "app.chunqiu.t3.mobile",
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

          // Step 1: One approval thread appears -> sends widget push + Live Activity push-to-start + alert!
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
            "liveactivity",
            "alert",
          ]);
          const startBody = JSON.parse(
            new TextDecoder().decode(harness.state.sentRequests[1]!.body),
          );
          expect(startBody.aps.event).toBe("start");
          expect(startBody.aps["attributes-type"]).toBe("LiveActivityAttributes");
          expect(startBody.aps["content-state"].name).toBe("WorkspaceActivity");
          const parsedProps = JSON.parse(startBody.aps["content-state"].props);
          expect(parsedProps.attentionCount).toBe(1);
          expect(parsedProps.attention[0].title).toBe("Deploy migration");

          // Step 2: Immediate re-sync with identical state sends nothing (deduped).
          const countAfterStep1 = harness.state.sentRequests.length;
          yield* service.syncNow;
          expect(harness.state.sentRequests.length).toBe(countAfterStep1);

          // Step 3: Device registers per-activity update token; new input thread appears -> sends update (not start),
          // while widget push is still rate-limited until 60s elapse.
          yield* service.registerDevice(
            {
              deviceId: "iphone-1",
              label: "iPhone 16 Pro",
              bundleId: "app.chunqiu.t3.mobile",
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
          expect(step3Reqs.map((r) => r.headers["apns-push-type"])).toEqual([
            "liveactivity",
            "alert",
          ]);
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
              bundleId: "app.chunqiu.t3.mobile",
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
});

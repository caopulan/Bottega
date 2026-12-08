import {
  isBotExecutionThread,
  PRIVATE_PUSH_APNS_PAYLOAD_BYTES,
  PrivatePushRpcError,
  privatePushBotKey,
  type PrivateBotPushAvatar,
  type PrivatePushBotIdentity,
  type PrivatePushSetMutedBotInput,
  type PrivatePushSetDeviceCategoriesInput,
  type AuthSessionId,
  type PrivatePushCategory,
  type PrivateAlertNotificationData,
  ThreadId,
  type PrivatePushApnsConfigInput,
  type PrivatePushDeviceRegisterInput,
  type PrivatePushDeviceRegisterResult,
  type PrivatePushStatusResult,
  type PrivatePushTestInput,
  type PrivatePushTestResult,
  type PrivateWidgetSnapshotResponse,
  type PrivateWidgetTokenUpdateInput,
} from "@renaissancemind/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- APNs collapse identifiers must fit in 64 bytes.
import * as NodeCrypto from "node:crypto";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProjectionStoreV2 from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectFaviconResolver from "../project/ProjectFaviconResolver.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as UsageLimitSources from "../usage/UsageLimitSources.ts";
import * as ApnsClient from "./ApnsClient.ts";
import { botMessageNotification, type BotMainMessage } from "./BotMainMessage.ts";
import { fallbackProjectPushAvatar, makeProjectPushIconResolver } from "./ProjectPushIcon.ts";
import * as PrivatePushStore from "./PrivatePushStore.ts";
import {
  buildPrivateWidgetSnapshot,
  buildWorkspaceLiveActivityProps,
  computeLiveActivityFingerprint,
  computeWidgetRefreshFingerprint,
  PRIVATE_WIDGET_STALE_AFTER_MS,
} from "./PrivateWidgetSnapshot.ts";

const TEAM_ID_PATTERN = /^[A-Z0-9]{10}$/;
const KEY_ID_PATTERN = /^[A-Z0-9]{10}$/;
const BUNDLE_ID_PATTERN = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const HEX_TOKEN_PATTERN = /^[0-9a-fA-F]{32,512}$/;

// Respect WidgetKit's daily budget (~40-70 reloads/day): never trigger widget pushes faster than once per 60s per device.
const WIDGET_PUSH_MIN_INTERVAL_MS = 60_000;
// Avoid hammering ActivityKit on rapid streaming edits when attention list hasn't changed.
const LIVE_ACTIVITY_UPDATE_MIN_INTERVAL_MS = 15_000;
const ALERT_PUSH_LIFETIME_MS = 24 * 60 * 60 * 1000;
const alertPayloadJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));
const decodeAlertPayload = Schema.decodeUnknownOption(alertPayloadJson);
const encodeAlertPayload = Schema.encodeEffect(alertPayloadJson);
const encodeLivePropsJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export interface PrivateAlert {
  readonly key: string;
  readonly category: Exclude<PrivatePushCategory, "botMessages">;
  readonly title: string;
  readonly body: string;
  readonly data: PrivateAlertNotificationData;
  readonly bot?: PrivatePushBotIdentity;
  readonly dedupe?: { readonly key: string; readonly expiresAt: number };
}

export interface AgentNotificationResult {
  readonly queued: number;
  readonly status:
    | "queued"
    | "disabled"
    | "not_configured"
    | "no_devices"
    | "rate_limited"
    | "thread_not_found";
}

interface DeviceDispatchState {
  widgetFingerprint: string | null;
  lastWidgetPushMs: number;
  liveActivityFingerprint: string | null;
  lastLiveActivityPushMs: number;
  lastAttentionKeys: string | null;
  backoffUntilMs: number;
  consecutiveFailures: number;
}

export class PrivatePushService extends Context.Service<
  PrivatePushService,
  {
    readonly setMutedBot: (
      input: PrivatePushSetMutedBotInput,
    ) => Effect.Effect<PrivatePushStatusResult, PrivatePushRpcError>;
    readonly setDeviceCategories: (
      input: PrivatePushSetDeviceCategoriesInput,
    ) => Effect.Effect<PrivatePushStatusResult, PrivatePushRpcError>;
    readonly getStatus: Effect.Effect<PrivatePushStatusResult, PrivatePushRpcError>;
    readonly saveConfig: (
      input: PrivatePushApnsConfigInput,
    ) => Effect.Effect<PrivatePushStatusResult, PrivatePushRpcError>;
    readonly registerDevice: (
      input: PrivatePushDeviceRegisterInput,
      sessionId: AuthSessionId | null,
    ) => Effect.Effect<PrivatePushDeviceRegisterResult, PrivatePushRpcError>;
    readonly unregisterDevice: (
      deviceId: string,
    ) => Effect.Effect<{ readonly ok: boolean }, PrivatePushRpcError>;
    readonly removeDevice: (
      deviceId: string,
    ) => Effect.Effect<PrivatePushStatusResult, PrivatePushRpcError>;
    readonly sendTestPush: (
      input: PrivatePushTestInput,
    ) => Effect.Effect<PrivatePushTestResult, PrivatePushRpcError>;
    readonly verifyWidgetSnapshotBearer: (
      token: string,
    ) => Effect.Effect<PrivatePushStore.VerifiedWidgetSnapshotToken | null>;
    readonly updateWidgetTokenForDevice: (
      deviceId: string,
      input: PrivateWidgetTokenUpdateInput,
    ) => Effect.Effect<{ readonly ok: boolean }, PrivatePushRpcError>;
    readonly getWidgetSnapshot: (
      deviceId?: string,
    ) => Effect.Effect<PrivateWidgetSnapshotResponse, PrivatePushRpcError>;
    readonly syncNow: Effect.Effect<void>;
    readonly botMessageSubscriptions: Stream.Stream<boolean, PrivatePushRpcError>;
    readonly enqueueBotMessage: (
      message: BotMainMessage,
    ) => Effect.Effect<void, PrivatePushRpcError>;
    readonly deliverPendingAlerts: Effect.Effect<number | null, PrivatePushRpcError>;
    readonly enqueueAlert: (input: PrivateAlert) => Effect.Effect<number, PrivatePushRpcError>;
    readonly sendNotification: (input: {
      readonly callerThreadId: ThreadId;
      readonly threadId?: ThreadId;
      readonly title: string;
      readonly body: string;
    }) => Effect.Effect<AgentNotificationResult, PrivatePushRpcError>;
    readonly waitForAlert: Effect.Effect<void>;
  }
>()("bottega/privatePush/PrivatePushService") {}

export class AgentNotificationSender extends Context.Service<
  AgentNotificationSender,
  Pick<PrivatePushService["Service"], "sendNotification">
>()("bottega/privatePush/PrivatePushService/AgentNotificationSender") {}

export const agentNotificationSenderLayer = Layer.effect(
  AgentNotificationSender,
  Effect.gen(function* () {
    const push = yield* Effect.serviceOption(PrivatePushService);
    return {
      sendNotification: Option.isSome(push)
        ? push.value.sendNotification
        : () => Effect.succeed({ status: "not_configured", queued: 0 }),
    };
  }),
);

function normalizeOptionalToken(
  incoming: string | null | undefined,
  existing: string | null,
): { readonly value: string | null; readonly invalid: boolean } {
  if (incoming === undefined) return { value: existing, invalid: false };
  if (incoming === null) return { value: null, invalid: false };
  const trimmed = incoming.trim();
  if (trimmed.length === 0) return { value: null, invalid: false };
  if (!HEX_TOKEN_PATTERN.test(trimmed)) return { value: existing, invalid: true };
  return { value: trimmed.toLowerCase(), invalid: false };
}

function storeFailure(message: string) {
  return () =>
    new PrivatePushRpcError({
      code: "storage_failed",
      message,
    });
}

const make = Effect.gen(function* () {
  const store = yield* PrivatePushStore.PrivatePushStore;
  const apns = yield* ApnsClient.ApnsClient;
  const projections = yield* ProjectionStoreV2.ProjectionStoreV2;
  const projects = yield* ProjectService.ProjectService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const usageLimitSources = yield* UsageLimitSources.UsageLimitSources;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const environmentAuth = yield* Effect.serviceOption(EnvironmentAuth.EnvironmentAuth);
  const faviconResolver = yield* Effect.serviceOption(
    ProjectFaviconResolver.ProjectFaviconResolver,
  );
  const resolveProjectIcon = makeProjectPushIconResolver();

  const syncLock = yield* Semaphore.make(1);
  const alertDeliveryLock = yield* Semaphore.make(1);
  const enrollment = yield* SubscriptionRef.make(0);
  const deliveryWake = yield* Queue.dropping<void>(1);
  const enrollmentChanged = SubscriptionRef.update(enrollment, (n) => n + 1).pipe(
    Effect.andThen(Queue.offer(deliveryWake, undefined)),
  );
  const botMessageSubscriptions = SubscriptionRef.changes(enrollment).pipe(
    Stream.mapEffect(() =>
      Clock.currentTimeMillis.pipe(Effect.flatMap(store.alertOutbox.hasRecipients)),
    ),
    Stream.mapError(storeFailure("Could not read Bot notification subscriptions.")),
    Stream.changes,
  );
  const dispatchStateByDevice = new Map<string, DeviceDispatchState>();

  const getOrCreateDeviceState = (deviceId: string): DeviceDispatchState => {
    let state = dispatchStateByDevice.get(deviceId);
    if (!state) {
      state = {
        widgetFingerprint: null,
        lastWidgetPushMs: 0,
        liveActivityFingerprint: null,
        lastLiveActivityPushMs: 0,
        lastAttentionKeys: null,
        backoffUntilMs: 0,
        consecutiveFailures: 0,
      };
      dispatchStateByDevice.set(deviceId, state);
    }
    return state;
  };

  const loadApnsCredentials = Effect.fn("PrivatePushService.loadApnsCredentials")(function* () {
    const config = yield* store.getConfig;
    const keyOpt = yield* store.getPrivateKeyPem;
    if (
      !config.enabled ||
      !config.teamId ||
      !config.keyId ||
      !config.bundleId ||
      Option.isNone(keyOpt)
    ) {
      return { config, credentials: null };
    }
    return {
      config,
      credentials: {
        teamId: config.teamId,
        keyId: config.keyId,
        privateKeyPem: keyOpt.value,
        keyFingerprint: config.keyFingerprint ?? "stored",
      } satisfies ApnsClient.ApnsCredentials,
    };
  });

  const getStatus: PrivatePushService["Service"]["getStatus"] = Effect.gen(function* () {
    const [config, keyOpt, devices, mutedBots] = yield* Effect.all([
      store.getConfig,
      store.getPrivateKeyPem,
      store.listDevices,
      store.listMutedBots,
    ]).pipe(Effect.mapError(storeFailure("Failed to load private APNs status.")));

    return {
      config: PrivatePushStore.toPrivatePushApnsStatus(config, Option.isSome(keyOpt)),
      devices: devices.map(PrivatePushStore.toPrivatePushDeviceSummary),
      mutedBots,
    } satisfies PrivatePushStatusResult;
  }).pipe(Effect.withSpan("PrivatePushService.getStatus"));

  const setMutedBot = Effect.fn("PrivatePushService.setMutedBot")(function* (
    input: PrivatePushSetMutedBotInput,
  ) {
    yield* store
      .setMutedBot(input)
      .pipe(Effect.mapError(storeFailure("Failed to save Bot notification preference.")));
    yield* enrollmentChanged;
    return yield* getStatus;
  });
  const setDeviceCategories = Effect.fn("PrivatePushService.setDeviceCategories")(function* (
    input: PrivatePushSetDeviceCategoriesInput,
  ) {
    yield* store
      .setDeviceCategories(input)
      .pipe(Effect.mapError(storeFailure("Could not save categories.")));
    yield* enrollmentChanged;
    return yield* getStatus;
  });

  const saveConfig: PrivatePushService["Service"]["saveConfig"] = Effect.fn(
    "PrivatePushService.saveConfig",
  )(function* (input) {
    const [existing, existingKeyOpt] = yield* Effect.all([
      store.getConfig,
      store.getPrivateKeyPem,
    ]).pipe(Effect.mapError(storeFailure("Failed to load existing private APNs configuration.")));

    const nextTeamId =
      input.teamId !== undefined ? input.teamId.trim().toUpperCase() || null : existing.teamId;
    if (nextTeamId !== null && !TEAM_ID_PATTERN.test(nextTeamId)) {
      return yield* new PrivatePushRpcError({
        code: "invalid_config",
        message: "Apple Developer Team ID must be 10 uppercase letters or digits.",
      });
    }

    const nextKeyId =
      input.keyId !== undefined ? input.keyId.trim().toUpperCase() || null : existing.keyId;
    if (nextKeyId !== null && !KEY_ID_PATTERN.test(nextKeyId)) {
      return yield* new PrivatePushRpcError({
        code: "invalid_config",
        message: "APNs Key ID must be 10 uppercase letters or digits.",
      });
    }

    const nextBundleId =
      input.bundleId !== undefined ? input.bundleId.trim() || null : existing.bundleId;
    if (nextBundleId !== null && !BUNDLE_ID_PATTERN.test(nextBundleId)) {
      return yield* new PrivatePushRpcError({
        code: "invalid_config",
        message:
          "iOS Bundle ID must be a valid reverse-DNS identifier (e.g. ai.renaissancemind.bottega).",
      });
    }

    let nextKeyFingerprint = existing.keyFingerprint;
    let hasKey = Option.isSome(existingKeyOpt);

    if (input.clearPrivateKey === true) {
      yield* store.removePrivateKeyPem.pipe(
        Effect.mapError(storeFailure("Failed to remove APNs private key.")),
      );
      yield* apns.invalidateJwtCache;
      nextKeyFingerprint = null;
      hasKey = false;
    } else if (input.privateKeyPem !== undefined && input.privateKeyPem.trim().length > 0) {
      const validated = yield* ApnsClient.validateApnsPrivateKeyPem(input.privateKeyPem).pipe(
        Effect.mapError(
          (error) =>
            new PrivatePushRpcError({
              code: "invalid_config",
              message: error.message,
            }),
        ),
      );
      yield* store
        .savePrivateKeyPem(validated.pem)
        .pipe(Effect.mapError(storeFailure("Failed to store APNs private key.")));
      yield* apns.invalidateJwtCache;
      nextKeyFingerprint = validated.fingerprint;
      hasKey = true;
    }

    const nextEnabled = input.enabled ?? existing.enabled;
    const nextConfig: PrivatePushStore.StoredPrivatePushConfig = {
      enabled: nextEnabled,
      teamId: nextTeamId,
      keyId: nextKeyId,
      bundleId: nextBundleId,
      apsEnvironment: input.apsEnvironment ?? existing.apsEnvironment,
      alertsEnabled: input.alertsEnabled ?? existing.alertsEnabled,
      keyFingerprint: hasKey ? nextKeyFingerprint : null,
      updatedAt: DateTime.formatIso(yield* DateTime.now),
      lastDeliveryAt: existing.lastDeliveryAt,
      lastError: null,
    };

    yield* store
      .upsertConfig(nextConfig)
      .pipe(Effect.mapError(storeFailure("Failed to save private APNs configuration.")));
    yield* apns.invalidateJwtCache;
    yield* enrollmentChanged;

    return yield* getStatus;
  });

  const registerDevice: PrivatePushService["Service"]["registerDevice"] = Effect.fn(
    "PrivatePushService.registerDevice",
  )(function* (input, sessionId) {
    if (!BUNDLE_ID_PATTERN.test(input.bundleId)) {
      return yield* new PrivatePushRpcError({
        code: "invalid_config",
        message: "Device bundleId must be a valid reverse-DNS identifier.",
      });
    }

    const [existing, config, keyOpt] = yield* Effect.all([
      store.getDevice(input.deviceId),
      store.getConfig,
      store.getPrivateKeyPem,
    ]).pipe(Effect.mapError(storeFailure("Failed to read registered iOS device.")));

    const alertToken = normalizeOptionalToken(input.alertToken, existing?.alertToken ?? null);
    const widgetToken = normalizeOptionalToken(
      input.widgetPushToken,
      existing?.widgetPushToken ?? null,
    );
    const startToken = normalizeOptionalToken(
      input.liveActivityPushToStartToken,
      existing?.liveActivityPushToStartToken ?? null,
    );
    const updateToken = normalizeOptionalToken(
      input.liveActivityUpdateToken,
      existing?.liveActivityUpdateToken ?? null,
    );

    if (alertToken.invalid || widgetToken.invalid || startToken.invalid || updateToken.invalid) {
      return yield* new PrivatePushRpcError({
        code: "invalid_config",
        message: "APNs device tokens must be hexadecimal strings.",
      });
    }

    const nowMs = yield* Clock.currentTimeMillis;
    const nowIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
    const nextTokenVersion =
      input.issueWidgetSnapshotCredential === true
        ? (existing?.snapshotTokenVersion ?? 0) + 1
        : (existing?.snapshotTokenVersion ?? 1);

    // A token refresh resends the last app preferences. Only a new preference
    // revision overrides category changes made on the Mac in the meantime.
    const categories =
      input.categoriesRevision !== undefined &&
      input.categoriesRevision === existing?.categoriesRevision
        ? (existing.categories ?? input.categories)
        : (input.categories ?? existing?.categories);
    const categoriesRevision = input.categoriesRevision ?? existing?.categoriesRevision;

    const nextDevice: PrivatePushStore.StoredPrivatePushDevice = {
      deviceId: input.deviceId,
      sessionId: sessionId ?? existing?.sessionId ?? null,
      label: input.label,
      bundleId: input.bundleId,
      apsEnvironment: input.apsEnvironment,
      iosMajorVersion: input.iosMajorVersion ?? existing?.iosMajorVersion ?? null,
      appVersion: input.appVersion ?? existing?.appVersion ?? null,
      alertToken: alertToken.value,
      widgetPushToken: widgetToken.value,
      widgetKinds: input.widgetKinds ?? existing?.widgetKinds ?? [],
      liveActivityPushToStartToken: startToken.value,
      liveActivityUpdateToken: updateToken.value,
      activeActivityId:
        input.activeActivityId !== undefined
          ? input.activeActivityId
          : (existing?.activeActivityId ?? null),
      alertsEnabled: input.alertsEnabled ?? existing?.alertsEnabled ?? true,
      botMessagesEnabled: categories?.botMessages ?? input.botMessagesEnabled === true,
      ...(categories ? { categories } : {}),
      ...(categoriesRevision !== undefined ? { categoriesRevision } : {}),
      liveActivitiesEnabled: input.liveActivitiesEnabled ?? existing?.liveActivitiesEnabled ?? true,
      widgetsEnabled: input.widgetsEnabled ?? existing?.widgetsEnabled ?? true,
      snapshotTokenVersion: nextTokenVersion,
      lastRegisteredAt: nowIso,
      lastPushAt: existing?.lastPushAt ?? null,
      lastPushError: null,
      lastWidgetRefreshAt: existing?.lastWidgetRefreshAt ?? null,
    };

    yield* store
      .upsertDevice(nextDevice)
      .pipe(Effect.mapError(storeFailure("Failed to save iOS device registration.")));
    yield* enrollmentChanged;

    // Clear stale backoff when a device re-registers fresh tokens.
    const state = getOrCreateDeviceState(input.deviceId);
    state.backoffUntilMs = 0;
    state.consecutiveFailures = 0;

    const issued =
      input.issueWidgetSnapshotCredential === true
        ? yield* store
            .issueWidgetSnapshotToken({
              deviceId: nextDevice.deviceId,
              sessionId: nextDevice.sessionId,
              version: nextDevice.snapshotTokenVersion,
              nowMs,
            })
            .pipe(Effect.mapError(storeFailure("Failed to issue widget snapshot credential.")))
        : undefined;

    const apnsStatus = PrivatePushStore.toPrivatePushApnsStatus(config, Option.isSome(keyOpt));
    return {
      device: PrivatePushStore.toPrivatePushDeviceSummary(nextDevice),
      apnsConfigured: apnsStatus.enabled && apnsStatus.configured,
      ...(issued
        ? {
            widgetSnapshotToken: issued.token,
            widgetSnapshotTokenExpiresAt: issued.expiresAt,
          }
        : {}),
    } satisfies PrivatePushDeviceRegisterResult;
  });

  const unregisterDevice: PrivatePushService["Service"]["unregisterDevice"] = Effect.fn(
    "PrivatePushService.unregisterDevice",
  )(function* (deviceId) {
    dispatchStateByDevice.delete(deviceId);
    const deleted = yield* store
      .deleteDevice(deviceId)
      .pipe(Effect.mapError(storeFailure("Failed to unregister iOS device.")));
    yield* enrollmentChanged;
    return { ok: deleted };
  });

  const removeDevice: PrivatePushService["Service"]["removeDevice"] = Effect.fn(
    "PrivatePushService.removeDevice",
  )(function* (deviceId) {
    yield* unregisterDevice(deviceId);
    return yield* getStatus;
  });

  const verifyWidgetSnapshotBearer: PrivatePushService["Service"]["verifyWidgetSnapshotBearer"] =
    Effect.fn("PrivatePushService.verifyWidgetSnapshotBearer")(function* (token) {
      const nowMs = yield* Clock.currentTimeMillis;
      const verified = yield* store
        .verifyWidgetSnapshotToken(token, nowMs)
        .pipe(Effect.orElseSucceed(() => null));
      if (!verified) return null;

      const device = yield* store
        .getDevice(verified.deviceId)
        .pipe(Effect.orElseSucceed(() => null));
      if (!device || device.snapshotTokenVersion !== verified.version) return null;

      // If this device was registered under a client session, ensure that session is still active.
      if (verified.sessionId !== null && Option.isSome(environmentAuth)) {
        const sessions = yield* environmentAuth.value
          .listClientSessions(verified.sessionId)
          .pipe(Effect.orElseSucceed(() => []));
        const stillActive = sessions.some((session) => session.sessionId === verified.sessionId);
        if (!stillActive) return null;
      }

      return verified;
    });

  const updateWidgetTokenForDevice: PrivatePushService["Service"]["updateWidgetTokenForDevice"] =
    Effect.fn("PrivatePushService.updateWidgetTokenForDevice")(function* (deviceId, input) {
      const existing = yield* store
        .getDevice(deviceId)
        .pipe(Effect.mapError(storeFailure("Failed to look up device for widget token update.")));
      if (!existing) {
        return yield* new PrivatePushRpcError({
          code: "invalid_config",
          message: "Registered iOS device was not found.",
        });
      }
      const widgetToken = normalizeOptionalToken(input.widgetPushToken, existing.widgetPushToken);
      if (widgetToken.invalid) {
        return yield* new PrivatePushRpcError({
          code: "invalid_config",
          message: "Widget push token must be a hexadecimal string.",
        });
      }
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      yield* store
        .upsertDevice({
          ...existing,
          widgetPushToken: widgetToken.value,
          widgetKinds: input.widgetKinds ?? existing.widgetKinds,
          apsEnvironment: input.apsEnvironment ?? existing.apsEnvironment,
          bundleId: input.bundleId ?? existing.bundleId,
          lastRegisteredAt: nowIso,
          lastPushError: null,
        })
        .pipe(Effect.mapError(storeFailure("Failed to persist rotated widget push token.")));
      return { ok: true };
    });

  const computeCurrentSnapshot = Effect.fn("PrivatePushService.computeCurrentSnapshot")(
    function* () {
      const [nowMs, descriptor, awareness, projectSnapshot, providerList, limitSources] =
        yield* Effect.all([
          Clock.currentTimeMillis,
          serverEnvironment.getDescriptor,
          projections.getAgentAwarenessSnapshot(),
          projects.snapshot,
          providers.getProviders,
          usageLimitSources.current,
        ]);
      return buildPrivateWidgetSnapshot({
        environmentId: descriptor.environmentId,
        environmentLabel: descriptor.label,
        threads: awareness.threads,
        projects: projectSnapshot.projects,
        providers: providerList,
        usageLimitSources: limitSources,
        nowMs,
      });
    },
  );

  const getWidgetSnapshot: PrivatePushService["Service"]["getWidgetSnapshot"] = Effect.fn(
    "PrivatePushService.getWidgetSnapshot",
  )(function* (deviceId) {
    const { snapshot } = yield* computeCurrentSnapshot().pipe(
      Effect.mapError(storeFailure("Failed to assemble widget snapshot.")),
    );
    if (deviceId) {
      yield* store
        .recordDeviceWidgetRefresh(
          deviceId,
          DateTime.formatIso(DateTime.makeUnsafe(snapshot.generatedAt)),
        )
        .pipe(Effect.ignore);
    }
    return snapshot;
  });

  const deliverToDevice = Effect.fn("PrivatePushService.deliverToDevice")(function* (input: {
    readonly credentials: ApnsClient.ApnsCredentials;
    readonly device: PrivatePushStore.StoredPrivatePushDevice;
    readonly tokenColumn: PrivatePushStore.DeviceTokenColumn;
    readonly request: ApnsClient.ApnsRequest;
    readonly alertDelivery?: { readonly messageKey: string; readonly attempt: number };
  }) {
    const state = getOrCreateDeviceState(input.device.deviceId);
    const startedAt = yield* Clock.currentTimeMillis;
    const result = yield* apns.send(input.credentials, input.request).pipe(
      Effect.map((delivery) => ({ _tag: "delivered" as const, delivery })),
      Effect.catch((error) => Effect.succeed({ _tag: "transport_error" as const, error })),
    );
    const respondedAt = yield* Clock.currentTimeMillis;
    const nowIso = DateTime.formatIso(DateTime.makeUnsafe(respondedAt));
    if (input.alertDelivery) {
      const attributes =
        result._tag === "delivered"
          ? {
              status: result.delivery.status,
              reason: result.delivery.reason,
              apnsId: result.delivery.apnsId,
            }
          : { reason: result.error.reason, apnsId: input.request.apnsId };
      yield* Effect.logInfo("Private alert attempt").pipe(
        Effect.annotateLogs({
          ...input.alertDelivery,
          startedAt,
          respondedAt,
          elapsedMs: respondedAt - startedAt,
          ...attributes,
        }),
      );
    }

    if (result._tag === "transport_error") {
      state.consecutiveFailures += 1;
      const delayMs = Math.min(5 * 60_000, 5_000 * 2 ** Math.min(state.consecutiveFailures - 1, 5));
      state.backoffUntilMs = startedAt + delayMs;
      yield* store
        .recordDeviceDelivery({ deviceId: input.device.deviceId, error: result.error.message })
        .pipe(Effect.ignore);
      yield* store.recordConfigDelivery({ error: result.error.message }).pipe(Effect.ignore);
      return {
        ok: false,
        error: result.error.message,
        retryable:
          result.error._tag === "ApnsTransportError" && result.error.reason !== "payload_too_large",
      };
    }

    const { delivery } = result;
    if (delivery.ok) {
      state.consecutiveFailures = 0;
      state.backoffUntilMs = 0;
      yield* store
        .recordDeviceDelivery({ deviceId: input.device.deviceId, pushedAt: nowIso, error: null })
        .pipe(Effect.ignore);
      yield* store.recordConfigDelivery({ deliveredAt: nowIso, error: null }).pipe(Effect.ignore);
      return { ok: true, error: null, retryable: false };
    }

    const errorMessage = `APNs ${delivery.status}${delivery.reason ? ` (${delivery.reason})` : ""}`;
    if (delivery.invalidToken) {
      yield* store
        .clearDeviceToken(input.device.deviceId, input.tokenColumn, errorMessage)
        .pipe(Effect.ignore);
    } else if (delivery.retryable) {
      state.consecutiveFailures += 1;
      state.backoffUntilMs =
        respondedAt +
        (delivery.retryAfterMs ??
          Math.min(5 * 60_000, 5_000 * 2 ** Math.min(state.consecutiveFailures - 1, 5)));
      yield* store
        .recordDeviceDelivery({ deviceId: input.device.deviceId, error: errorMessage })
        .pipe(Effect.ignore);
    } else {
      yield* store
        .recordDeviceDelivery({ deviceId: input.device.deviceId, error: errorMessage })
        .pipe(Effect.ignore);
    }
    yield* store.recordConfigDelivery({ error: errorMessage }).pipe(Effect.ignore);
    return { ok: false, error: errorMessage, retryable: delivery.retryable };
  });

  const resolveThreadProjectIcon = Effect.fn("PrivatePushService.resolveThreadProjectIcon")(
    function* (data: PrivateAlertNotificationData) {
      if (data.kind !== "thread.notification" && data.kind !== "agent.notification") return null;
      const thread = yield* projections
        .getThreadShell(ThreadId.make(data.threadId))
        .pipe(Effect.orElseSucceed(() => null));
      if (!thread || isBotExecutionThread(thread.id)) return null;
      const projectOpt = yield* projects
        .getById(thread.projectId)
        .pipe(Effect.orElseSucceed(() => Option.none()));
      if (Option.isNone(projectOpt)) return null;
      const project = projectOpt.value;
      const fallback = fallbackProjectPushAvatar(project);
      const needsFavicon =
        (!project.projectIcon || project.projectIcon.kind === "image") &&
        Option.isSome(faviconResolver);
      const resolvedFaviconPath = needsFavicon
        ? yield* faviconResolver.value
            .resolvePath(project.workspaceRoot, project.faviconPath ?? undefined)
            .pipe(
              Effect.orElseSucceed(() => null),
              Effect.timeoutOrElse({
                duration: "250 millis",
                orElse: () => Effect.succeed(null),
              }),
            )
        : null;
      const avatar = yield* Effect.promise(() =>
        resolveProjectIcon(project, resolvedFaviconPath).catch(() => fallback),
      ).pipe(
        Effect.timeoutOrElse({
          duration: "500 millis",
          orElse: () => Effect.succeed(fallback),
        }),
      );
      const threadGroup = NodeCrypto.createHash("sha256")
        .update(data.environmentId)
        .update("\0project\0")
        .update(project.id)
        .digest("base64url");
      return { avatar: avatar.kind === "none" ? null : avatar, fallback, threadGroup };
    },
  );

  const enqueueAlert = Effect.fn("PrivatePushService.enqueueAlert")(
    function* (input: PrivateAlert) {
      const now = yield* Clock.currentTimeMillis;
      const key = NodeCrypto.createHash("sha256")
        .update(input.category + ":" + input.key)
        .digest("base64url");
      const alert = {
        title: Array.from(input.title).slice(0, 80).join(""),
        body: Array.from(input.body).slice(0, 300).join(""),
      };
      const projectIcon = yield* resolveThreadProjectIcon(input.data);
      const buildPayload = (
        avatar: PrivateBotPushAvatar | null,
        threadGroup: string | null,
      ): Record<string, Schema.Json> => ({
        aps: {
          alert,
          sound: "default",
          ...(threadGroup ? { "thread-id": threadGroup } : {}),
          ...(avatar && avatar.kind !== "none" ? { "mutable-content": 1 } : {}),
        },
        body: input.data,
        ...(avatar && avatar.kind !== "none" ? { botAvatar: avatar } : {}),
      });
      let encoded = yield* encodeAlertPayload(
        buildPayload(projectIcon?.avatar ?? null, projectIcon?.threadGroup ?? null),
      );
      if (
        Buffer.byteLength(encoded) > PRIVATE_PUSH_APNS_PAYLOAD_BYTES &&
        projectIcon?.avatar?.kind === "image"
      ) {
        encoded = yield* encodeAlertPayload(
          buildPayload(projectIcon.fallback, projectIcon.threadGroup),
        );
      }
      if (Buffer.byteLength(encoded) > PRIVATE_PUSH_APNS_PAYLOAD_BYTES && projectIcon) {
        encoded = yield* encodeAlertPayload(buildPayload(null, projectIcon.threadGroup));
      }
      if (Buffer.byteLength(encoded) > PRIVATE_PUSH_APNS_PAYLOAD_BYTES) return 0;
      const count = yield* store.alertOutbox.enqueue(
        key,
        encoded,
        now + ALERT_PUSH_LIFETIME_MS,
        now,
        input.category,
        input.bot ? privatePushBotKey(input.bot) : null,
        input.dedupe
          ? {
              ...input.dedupe,
              key: NodeCrypto.createHash("sha256")
                .update(input.category + ":" + input.dedupe.key)
                .digest("base64url"),
            }
          : undefined,
      );
      if (count > 0) yield* Queue.offer(deliveryWake, undefined);
      return count;
    },
    Effect.mapError(storeFailure("Could not queue the notification.")),
  );

  const notificationLock = yield* Semaphore.make(1);
  const lastAgentNotification = new Map<ThreadId, number>();
  const AGENT_NOTIFICATION_COOLDOWN_MS = 60_000;
  const sendNotification = Effect.fn("PrivatePushService.sendNotification")(function* (
    input: Parameters<PrivatePushService["Service"]["sendNotification"]>[0],
  ) {
    return yield* notificationLock.withPermit(
      Effect.gen(function* (): Effect.fn.Return<AgentNotificationResult, PrivatePushRpcError> {
        const loaded = yield* loadApnsCredentials().pipe(
          Effect.mapError(storeFailure("Could not read APNs configuration.")),
        );
        if (
          loaded.config.teamId === null ||
          loaded.config.keyId === null ||
          loaded.config.keyFingerprint === null
        )
          return { status: "not_configured", queued: 0 };
        if (!loaded.config.enabled || !loaded.config.alertsEnabled)
          return { status: "disabled", queued: 0 };
        if (!loaded.credentials) return { status: "not_configured", queued: 0 };
        const target = input.threadId ?? input.callerThreadId;
        const thread = yield* projections
          .getThreadShell(target)
          .pipe(Effect.mapError(storeFailure("Could not read notification thread.")));
        if (!thread) return { status: "thread_not_found", queued: 0 };
        const now = yield* Clock.currentTimeMillis;
        for (const [key, time] of lastAgentNotification) {
          if (now - time >= AGENT_NOTIFICATION_COOLDOWN_MS) lastAgentNotification.delete(key);
        }
        if (lastAgentNotification.has(input.callerThreadId))
          return { status: "rate_limited", queued: 0 };
        const queued = yield* enqueueAlert({
          key: input.callerThreadId + ":" + now,
          category: "agentNotifications",
          title: input.title,
          body: input.body,
          data: {
            kind: "agent.notification",
            environmentId: yield* serverEnvironment.getEnvironmentId,
            threadId: target,
          },
        });
        if (queued > 0) lastAgentNotification.set(input.callerThreadId, now);
        return { status: queued > 0 ? "queued" : "no_devices", queued };
      }),
    );
  });

  const enqueueBotMessage = Effect.fn("PrivatePushService.enqueueBotMessage")(
    function* (message: BotMainMessage) {
      const now = yield* Clock.currentTimeMillis;
      const expiresAt = Math.min(message.createdAt, now) + ALERT_PUSH_LIFETIME_MS;
      if (!Number.isFinite(expiresAt) || expiresAt <= now) return;
      const notification = botMessageNotification(
        yield* serverEnvironment.getEnvironmentId,
        message,
      );
      if (!notification) return;
      const recipients = yield* store.alertOutbox.enqueue(
        notification.key,
        yield* encodeAlertPayload(notification.payload),
        expiresAt,
        now,
        "botMessages",
        privatePushBotKey(message.target),
      );
      if (!recipients) return;
      const enqueuedAt = yield* Clock.currentTimeMillis;
      yield* Effect.logInfo("Bot push enqueued").pipe(
        Effect.annotateLogs({
          messageKey: notification.key,
          createdAt: message.createdAt,
          enqueuedAt,
          recipients,
        }),
      );
      yield* Queue.offer(deliveryWake, undefined);
    },
    Effect.mapError(storeFailure("Could not queue the Bot notification.")),
  );

  const deliverPendingAlerts = alertDeliveryLock
    .withPermit(
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        yield* store.alertOutbox.prune(now);
        const rows = yield* store.alertOutbox.due(now);
        if (rows.length === 0) return yield* store.alertOutbox.nextWake;
        const { credentials } = yield* loadApnsCredentials();
        for (const row of rows) {
          const attemptAt = yield* Clock.currentTimeMillis;
          const device = yield* store.getDevice(row.device_id);
          const payload = decodeAlertPayload(row.payload);
          if (
            row.expires_at <= attemptAt ||
            !credentials ||
            !device?.alertToken ||
            Option.isNone(payload) ||
            !(yield* store.alertOutbox.authorized(row, yield* Clock.currentTimeMillis))
          ) {
            yield* store.alertOutbox.finish(row);
            continue;
          }
          const state = getOrCreateDeviceState(device.deviceId);
          if (state.backoffUntilMs > attemptAt) {
            yield* store.alertOutbox.reschedule(row, state.backoffUntilMs, "backoff");
            continue;
          }
          const result = yield* deliverToDevice({
            credentials,
            device,
            tokenColumn: "alert_token",
            alertDelivery: { messageKey: row.message_key, attempt: row.attempts + 1 },
            request: {
              environment: device.apsEnvironment,
              deviceToken: device.alertToken,
              pushType: "alert",
              topic: device.bundleId,
              priority: 10,
              collapseId: row.message_key,
              apnsId: ApnsClient.botApnsRequestId(row.message_key, device.deviceId),
              expiration: Math.floor(row.expires_at / 1000),
              payload: payload.value,
            },
          });
          if (result.retryable) {
            const delay = Math.min(300_000, 5_000 * 2 ** Math.min(row.attempts, 6));
            yield* store.alertOutbox.reschedule(
              row,
              Math.max(attemptAt + delay, state.backoffUntilMs),
              "retry",
            );
          } else {
            yield* store.alertOutbox.finish(row);
          }
        }
        return yield* store.alertOutbox.nextWake;
      }),
    )
    .pipe(Effect.mapError(storeFailure("Could not deliver pending notifications.")));

  const sendTestPush: PrivatePushService["Service"]["sendTestPush"] = Effect.fn(
    "PrivatePushService.sendTestPush",
  )(function* (input) {
    const { config, credentials } = yield* loadApnsCredentials().pipe(
      Effect.mapError(storeFailure("Failed to load APNs credentials.")),
    );
    if (!credentials) {
      return yield* new PrivatePushRpcError({
        code: "not_configured",
        message: "Enable private APNs and configure Team ID, Key ID, Bundle ID, and .p8 key first.",
      });
    }
    const allDevices = yield* store.listDevices.pipe(
      Effect.mapError(storeFailure("Failed to list registered iOS devices.")),
    );
    const targetDevices = input.deviceId
      ? allDevices.filter((device) => device.deviceId === input.deviceId)
      : allDevices;

    let attempted = 0;
    let delivered = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const device of targetDevices) {
      const bundleId = device.bundleId || config.bundleId || "ai.renaissancemind.bottega";
      const env = device.apsEnvironment;
      if (device.widgetPushToken) {
        attempted += 1;
        const res = yield* deliverToDevice({
          credentials,
          device,
          tokenColumn: "widget_push_token",
          request: {
            environment: env,
            deviceToken: device.widgetPushToken,
            pushType: "widgets",
            topic: ApnsClient.apnsTopicForPushType(bundleId, "widgets"),
            priority: 10,
            collapseId: "t3-widget-refresh",
            payload: ApnsClient.buildWidgetRefreshPushPayload(),
          },
        });
        if (res.ok) delivered += 1;
        else {
          failed += 1;
          if (res.error) errors.push(`${device.label} (widget): ${res.error}`);
        }
      }
      if (
        input.includeAlert === true &&
        config.alertsEnabled &&
        (device.categories
          ? Object.values(device.categories).some(Boolean)
          : device.botMessagesEnabled) &&
        device.alertToken
      ) {
        attempted += 1;
        const res = yield* deliverToDevice({
          credentials,
          device,
          tokenColumn: "alert_token",
          request: {
            environment: env,
            deviceToken: device.alertToken,
            pushType: "alert",
            topic: ApnsClient.apnsTopicForPushType(bundleId, "alert"),
            priority: 10,
            payload: {
              aps: {
                alert: { title: "Bottega", body: "Bot message notifications are connected." },
                sound: "default",
              },
            },
          },
        });
        if (res.ok) delivered += 1;
        else {
          failed += 1;
          if (res.error) errors.push(`${device.label} (alert): ${res.error}`);
        }
      }
    }

    return { attempted, delivered, failed, errors } satisfies PrivatePushTestResult;
  });

  const runSyncNow = Effect.fn("PrivatePushService.syncNow")(function* () {
    const loaded = yield* loadApnsCredentials().pipe(Effect.orElseSucceed(() => null));
    if (!loaded || !loaded.credentials) return;

    const devices = yield* store.listDevices.pipe(Effect.orElseSucceed(() => []));
    if (devices.length === 0) return;

    const computed = yield* computeCurrentSnapshot().pipe(Effect.orElseSucceed(() => null));
    if (!computed) return;

    const { snapshot, checkedAt } = computed;
    const nowMs = snapshot.generatedAt;
    const nowSec = Math.floor(nowMs / 1000);
    const staleSec = Math.floor((nowMs + PRIVATE_WIDGET_STALE_AFTER_MS) / 1000);

    const widgetFingerprint = computeWidgetRefreshFingerprint(snapshot);
    const liveProps = buildWorkspaceLiveActivityProps({ snapshot, checkedAt });
    const livePropsJson = yield* encodeLivePropsJson(liveProps).pipe(
      Effect.orElseSucceed(() => "{}"),
    );
    const liveFingerprint = computeLiveActivityFingerprint(liveProps);
    const attentionKeys = snapshot.attention
      .map((item) => `${item.threadId}:${item.subStatus}`)
      .join("|");

    for (const device of devices) {
      const state = getOrCreateDeviceState(device.deviceId);
      if (state.backoffUntilMs > nowMs) continue;

      const bundleId = device.bundleId || loaded.config.bundleId || "ai.renaissancemind.bottega";
      const env = device.apsEnvironment;

      // 1. WidgetKit push-triggered timeline reload (no business payload in push).
      if (
        device.widgetsEnabled &&
        device.widgetPushToken &&
        widgetFingerprint !== state.widgetFingerprint &&
        nowMs - state.lastWidgetPushMs >= WIDGET_PUSH_MIN_INTERVAL_MS
      ) {
        const outcome = yield* deliverToDevice({
          credentials: loaded.credentials,
          device,
          tokenColumn: "widget_push_token",
          request: {
            environment: env,
            deviceToken: device.widgetPushToken,
            pushType: "widgets",
            topic: ApnsClient.apnsTopicForPushType(bundleId, "widgets"),
            priority: 5,
            collapseId: "t3-widget-refresh",
            payload: ApnsClient.buildWidgetRefreshPushPayload(),
          },
        });
        if (outcome.ok) {
          state.widgetFingerprint = widgetFingerprint;
          state.lastWidgetPushMs = nowMs;
        }
      }

      // Update only activities the user already started on the phone.
      if (device.liveActivitiesEnabled) {
        if (snapshot.attentionCount > 0) {
          if (device.liveActivityUpdateToken) {
            const attentionChanged = attentionKeys !== state.lastAttentionKeys;
            const dueForUpdate =
              liveFingerprint !== state.liveActivityFingerprint &&
              (attentionChanged ||
                nowMs - state.lastLiveActivityPushMs >= LIVE_ACTIVITY_UPDATE_MIN_INTERVAL_MS);
            if (dueForUpdate) {
              const outcome = yield* deliverToDevice({
                credentials: loaded.credentials,
                device,
                tokenColumn: "live_activity_update_token",
                request: {
                  environment: env,
                  deviceToken: device.liveActivityUpdateToken,
                  pushType: "liveactivity",
                  topic: ApnsClient.apnsTopicForPushType(bundleId, "liveactivity"),
                  priority: 10,
                  collapseId: "t3-workspace-activity",
                  payload: ApnsClient.buildLiveActivityUpdatePayload({
                    timestampSeconds: nowSec,
                    staleDateSeconds: staleSec,
                    propsJson: livePropsJson,
                  }),
                },
              });
              if (outcome.ok) {
                state.liveActivityFingerprint = liveFingerprint;
                state.lastLiveActivityPushMs = nowMs;
                state.lastAttentionKeys = attentionKeys;
              }
            }
          }
        } else {
          state.lastAttentionKeys = null;
          if (device.liveActivityUpdateToken) {
            const outcome = yield* deliverToDevice({
              credentials: loaded.credentials,
              device,
              tokenColumn: "live_activity_update_token",
              request: {
                environment: env,
                deviceToken: device.liveActivityUpdateToken,
                pushType: "liveactivity",
                topic: ApnsClient.apnsTopicForPushType(bundleId, "liveactivity"),
                priority: 10,
                collapseId: "t3-workspace-activity",
                payload: ApnsClient.buildLiveActivityEndPayload({
                  timestampSeconds: nowSec,
                  dismissalDateSeconds: nowSec,
                  propsJson: livePropsJson,
                }),
              },
            });
            if (outcome.ok) {
              state.liveActivityFingerprint = null;
              yield* store
                .clearDeviceToken(device.deviceId, "live_activity_update_token", null)
                .pipe(Effect.ignore);
            }
          }
        }
      }
    }
  });
  const syncNow: PrivatePushService["Service"]["syncNow"] = syncLock.withPermits(1)(runSyncNow());

  return PrivatePushService.of({
    getStatus,
    setMutedBot,
    setDeviceCategories,
    saveConfig,
    registerDevice,
    unregisterDevice,
    removeDevice,
    sendTestPush,
    verifyWidgetSnapshotBearer,
    updateWidgetTokenForDevice,
    getWidgetSnapshot,
    syncNow,
    botMessageSubscriptions,
    enqueueBotMessage,
    deliverPendingAlerts,
    enqueueAlert,
    sendNotification,
    waitForAlert: Queue.take(deliveryWake),
  });
});

export const layer = Layer.effect(PrivatePushService, make);

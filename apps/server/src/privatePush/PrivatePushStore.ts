import type {
  ApnsEnvironment,
  AuthSessionId,
  PrivatePushApnsStatus,
  PrivatePushDeviceSummary,
  PrivatePushCategories,
  PrivatePushSetMutedBotInput,
  PrivatePushSetDeviceCategoriesInput,
} from "@renaissancemind/contracts";
import {
  PrivatePushCategories as CategoriesSchema,
  PrivatePushMutedBot,
  privatePushBotKey,
} from "@renaissancemind/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as PayloadSigner from "../auth/PayloadSigner.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as PrivateAlertOutbox from "./PrivateAlertOutbox.ts";
import { base64UrlDecodeUtf8, base64UrlEncode } from "../auth/utils.ts";

export const APNS_PRIVATE_KEY_SECRET_NAME = "private-push-apns-p8";
const WIDGET_SNAPSHOT_HMAC_SECRET_NAME = "private-push-widget-snapshot-hmac";
const WIDGET_SNAPSHOT_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const encodeJsonString = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export type DeviceTokenColumn =
  | "alert_token"
  | "widget_push_token"
  | "live_activity_push_to_start_token"
  | "live_activity_update_token";

export interface StoredPrivatePushConfig {
  readonly enabled: boolean;
  readonly teamId: string | null;
  readonly keyId: string | null;
  readonly bundleId: string | null;
  readonly apsEnvironment: ApnsEnvironment;
  readonly alertsEnabled: boolean;
  readonly keyFingerprint: string | null;
  readonly updatedAt: string | null;
  readonly lastDeliveryAt: string | null;
  readonly lastError: string | null;
}

export interface StoredPrivatePushDevice {
  readonly deviceId: string;
  readonly sessionId: AuthSessionId | null;
  readonly label: string;
  readonly bundleId: string;
  readonly apsEnvironment: ApnsEnvironment;
  readonly iosMajorVersion: number | null;
  readonly appVersion: string | null;
  readonly alertToken: string | null;
  readonly widgetPushToken: string | null;
  readonly widgetKinds: readonly string[];
  readonly liveActivityPushToStartToken: string | null;
  readonly liveActivityUpdateToken: string | null;
  readonly activeActivityId: string | null;
  readonly alertsEnabled: boolean;
  readonly botMessagesEnabled: boolean;
  readonly categories?: PrivatePushCategories;
  readonly categoriesRevision?: number;
  readonly liveActivitiesEnabled: boolean;
  readonly widgetsEnabled: boolean;
  readonly snapshotTokenVersion: number;
  readonly lastRegisteredAt: string;
  readonly lastPushAt: string | null;
  readonly lastPushError: string | null;
  readonly lastWidgetRefreshAt: string | null;
}

export interface VerifiedWidgetSnapshotToken {
  readonly deviceId: string;
  readonly sessionId: AuthSessionId | null;
  readonly version: number;
  readonly expiresAtMs: number;
}

export class PrivatePushStoreError extends Schema.TaggedError<PrivatePushStoreError>()(
  "PrivatePushStoreError",
  {
    operation: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Private push storage operation '${this.operation}' failed.`;
  }
}

export class PrivatePushStore extends Context.Service<
  PrivatePushStore,
  {
    readonly listMutedBots: Effect.Effect<readonly PrivatePushMutedBot[], PrivatePushStoreError>;
    readonly setDeviceCategories: (
      input: PrivatePushSetDeviceCategoriesInput,
    ) => Effect.Effect<void, PrivatePushStoreError>;
    readonly setMutedBot: (
      input: PrivatePushSetMutedBotInput,
    ) => Effect.Effect<void, PrivatePushStoreError>;
    readonly alertOutbox: Effect.Success<typeof PrivateAlertOutbox.make>;
    readonly getConfig: Effect.Effect<StoredPrivatePushConfig, PrivatePushStoreError>;
    readonly upsertConfig: (
      config: StoredPrivatePushConfig,
    ) => Effect.Effect<void, PrivatePushStoreError>;
    readonly recordConfigDelivery: (input: {
      readonly deliveredAt?: string | null;
      readonly error: string | null;
    }) => Effect.Effect<void, PrivatePushStoreError>;
    readonly getPrivateKeyPem: Effect.Effect<Option.Option<string>, PrivatePushStoreError>;
    readonly savePrivateKeyPem: (pem: string) => Effect.Effect<void, PrivatePushStoreError>;
    readonly removePrivateKeyPem: Effect.Effect<void, PrivatePushStoreError>;
    readonly listDevices: Effect.Effect<readonly StoredPrivatePushDevice[], PrivatePushStoreError>;
    readonly getDevice: (
      deviceId: string,
    ) => Effect.Effect<StoredPrivatePushDevice | null, PrivatePushStoreError>;
    readonly upsertDevice: (
      device: StoredPrivatePushDevice,
    ) => Effect.Effect<void, PrivatePushStoreError>;
    readonly clearDeviceToken: (
      deviceId: string,
      column: DeviceTokenColumn,
      errorMessage: string | null,
    ) => Effect.Effect<void, PrivatePushStoreError>;
    readonly recordDeviceDelivery: (input: {
      readonly deviceId: string;
      readonly pushedAt?: string | null;
      readonly error: string | null;
    }) => Effect.Effect<void, PrivatePushStoreError>;
    readonly recordDeviceWidgetRefresh: (
      deviceId: string,
      refreshedAt: string,
    ) => Effect.Effect<void, PrivatePushStoreError>;
    readonly deleteDevice: (deviceId: string) => Effect.Effect<boolean, PrivatePushStoreError>;
    readonly issueWidgetSnapshotToken: (input: {
      readonly deviceId: string;
      readonly sessionId: AuthSessionId | null;
      readonly version: number;
      readonly nowMs: number;
    }) => Effect.Effect<
      { readonly token: string; readonly expiresAt: string },
      PrivatePushStoreError
    >;
    readonly verifyWidgetSnapshotToken: (
      token: string,
      nowMs: number,
    ) => Effect.Effect<VerifiedWidgetSnapshotToken | null, PrivatePushStoreError>;
  }
>()("bottega/privatePush/PrivatePushStore") {}

interface ConfigRow {
  readonly enabled: number;
  readonly team_id: string | null;
  readonly key_id: string | null;
  readonly bundle_id: string | null;
  readonly aps_environment: string;
  readonly alerts_enabled: number;
  readonly key_fingerprint: string | null;
  readonly updated_at: string;
  readonly last_delivery_at: string | null;
  readonly last_error: string | null;
}

interface DeviceRow {
  readonly device_id: string;
  readonly session_id: string | null;
  readonly label: string;
  readonly bundle_id: string;
  readonly aps_environment: string;
  readonly ios_major_version: number | null;
  readonly app_version: string | null;
  readonly alert_token: string | null;
  readonly widget_push_token: string | null;
  readonly widget_kinds_json: string;
  readonly live_activity_push_to_start_token: string | null;
  readonly live_activity_update_token: string | null;
  readonly active_activity_id: string | null;
  readonly alerts_enabled: number;
  readonly bot_messages_enabled: number;
  readonly alert_categories_json: string | null;
  readonly alert_categories_revision: number | null;
  readonly live_activities_enabled: number;
  readonly widgets_enabled: number;
  readonly snapshot_token_version: number;
  readonly last_registered_at: string;
  readonly last_push_at: string | null;
  readonly last_push_error: string | null;
  readonly last_widget_refresh_at: string | null;
}

const DEFAULT_CONFIG: StoredPrivatePushConfig = {
  enabled: false,
  teamId: null,
  keyId: null,
  bundleId: "ai.renaissancemind.bottega",
  apsEnvironment: "production",
  alertsEnabled: true,
  keyFingerprint: null,
  updatedAt: null,
  lastDeliveryAt: null,
  lastError: null,
};

const WidgetSnapshotTokenClaims = Schema.Struct({
  d: Schema.String,
  s: Schema.NullOr(Schema.String),
  v: Schema.Number,
  exp: Schema.Number,
});
const decodeClaims = Schema.decodeUnknownOption(Schema.fromJsonString(WidgetSnapshotTokenClaims));

function parseApsEnvironment(value: string): ApnsEnvironment {
  return value === "sandbox" ? "sandbox" : "production";
}

function parseWidgetKinds(raw: string): readonly string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

const decodeCategories = Schema.decodeUnknownOption(Schema.fromJsonString(CategoriesSchema));

function mapDeviceRow(row: DeviceRow): StoredPrivatePushDevice {
  const categories = decodeCategories(row.alert_categories_json);
  return {
    deviceId: row.device_id,
    sessionId: row.session_id as AuthSessionId | null,
    label: row.label,
    bundleId: row.bundle_id,
    apsEnvironment: parseApsEnvironment(row.aps_environment),
    iosMajorVersion: row.ios_major_version,
    appVersion: row.app_version,
    alertToken: row.alert_token,
    widgetPushToken: row.widget_push_token,
    widgetKinds: parseWidgetKinds(row.widget_kinds_json),
    liveActivityPushToStartToken: row.live_activity_push_to_start_token,
    liveActivityUpdateToken: row.live_activity_update_token,
    activeActivityId: row.active_activity_id,
    alertsEnabled: row.alerts_enabled !== 0,
    botMessagesEnabled: row.bot_messages_enabled !== 0,
    ...(Option.isSome(categories) ? { categories: categories.value } : {}),
    ...(row.alert_categories_revision !== null
      ? { categoriesRevision: row.alert_categories_revision }
      : {}),
    liveActivitiesEnabled: row.live_activities_enabled !== 0,
    widgetsEnabled: row.widgets_enabled !== 0,
    snapshotTokenVersion: row.snapshot_token_version,
    lastRegisteredAt: row.last_registered_at,
    lastPushAt: row.last_push_at,
    lastPushError: row.last_push_error,
    lastWidgetRefreshAt: row.last_widget_refresh_at,
  };
}

export function toPrivatePushApnsStatus(
  config: StoredPrivatePushConfig,
  hasPrivateKey: boolean,
): PrivatePushApnsStatus {
  const configured =
    Boolean(config.teamId?.trim()) &&
    Boolean(config.keyId?.trim()) &&
    Boolean(config.bundleId?.trim()) &&
    hasPrivateKey;
  return {
    enabled: config.enabled,
    configured,
    teamId: config.teamId,
    keyId: config.keyId,
    bundleId: config.bundleId,
    apsEnvironment: config.apsEnvironment,
    alertsEnabled: config.alertsEnabled,
    keyFingerprint: hasPrivateKey ? config.keyFingerprint : null,
    updatedAt: config.updatedAt,
    lastDeliveryAt: config.lastDeliveryAt,
    lastError: config.lastError,
  };
}

export function toPrivatePushDeviceSummary(
  device: StoredPrivatePushDevice,
): PrivatePushDeviceSummary {
  return {
    deviceId: device.deviceId,
    label: device.label,
    bundleId: device.bundleId,
    apsEnvironment: device.apsEnvironment,
    iosMajorVersion: device.iosMajorVersion,
    appVersion: device.appVersion,
    hasAlertToken: Boolean(device.alertToken),
    botMessagesEnabled: device.botMessagesEnabled,
    ...(device.categories ? { categories: device.categories } : {}),
    ...(device.categoriesRevision !== undefined
      ? { categoriesRevision: device.categoriesRevision }
      : {}),
    hasWidgetPushToken: Boolean(device.widgetPushToken),
    hasLiveActivityPushToStartToken: Boolean(device.liveActivityPushToStartToken),
    hasLiveActivityUpdateToken: Boolean(device.liveActivityUpdateToken),
    activeActivityId: device.activeActivityId,
    widgetKinds: device.widgetKinds,
    alertsEnabled: device.alertsEnabled,
    liveActivitiesEnabled: device.liveActivitiesEnabled,
    widgetsEnabled: device.widgetsEnabled,
    lastRegisteredAt: device.lastRegisteredAt,
    lastPushAt: device.lastPushAt,
    lastPushError: device.lastPushError,
    lastWidgetRefreshAt: device.lastWidgetRefreshAt,
  };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const signer = yield* PayloadSigner.make(WIDGET_SNAPSHOT_HMAC_SECRET_NAME);

  const mapError = (operation: string) => (cause: unknown) =>
    new PrivatePushStoreError({ operation, cause });

  const getConfig = Effect.fn("PrivatePushStore.getConfig")(function* () {
    const rows = yield* sql<ConfigRow>`
      SELECT enabled, team_id, key_id, bundle_id, aps_environment, alerts_enabled,
             key_fingerprint, updated_at, last_delivery_at, last_error
      FROM private_push_config
      WHERE id = 1
    `.pipe(Effect.mapError(mapError("getConfig")));
    const row = rows[0];
    if (!row) return DEFAULT_CONFIG;
    return {
      enabled: row.enabled !== 0,
      teamId: row.team_id,
      keyId: row.key_id,
      bundleId: row.bundle_id,
      apsEnvironment: parseApsEnvironment(row.aps_environment),
      alertsEnabled: row.alerts_enabled !== 0,
      keyFingerprint: row.key_fingerprint,
      updatedAt: row.updated_at,
      lastDeliveryAt: row.last_delivery_at,
      lastError: row.last_error,
    } satisfies StoredPrivatePushConfig;
  });

  const upsertConfig = Effect.fn("PrivatePushStore.upsertConfig")(function* (
    config: StoredPrivatePushConfig,
  ) {
    const updatedAt = config.updatedAt ?? DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT INTO private_push_config (
        id, enabled, team_id, key_id, bundle_id, aps_environment, alerts_enabled,
        key_fingerprint, updated_at, last_delivery_at, last_error
      ) VALUES (
        1,
        ${config.enabled ? 1 : 0},
        ${config.teamId},
        ${config.keyId},
        ${config.bundleId},
        ${config.apsEnvironment},
        ${config.alertsEnabled ? 1 : 0},
        ${config.keyFingerprint},
        ${updatedAt},
        ${config.lastDeliveryAt},
        ${config.lastError}
      )
      ON CONFLICT(id) DO UPDATE SET
        enabled = excluded.enabled,
        team_id = excluded.team_id,
        key_id = excluded.key_id,
        bundle_id = excluded.bundle_id,
        aps_environment = excluded.aps_environment,
        alerts_enabled = excluded.alerts_enabled,
        key_fingerprint = excluded.key_fingerprint,
        updated_at = excluded.updated_at,
        last_delivery_at = excluded.last_delivery_at,
        last_error = excluded.last_error
    `.pipe(Effect.mapError(mapError("upsertConfig")));
  });

  const recordConfigDelivery = Effect.fn("PrivatePushStore.recordConfigDelivery")(
    function* (input: { readonly deliveredAt?: string | null; readonly error: string | null }) {
      yield* sql`
      UPDATE private_push_config
      SET
        last_delivery_at = COALESCE(${input.deliveredAt ?? null}, last_delivery_at),
        last_error = ${input.error}
      WHERE id = 1
    `.pipe(Effect.mapError(mapError("recordConfigDelivery")));
    },
  );

  const getPrivateKeyPem = secrets
    .get(APNS_PRIVATE_KEY_SECRET_NAME)
    .pipe(
      Effect.map(Option.map((bytes) => new TextDecoder().decode(bytes))),
      Effect.mapError(mapError("getPrivateKeyPem")),
    );

  const savePrivateKeyPem = Effect.fn("PrivatePushStore.savePrivateKeyPem")(function* (
    pem: string,
  ) {
    yield* secrets
      .set(APNS_PRIVATE_KEY_SECRET_NAME, new TextEncoder().encode(pem))
      .pipe(Effect.mapError(mapError("savePrivateKeyPem")));
  });

  const removePrivateKeyPem = secrets
    .remove(APNS_PRIVATE_KEY_SECRET_NAME)
    .pipe(Effect.mapError(mapError("removePrivateKeyPem")));

  const listDevices = Effect.fn("PrivatePushStore.listDevices")(function* () {
    const rows = yield* sql<DeviceRow>`
      SELECT * FROM private_push_devices
      ORDER BY last_registered_at DESC, device_id ASC
    `.pipe(Effect.mapError(mapError("listDevices")));
    return rows.map(mapDeviceRow);
  });

  const getDevice = Effect.fn("PrivatePushStore.getDevice")(function* (deviceId: string) {
    const rows = yield* sql<DeviceRow>`
      SELECT * FROM private_push_devices WHERE device_id = ${deviceId}
    `.pipe(Effect.mapError(mapError("getDevice")));
    return rows[0] ? mapDeviceRow(rows[0]) : null;
  });

  const upsertDevice = Effect.fn("PrivatePushStore.upsertDevice")(
    function* (device: StoredPrivatePushDevice) {
      const widgetKindsJson = yield* encodeJsonString(device.widgetKinds);
      const categoriesJson = device.categories ? yield* encodeJsonString(device.categories) : null;
      yield* sql`
      INSERT INTO private_push_devices (
        device_id, session_id, label, bundle_id, aps_environment, ios_major_version, app_version,
        alert_token, widget_push_token, widget_kinds_json,
        live_activity_push_to_start_token, live_activity_update_token, active_activity_id,
        alerts_enabled, bot_messages_enabled, alert_categories_json, alert_categories_revision, live_activities_enabled, widgets_enabled, snapshot_token_version,
        last_registered_at, last_push_at, last_push_error, last_widget_refresh_at
      ) VALUES (
        ${device.deviceId},
        ${device.sessionId},
        ${device.label},
        ${device.bundleId},
        ${device.apsEnvironment},
        ${device.iosMajorVersion},
        ${device.appVersion},
        ${device.alertToken},
        ${device.widgetPushToken},
        ${widgetKindsJson},
        ${device.liveActivityPushToStartToken},
        ${device.liveActivityUpdateToken},
        ${device.activeActivityId},
        ${device.alertsEnabled ? 1 : 0},
        ${device.botMessagesEnabled ? 1 : 0},
        ${categoriesJson},
        ${device.categoriesRevision ?? null},
        ${device.liveActivitiesEnabled ? 1 : 0},
        ${device.widgetsEnabled ? 1 : 0},
        ${device.snapshotTokenVersion},
        ${device.lastRegisteredAt},
        ${device.lastPushAt},
        ${device.lastPushError},
        ${device.lastWidgetRefreshAt}
      )
      ON CONFLICT(device_id) DO UPDATE SET
        session_id = excluded.session_id,
        label = excluded.label,
        bundle_id = excluded.bundle_id,
        aps_environment = excluded.aps_environment,
        ios_major_version = excluded.ios_major_version,
        app_version = excluded.app_version,
        alert_token = excluded.alert_token,
        widget_push_token = excluded.widget_push_token,
        widget_kinds_json = excluded.widget_kinds_json,
        live_activity_push_to_start_token = excluded.live_activity_push_to_start_token,
        live_activity_update_token = excluded.live_activity_update_token,
        active_activity_id = excluded.active_activity_id,
        alerts_enabled = excluded.alerts_enabled,
        bot_messages_enabled = excluded.bot_messages_enabled,
        alert_categories_json = excluded.alert_categories_json,
        alert_categories_revision = excluded.alert_categories_revision,
        live_activities_enabled = excluded.live_activities_enabled,
        widgets_enabled = excluded.widgets_enabled,
        snapshot_token_version = excluded.snapshot_token_version,
        last_registered_at = excluded.last_registered_at,
        last_push_error = excluded.last_push_error,
        last_widget_refresh_at = excluded.last_widget_refresh_at
    `;
    },
    Effect.mapError(mapError("upsertDevice")),
  );

  const clearDeviceToken = Effect.fn("PrivatePushStore.clearDeviceToken")(
    function* (deviceId: string, column: DeviceTokenColumn, errorMessage: string | null) {
      switch (column) {
        case "alert_token":
          yield* sql`
          UPDATE private_push_devices
          SET alert_token = NULL, last_push_error = ${errorMessage}
          WHERE device_id = ${deviceId}
        `;
          return;
        case "widget_push_token":
          yield* sql`
          UPDATE private_push_devices
          SET widget_push_token = NULL, last_push_error = ${errorMessage}
          WHERE device_id = ${deviceId}
        `;
          return;
        case "live_activity_push_to_start_token":
          yield* sql`
          UPDATE private_push_devices
          SET live_activity_push_to_start_token = NULL, last_push_error = ${errorMessage}
          WHERE device_id = ${deviceId}
        `;
          return;
        case "live_activity_update_token":
          yield* sql`
          UPDATE private_push_devices
          SET live_activity_update_token = NULL, active_activity_id = NULL, last_push_error = ${errorMessage}
          WHERE device_id = ${deviceId}
        `;
          return;
      }
    },
    Effect.mapError(mapError("clearDeviceToken")),
  );

  const recordDeviceDelivery = Effect.fn("PrivatePushStore.recordDeviceDelivery")(
    function* (input: {
      readonly deviceId: string;
      readonly pushedAt?: string | null;
      readonly error: string | null;
    }) {
      yield* sql`
      UPDATE private_push_devices
      SET
        last_push_at = COALESCE(${input.pushedAt ?? null}, last_push_at),
        last_push_error = ${input.error}
      WHERE device_id = ${input.deviceId}
    `.pipe(Effect.mapError(mapError("recordDeviceDelivery")));
    },
  );

  const recordDeviceWidgetRefresh = Effect.fn("PrivatePushStore.recordDeviceWidgetRefresh")(
    function* (deviceId: string, refreshedAt: string) {
      yield* sql`
        UPDATE private_push_devices
        SET last_widget_refresh_at = ${refreshedAt}
        WHERE device_id = ${deviceId}
      `.pipe(Effect.mapError(mapError("recordDeviceWidgetRefresh")));
    },
  );

  const deleteDevice = Effect.fn("PrivatePushStore.deleteDevice")(function* (deviceId: string) {
    const existing = yield* getDevice(deviceId);
    if (!existing) return false;
    yield* sql`DELETE FROM private_push_devices WHERE device_id = ${deviceId}`.pipe(
      Effect.mapError(mapError("deleteDevice")),
    );
    return true;
  });

  const issueWidgetSnapshotToken = Effect.fn("PrivatePushStore.issueWidgetSnapshotToken")(
    function* (input: {
      readonly deviceId: string;
      readonly sessionId: AuthSessionId | null;
      readonly version: number;
      readonly nowMs: number;
    }) {
      const expiresAtMs = input.nowMs + WIDGET_SNAPSHOT_TOKEN_TTL_MS;
      const claimsJson = yield* encodeJsonString({
        d: input.deviceId,
        s: input.sessionId,
        v: input.version,
        exp: expiresAtMs,
      });
      const payload = base64UrlEncode(claimsJson);
      const signingInput = `t3w1.${payload}`;
      const signature = yield* signer.sign(signingInput);
      return {
        token: `${signingInput}.${signature}`,
        expiresAt: DateTime.formatIso(DateTime.makeUnsafe(expiresAtMs)),
      };
    },
    Effect.mapError(mapError("issueWidgetSnapshotToken")),
  );

  const verifyWidgetSnapshotToken = Effect.fn("PrivatePushStore.verifyWidgetSnapshotToken")(
    function* (token: string, nowMs: number) {
      const parts = token.split(".");
      if (parts.length !== 3 || parts[0] !== "t3w1") return null;
      const [, payload, signature] = parts;
      if (!payload || !signature) return null;
      const valid = yield* signer
        .verify(`t3w1.${payload}`, signature)
        .pipe(Effect.mapError(mapError("verifyWidgetSnapshotToken")));
      if (!valid) return null;
      const decodedJson = base64UrlDecodeUtf8(payload);
      if (decodedJson === null) return null;
      const claims = decodeClaims(decodedJson);
      if (Option.isNone(claims)) return null;
      if (!Number.isFinite(claims.value.exp) || claims.value.exp <= nowMs) return null;
      return {
        deviceId: claims.value.d,
        sessionId: claims.value.s as AuthSessionId | null,
        version: claims.value.v,
        expiresAtMs: claims.value.exp,
      } satisfies VerifiedWidgetSnapshotToken;
    },
  );

  const setDeviceCategories = Effect.fn("PrivatePushStore.setDeviceCategories")(
    function* (input: PrivatePushSetDeviceCategoriesInput) {
      const categories = yield* encodeJsonString(input.categories);
      yield* sql`UPDATE private_push_devices SET alert_categories_json = ${categories}, bot_messages_enabled = ${Number(input.categories.botMessages)} WHERE device_id = ${input.deviceId}`;
    },
    Effect.mapError(mapError("setDeviceCategories")),
  );

  const mutedBotJson = Schema.fromJsonString(PrivatePushMutedBot);
  const listMutedBots = Effect.gen(function* () {
    const rows = yield* sql<{
      payload: string;
    }>`SELECT payload FROM private_push_muted_bots WHERE json_extract(payload, '$.target.kind') = 'openclaw' ORDER BY bot_key`;
    return yield* Effect.forEach(rows, (row) => Schema.decodeEffect(mutedBotJson)(row.payload));
  }).pipe(Effect.mapError(mapError("listMutedBots")));
  const setMutedBot = Effect.fn("PrivatePushStore.setMutedBot")(
    function* (input: PrivatePushSetMutedBotInput) {
      const key = privatePushBotKey(input.target);
      if (!input.muted) {
        yield* sql`DELETE FROM private_push_muted_bots WHERE bot_key = ${key}`;
        return;
      }
      const payload = yield* Schema.encodeEffect(mutedBotJson)({
        target: input.target,
        label: input.label,
      });
      yield* sql`INSERT INTO private_push_muted_bots (bot_key, payload) VALUES (${key}, ${payload}) ON CONFLICT(bot_key) DO UPDATE SET payload = excluded.payload`;
    },
    Effect.mapError(mapError("setMutedBot")),
  );

  return PrivatePushStore.of({
    listMutedBots,
    setMutedBot,
    setDeviceCategories,
    alertOutbox: yield* PrivateAlertOutbox.make,
    getConfig: getConfig(),
    upsertConfig,
    recordConfigDelivery,
    getPrivateKeyPem,
    savePrivateKeyPem,
    removePrivateKeyPem,
    listDevices: listDevices(),
    getDevice,
    upsertDevice,
    clearDeviceToken,
    recordDeviceDelivery,
    recordDeviceWidgetRefresh,
    deleteDevice,
    issueWidgetSnapshotToken,
    verifyWidgetSnapshotToken,
  });
});

export const layer = Layer.effect(PrivatePushStore, make);

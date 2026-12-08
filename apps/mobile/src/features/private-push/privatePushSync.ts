import type {
  ApnsEnvironment,
  EnvironmentId,
  PrivatePushDeviceRegisterInput,
  PrivatePushCategories,
  PrivatePushDeviceRegisterResult,
} from "@renaissancemind/contracts";

export interface DirectEnvironmentCandidate {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly baseUrls: readonly string[];
}

export interface PrivatePushTokenBundle {
  readonly alertToken: string | null;
  readonly widgetPushToken: string | null;
  readonly widgetKinds: readonly string[];
  readonly liveActivityUpdateToken: string | null;
  readonly activeActivityId: string | null;
}

export interface PrivatePushPreferencesInput {
  readonly botMessagesEnabled: boolean;
  readonly categories?: PrivatePushCategories;
  readonly categoriesRevision?: number;
  readonly privateAlertsEnabled?: boolean;
  readonly liveActivitiesEnabled: boolean;
  readonly widgetsEnabled: boolean;
}

function alertsEnabled(preferences: PrivatePushPreferencesInput) {
  if (preferences.privateAlertsEnabled !== undefined) return preferences.privateAlertsEnabled;
  return preferences.categories
    ? Object.values(preferences.categories).some(Boolean)
    : preferences.botMessagesEnabled;
}

export const DEFAULT_PRIVATE_PUSH_CATEGORIES: PrivatePushCategories = {
  botMessages: true,
  threadAttention: true,
  threadCompletion: true,
  collaborationRooms: true,
  usageLimits: true,
  agentNotifications: true,
};
export const DISABLED_PRIVATE_PUSH_CATEGORIES: PrivatePushCategories = {
  botMessages: false,
  threadAttention: false,
  threadCompletion: false,
  collaborationRooms: false,
  usageLimits: false,
  agentNotifications: false,
};

export interface PrivatePushStatusCopy {
  readonly working: string;
  readonly attention: string;
  readonly disconnected: string;
  readonly stale: string;
  readonly noUsage: string;
}

export interface PrivatePushSyncSnapshot {
  readonly deviceId?: string;
  readonly configuredServerCount: number;
  readonly connectedDirectCount: number;
  readonly hasWidgetPushToken: boolean;
  readonly hasLiveActivityUpdateToken: boolean;
  readonly hasAlertToken: boolean;
  readonly lastSyncedAt: number | null;
  readonly lastError: string | null;
}

const SNAPSHOT_TOKEN_RENEW_BUFFER_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeHttpBaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) return null;
  return trimmed;
}

export function extractDirectEnvironmentCandidates(
  connections: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly environmentLabel: string;
    readonly httpBaseUrl: string;
    readonly relayManaged?: boolean;
    readonly extraBaseUrls?: ReadonlyArray<string>;
  }>,
): DirectEnvironmentCandidate[] {
  const result: DirectEnvironmentCandidate[] = [];
  for (const conn of connections) {
    if (conn.relayManaged === true) continue;
    const urls = new Set<string>();
    const primary = normalizeHttpBaseUrl(conn.httpBaseUrl);
    if (primary) urls.add(primary);
    for (const extra of conn.extraBaseUrls ?? []) {
      const normalized = normalizeHttpBaseUrl(extra);
      if (normalized) urls.add(normalized);
    }
    if (urls.size === 0) continue;
    result.push({
      environmentId: conn.environmentId,
      label: conn.environmentLabel,
      baseUrls: [...urls],
    });
  }
  return result;
}

export function createPrivatePushSyncController(deps: {
  readonly register: (
    environmentId: EnvironmentId,
    input: PrivatePushDeviceRegisterInput,
  ) => Promise<PrivatePushDeviceRegisterResult>;
  readonly syncNativeCredentials: (configJson: string, tokensByEnvJson: string) => boolean;
  readonly clearNativeCredentials: () => boolean;
}) {
  const lastFingerprintByEnv = new Map<EnvironmentId, string>();
  const widgetTokenByEnv = new Map<
    EnvironmentId,
    { readonly token: string; readonly expiresAtMs: number }
  >();
  const apnsConfiguredByEnv = new Map<EnvironmentId, boolean>();
  let lastNativeSyncKey = "";

  const needsSnapshotCredential = (environmentId: EnvironmentId, nowMs: number): boolean => {
    const existing = widgetTokenByEnv.get(environmentId);
    if (!existing) return true;
    return existing.expiresAtMs - nowMs <= SNAPSHOT_TOKEN_RENEW_BUFFER_MS;
  };

  const controller = {
    async sync(input: {
      readonly deviceId: string;
      readonly deviceLabel: string;
      readonly bundleId: string;
      readonly urlScheme: string;
      readonly apsEnvironment: ApnsEnvironment;
      readonly iosMajorVersion: number;
      readonly appVersion: string;
      readonly connectedDirectEnvironments: readonly DirectEnvironmentCandidate[];
      readonly allDirectEnvironments: readonly DirectEnvironmentCandidate[];
      readonly tokens: PrivatePushTokenBundle;
      readonly preferences: PrivatePushPreferencesInput;
      readonly statusCopy: PrivatePushStatusCopy;
      readonly nowMs: number;
    }): Promise<PrivatePushSyncSnapshot> {
      const connectedIds = new Set(
        input.connectedDirectEnvironments.map((env) => env.environmentId),
      );
      for (const id of lastFingerprintByEnv.keys()) {
        if (!connectedIds.has(id)) lastFingerprintByEnv.delete(id);
      }
      const validIds = new Set(input.allDirectEnvironments.map((env) => env.environmentId));
      for (const existingId of widgetTokenByEnv.keys()) {
        if (!validIds.has(existingId)) {
          widgetTokenByEnv.delete(existingId);
          lastFingerprintByEnv.delete(existingId);
          apnsConfiguredByEnv.delete(existingId);
        }
      }

      let lastError: string | null = null;
      let syncedAny = false;

      for (const env of input.connectedDirectEnvironments) {
        const requestToken = needsSnapshotCredential(env.environmentId, input.nowMs);
        const basePayload: PrivatePushDeviceRegisterInput = {
          deviceId: input.deviceId,
          label: input.deviceLabel,
          bundleId: input.bundleId,
          apsEnvironment: input.apsEnvironment,
          iosMajorVersion: input.iosMajorVersion,
          appVersion: input.appVersion,
          alertToken: alertsEnabled(input.preferences) ? input.tokens.alertToken : null,
          widgetPushToken: input.tokens.widgetPushToken,
          widgetKinds: [...input.tokens.widgetKinds],
          liveActivityPushToStartToken: null,
          liveActivityUpdateToken: input.tokens.liveActivityUpdateToken,
          activeActivityId: input.tokens.activeActivityId,
          // Older servers use alertsEnabled for session alerts.
          alertsEnabled: false,
          botMessagesEnabled: input.preferences.botMessagesEnabled,
          ...(input.preferences.categories ? { categories: input.preferences.categories } : {}),
          ...(input.preferences.categoriesRevision !== undefined
            ? { categoriesRevision: input.preferences.categoriesRevision }
            : {}),
          liveActivitiesEnabled: input.preferences.liveActivitiesEnabled,
          widgetsEnabled: input.preferences.widgetsEnabled,
        };
        const fingerprint = JSON.stringify(basePayload);
        if (!requestToken && lastFingerprintByEnv.get(env.environmentId) === fingerprint) {
          continue;
        }
        const payload: PrivatePushDeviceRegisterInput = requestToken
          ? { ...basePayload, issueWidgetSnapshotCredential: true }
          : basePayload;
        try {
          const result = await deps.register(env.environmentId, payload);
          lastFingerprintByEnv.set(env.environmentId, fingerprint);
          apnsConfiguredByEnv.set(env.environmentId, result.apnsConfigured);
          if (result.widgetSnapshotToken) {
            const parsedExpiry = result.widgetSnapshotTokenExpiresAt
              ? Date.parse(result.widgetSnapshotTokenExpiresAt)
              : NaN;
            widgetTokenByEnv.set(env.environmentId, {
              token: result.widgetSnapshotToken,
              expiresAtMs: Number.isFinite(parsedExpiry)
                ? parsedExpiry
                : input.nowMs + 30 * 24 * 60 * 60 * 1000,
            });
          }
          syncedAny = true;
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
        }
      }

      const environmentsWithTokens = input.allDirectEnvironments.filter((env) =>
        widgetTokenByEnv.has(env.environmentId),
      );
      if (environmentsWithTokens.length === 0) {
        if (lastNativeSyncKey !== "EMPTY") {
          deps.clearNativeCredentials();
          lastNativeSyncKey = "EMPTY";
        }
      } else {
        const configJson = JSON.stringify({
          urlScheme: input.urlScheme,
          apsEnvironment: input.apsEnvironment,
          bundleId: input.bundleId,
          environments: environmentsWithTokens.map((env) => ({
            environmentId: env.environmentId,
            label: env.label,
            baseUrls: env.baseUrls,
          })),
          statusCopy: input.statusCopy,
        });
        const tokensObj: Record<string, string> = {};
        for (const env of environmentsWithTokens) {
          const entry = widgetTokenByEnv.get(env.environmentId);
          if (entry) tokensObj[env.environmentId] = entry.token;
        }
        const tokensJson = JSON.stringify(tokensObj);
        const nativeKey = `${configJson}|${tokensJson}`;
        if (nativeKey !== lastNativeSyncKey) {
          deps.syncNativeCredentials(configJson, tokensJson);
          lastNativeSyncKey = nativeKey;
        }
      }

      const configuredServerCount = input.connectedDirectEnvironments.filter(
        (env) => apnsConfiguredByEnv.get(env.environmentId) === true,
      ).length;

      return {
        deviceId: input.deviceId,
        configuredServerCount,
        connectedDirectCount: input.connectedDirectEnvironments.length,
        hasWidgetPushToken: Boolean(input.tokens.widgetPushToken),
        hasLiveActivityUpdateToken: Boolean(input.tokens.liveActivityUpdateToken),
        hasAlertToken: Boolean(alertsEnabled(input.preferences) && input.tokens.alertToken),
        lastSyncedAt: syncedAny ? input.nowMs : null,
        lastError,
      };
    },
  };

  let previous = Promise.resolve();
  return {
    sync(input: Parameters<typeof controller.sync>[0]) {
      const next = previous.then(() => controller.sync(input));
      previous = next.then(
        () => {},
        () => {},
      );
      return next;
    },
  };
}

let currentStatus: PrivatePushSyncSnapshot = {
  configuredServerCount: 0,
  connectedDirectCount: 0,
  hasWidgetPushToken: false,
  hasLiveActivityUpdateToken: false,
  hasAlertToken: false,
  lastSyncedAt: null,
  lastError: null,
};
const listeners = new Set<() => void>();

export function getPrivatePushSyncStatus(): PrivatePushSyncSnapshot {
  return currentStatus;
}

export function publishPrivatePushSyncStatus(next: PrivatePushSyncSnapshot): void {
  const merged: PrivatePushSyncSnapshot = {
    ...next,
    lastSyncedAt: next.lastSyncedAt ?? currentStatus.lastSyncedAt,
  };
  if (JSON.stringify(merged) === JSON.stringify(currentStatus)) return;
  currentStatus = merged;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribePrivatePushSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

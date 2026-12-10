import { privatePushStatusQuery } from "./state";
import { WS_METHODS, type ApnsEnvironment, type EnvironmentId } from "@renaissancemind/contracts";
import { createEnvironmentRpcCommand } from "@renaissancemind/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AsyncResult } from "effect/reactivity";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { msg, useMessages } from "gt-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";

import { connectionAtomRuntime } from "../../connection/runtime";
import { environmentCatalog } from "../../connection/catalog";
import { useAppActive } from "../../lib/appState";
import { runtime } from "../../lib/runtime";
import * as MobileStorage from "../../persistence/mobile-storage";
import { appAtomRegistry } from "../../state/atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { useSavedRemoteConnections } from "../../state/use-remote-environment-registry";
import { requestAgentNotificationPermission } from "../agent-awareness/notificationPermissions";
import { readIosApnsEnvironment } from "../agent-awareness/registrationPayload";
import { hasCloudPublicConfig } from "../cloud/publicConfig";
import {
  clearNativeWidgetCredentials,
  readWidgetPushTokenState,
  syncNativeWidgetCredentials,
} from "./nativeBridge";
import {
  createPrivatePushSyncController,
  DEFAULT_PRIVATE_PUSH_CATEGORIES,
  DISABLED_PRIVATE_PUSH_CATEGORIES,
  extractDirectEnvironmentCandidates,
  publishPrivatePushSyncStatus,
} from "./privatePushSync";

const registerPrivatePushDevice = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "mobile:private-push:register-device",
  tag: WS_METHODS.privatePushRegisterDevice,
});

const loadWorkspaceActivity = () => import("../../widgets/WorkspaceActivity");

function parseIosMajorVersion(): number {
  if (typeof Platform.Version === "number") return Math.floor(Platform.Version);
  const parsed = Number.parseInt(String(Platform.Version).split(".")[0] ?? "18", 10);
  return Number.isFinite(parsed) ? parsed : 18;
}

export function PrivatePushCoordinator() {
  if (
    Platform.OS !== "ios" ||
    hasCloudPublicConfig() ||
    Constants.expoConfig?.extra?.iosWorkspaceWidgetsEnabled !== true
  ) {
    return null;
  }
  return <EnabledPrivatePushCoordinator />;
}

function EnabledPrivatePushCoordinator() {
  const m = useMessages();
  const appActive = useAppActive();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const connectedIds = useAtomValue(connectedEnvironmentIdsAtom);
  const savedConnections = useSavedRemoteConnections();
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);

  const [registration, setRegistration] = useState<{
    deviceId: string;
    apsEnvironment: ApnsEnvironment;
  } | null>(null);
  const requestedPermission = useRef(false);
  const [liveActivityUpdateToken, setLiveActivityUpdateToken] = useState<string | null>(null);
  const [activeActivityId, setActiveActivityId] = useState<string | null>(null);
  const [alertToken, setAlertToken] = useState<string | null>(null);
  const [widgetPushToken, setWidgetPushToken] = useState<string | null>(null);
  const [widgetKinds, setWidgetKinds] = useState<readonly string[]>([]);

  const controllerRef = useRef<ReturnType<typeof createPrivatePushSyncController> | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createPrivatePushSyncController({
      register: async (environmentId, input) => {
        const result = await runtime.runPromise(
          registerPrivatePushDevice.run(appAtomRegistry, { environmentId, input }),
        );
        appAtomRegistry.refresh(privatePushStatusQuery({ environmentId, input: {} }));
        return result;
      },
      syncNativeCredentials: syncNativeWidgetCredentials,
      clearNativeCredentials: clearNativeWidgetCredentials,
    });
  }

  const loadedPrefs = AsyncResult.isSuccess(preferencesResult) ? preferencesResult.value : null;
  const liveActivitiesEnabled = loadedPrefs?.liveActivitiesEnabled !== false;
  const categories =
    loadedPrefs?.privatePushAlertsEnabled === true
      ? (loadedPrefs.privatePushCategories ?? DEFAULT_PRIVATE_PUSH_CATEGORIES)
      : DISABLED_PRIVATE_PUSH_CATEGORIES;
  const botMessagesEnabled = categories.botMessages;
  const privateAlertsEnabled = loadedPrefs?.privatePushAlertsEnabled === true;

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- reads the stable installation ID and signed APNs environment from the device
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      runtime.runPromise(
        Effect.flatMap(
          MobileStorage.MobileStorage,
          (storage) => storage.loadOrCreateAgentAwarenessDeviceId,
        ),
      ),
      readIosApnsEnvironment(),
    ])
      .then(([deviceId, apsEnvironment]) => {
        if (!cancelled) setRegistration({ deviceId, apsEnvironment });
      })
      .catch((error: unknown) => console.warn("Could not read iOS push registration.", error));
    return () => {
      cancelled = true;
    };
  }, []);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- observes active WorkspaceActivity push tokens and refreshes the iOS 26 WidgetPushHandler token on foreground
  useEffect(() => {
    if (!appActive) return;
    let cancelled = false;
    const subscriptions: Array<{ remove: () => void }> = [];

    void Promise.resolve()
      .then(() => readWidgetPushTokenState())
      .then((widgetState) => {
        if (cancelled) return;
        setWidgetPushToken(widgetState.token);
        setWidgetKinds(widgetState.widgetKinds);
      })
      .catch(() => {});

    void loadWorkspaceActivity()
      .then(async ({ default: workspaceActivity }) => {
        const instances = workspaceActivity.getInstances();
        const primary = instances[0];
        if (!primary) {
          if (!cancelled) {
            setLiveActivityUpdateToken(null);
            setActiveActivityId(null);
          }
          return;
        }
        const id = primary.getId();
        const token = await primary.getPushToken().catch(() => null);
        if (!cancelled) {
          setActiveActivityId(id);
          setLiveActivityUpdateToken(token);
        }
        const tokenSub = primary.addPushTokenListener((event) => {
          if (!cancelled && event.pushToken) {
            setActiveActivityId(event.activityId);
            setLiveActivityUpdateToken(event.pushToken);
          }
        });
        subscriptions.push(tokenSub);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      for (const sub of subscriptions) sub.remove();
    };
  }, [appActive]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- iOS can revoke notification permission or rotate its APNs token while the app is in the background.
  useEffect(() => {
    if (!appActive || !privateAlertsEnabled) return;
    let cancelled = false;
    let rotated = false;
    let subscription: ReturnType<typeof Notifications.addPushTokenListener> | undefined;
    void Notifications.getPermissionsAsync()
      .then(async (permission) => {
        if (cancelled) return;
        if (!permission.granted) {
          setAlertToken(null);
          return;
        }
        subscription = Notifications.addPushTokenListener((token) => {
          if (!cancelled && typeof token.data === "string" && token.data) {
            rotated = true;
            setAlertToken(token.data);
          }
        });
        const token = await Notifications.getDevicePushTokenAsync();
        if (!cancelled && !rotated && typeof token.data === "string" && token.data) {
          setAlertToken(token.data);
        }
      })
      .catch((error: unknown) => console.warn("Could not register for Bot notifications.", error));
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [privateAlertsEnabled, appActive]);

  const effectiveAlertToken = privateAlertsEnabled ? alertToken : null;

  const directEnvironments = useMemo(() => {
    const extraRoutesByEnv = new Map<EnvironmentId, string[]>();
    for (const [environmentId, entry] of catalog.entries) {
      const urls: string[] = [];
      if (
        Option.isSome(entry.profile) &&
        entry.profile.value._tag === "BearerConnectionProfile" &&
        entry.profile.value.authorization !== "t3-connect"
      ) {
        urls.push(entry.profile.value.httpBaseUrl);
      }
      for (const route of entry.alternateRoutes ?? []) {
        if (
          Option.isSome(route.profile) &&
          route.profile.value._tag === "BearerConnectionProfile" &&
          route.profile.value.authorization !== "t3-connect"
        ) {
          urls.push(route.profile.value.httpBaseUrl);
        }
      }
      extraRoutesByEnv.set(environmentId, urls);
    }
    return extractDirectEnvironmentCandidates(
      Object.values(savedConnections.savedConnectionsById).map((conn) => ({
        ...conn,
        extraBaseUrls: extraRoutesByEnv.get(conn.environmentId) ?? [],
      })),
    );
  }, [savedConnections.savedConnectionsById, catalog.entries]);

  const connectedSet = useMemo(() => new Set(connectedIds), [connectedIds]);
  const connectedDirectEnvironments = useMemo(
    () => directEnvironments.filter((env) => connectedSet.has(env.environmentId)),
    [directEnvironments, connectedSet],
  );

  const needsPermissionChoice =
    appActive &&
    loadedPrefs !== null &&
    loadedPrefs.privatePushAlertsEnabled === undefined &&
    connectedDirectEnvironments.length > 0;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- request system permission once after the first direct server connects.
  useEffect(() => {
    if (!needsPermissionChoice || requestedPermission.current) return;
    requestedPermission.current = true;
    void runtime
      .runPromise(
        requestAgentNotificationPermission.pipe(
          Effect.flatMap((result) =>
            saveMobilePreferences.run(appAtomRegistry, {
              transform: (current) =>
                current.privatePushAlertsEnabled === undefined
                  ? {
                      privatePushAlertsEnabled: result.type === "granted",
                      privatePushCategoriesRevision:
                        (current.privatePushCategoriesRevision ?? 0) + 1,
                    }
                  : {},
            }),
          ),
        ),
      )
      .catch((error: unknown) => {
        requestedPermission.current = false;
        console.warn("Could not request Bot notification permission.", error);
      });
  }, [needsPermissionChoice]);

  const statusCopy = useMemo(
    () => ({
      working: m(msg("Working", { $context: "thread status" })),
      attention: m(msg("Needs attention")),
      disconnected: m(msg("Disconnected")),
      stale: m(msg("Out of date")),
      noUsage: m(msg("No subscription limits available.")),
    }),
    [m],
  );

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- synchronizes iOS push tokens and minimal widget snapshot credentials with connected Mac servers
  useEffect(() => {
    if (!registration || !loadedPrefs) return;
    const { deviceId, apsEnvironment } = registration;
    const bundleId = Constants.expoConfig?.ios?.bundleIdentifier ?? "ai.renaissancemind.bottega";
    const urlScheme =
      typeof Constants.expoConfig?.scheme === "string" ? Constants.expoConfig.scheme : "bottega";
    const appVersion = Constants.expoConfig?.version ?? "2.3.0";
    const deviceLabel = Constants.deviceName?.trim() || "iPhone";

    void controllerRef.current
      ?.sync({
        deviceId,
        deviceLabel,
        bundleId,
        urlScheme,
        apsEnvironment,
        iosMajorVersion: parseIosMajorVersion(),
        appVersion,
        connectedDirectEnvironments,
        allDirectEnvironments: directEnvironments,
        tokens: {
          alertToken: effectiveAlertToken,
          widgetPushToken,
          widgetKinds,
          liveActivityUpdateToken,
          activeActivityId,
        },
        preferences: {
          botMessagesEnabled,
          categories,
          categoriesRevision: loadedPrefs.privatePushCategoriesRevision ?? 0,
          privateAlertsEnabled,
          liveActivitiesEnabled,
          widgetsEnabled: true,
        },
        statusCopy,
        nowMs: Date.now(),
      })
      .then((snapshot) => {
        if (snapshot) publishPrivatePushSyncStatus(snapshot);
      })
      .catch(() => {});
  }, [
    registration,
    loadedPrefs,
    connectedDirectEnvironments,
    directEnvironments,
    effectiveAlertToken,
    widgetPushToken,
    widgetKinds,
    liveActivityUpdateToken,
    activeActivityId,
    botMessagesEnabled,
    categories,
    privateAlertsEnabled,
    liveActivitiesEnabled,
    statusCopy,
  ]);

  return null;
}

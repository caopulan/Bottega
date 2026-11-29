import { WS_METHODS, type EnvironmentId } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { addPushToStartTokenListener } from "expo-widgets";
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
import { mobilePreferencesAtom } from "../../state/preferences";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { useSavedRemoteConnections } from "../../state/use-remote-environment-registry";
import { resolveApsEnvironment } from "../agent-awareness/registrationPayload";
import { hasCloudPublicConfig } from "../cloud/publicConfig";
import {
  clearNativeWidgetCredentials,
  readWidgetPushTokenState,
  syncNativeWidgetCredentials,
} from "./nativeBridge";
import {
  createPrivatePushSyncController,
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

  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [pushToStartToken, setPushToStartToken] = useState<string | null>(null);
  const [liveActivityUpdateToken, setLiveActivityUpdateToken] = useState<string | null>(null);
  const [activeActivityId, setActiveActivityId] = useState<string | null>(null);
  const [alertToken, setAlertToken] = useState<string | null>(null);
  const [widgetPushToken, setWidgetPushToken] = useState<string | null>(null);
  const [widgetKinds, setWidgetKinds] = useState<readonly string[]>([]);

  const controllerRef = useRef<ReturnType<typeof createPrivatePushSyncController> | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createPrivatePushSyncController({
      register: (environmentId, input) =>
        runtime.runPromise(
          registerPrivatePushDevice.run(appAtomRegistry, { environmentId, input }),
        ),
      syncNativeCredentials: syncNativeWidgetCredentials,
      clearNativeCredentials: clearNativeWidgetCredentials,
    });
  }

  const loadedPrefs = AsyncResult.isSuccess(preferencesResult) ? preferencesResult.value : null;
  const liveActivitiesEnabled = loadedPrefs?.liveActivitiesEnabled !== false;
  const alertsEnabled = loadedPrefs?.privatePushAlertsEnabled === true;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the persistent per-install device identifier once from secure storage
  useEffect(() => {
    let cancelled = false;
    void runtime
      .runPromise(
        Effect.flatMap(
          MobileStorage.MobileStorage,
          (storage) => storage.loadOrCreateAgentAwarenessDeviceId,
        ),
      )
      .then((id) => {
        if (!cancelled) setDeviceId(id);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to ActivityKit push-to-start token rotations from native ExpoWidgets
  useEffect(() => {
    try {
      const sub = addPushToStartTokenListener((event) => {
        if (event.activityPushToStartToken) {
          setPushToStartToken(event.activityPushToStartToken);
        }
      });
      return () => sub.remove();
    } catch {
      return undefined;
    }
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes active WorkspaceActivity push tokens and refreshes the iOS 26 WidgetPushHandler token on foreground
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads and observes the standard APNs alert token when user opts in to critical attention alerts
  useEffect(() => {
    if (!alertsEnabled) return;
    let cancelled = false;
    void Notifications.getPermissionsAsync()
      .then(async (perm) => {
        if (!perm.granted || cancelled) return;
        const deviceToken = await Notifications.getDevicePushTokenAsync();
        if (!cancelled && typeof deviceToken.data === "string" && deviceToken.data.length > 0) {
          setAlertToken(deviceToken.data);
        }
      })
      .catch(() => {});

    const sub = Notifications.addPushTokenListener((token) => {
      if (!cancelled && typeof token.data === "string" && token.data.length > 0) {
        setAlertToken(token.data);
      }
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [alertsEnabled]);

  const effectiveAlertToken = alertsEnabled ? alertToken : null;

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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronizes iOS push tokens and minimal widget snapshot credentials with connected Mac servers
  useEffect(() => {
    if (!deviceId || !loadedPrefs) return;
    const bundleId = Constants.expoConfig?.ios?.bundleIdentifier ?? "app.chunqiu.t3.mobile";
    const urlScheme =
      typeof Constants.expoConfig?.scheme === "string" ? Constants.expoConfig.scheme : "t3-chunqiu";
    const apsEnvironment = resolveApsEnvironment(Constants.expoConfig?.extra?.appVariant);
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
          liveActivityPushToStartToken: pushToStartToken,
          liveActivityUpdateToken,
          activeActivityId,
        },
        preferences: {
          alertsEnabled,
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
    deviceId,
    loadedPrefs,
    connectedDirectEnvironments,
    directEnvironments,
    effectiveAlertToken,
    widgetPushToken,
    widgetKinds,
    pushToStartToken,
    liveActivityUpdateToken,
    activeActivityId,
    alertsEnabled,
    liveActivitiesEnabled,
    statusCopy,
  ]);

  return null;
}

import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  createPrivatePushSyncController,
  extractDirectEnvironmentCandidates,
} from "./privatePushSync";

const envMac = EnvironmentId.make("env-mac");
const envMini = EnvironmentId.make("env-mini");

const baseCopy = {
  working: "Working",
  attention: "Needs attention",
  disconnected: "Disconnected",
  stale: "Out of date",
  noUsage: "No subscription limits available.",
};

describe("privatePushSync", () => {
  it("extracts direct LAN/Tailscale HTTP URLs and skips relay-managed connections", () => {
    const candidates = extractDirectEnvironmentCandidates([
      {
        environmentId: envMac,
        environmentLabel: "MacBook Pro",
        httpBaseUrl: "http://192.168.1.20:3773/",
        extraBaseUrls: ["https://macbook.tailnet.ts.net/", "http://192.168.1.20:3773"],
      },
      {
        environmentId: envMini,
        environmentLabel: "Cloud Relay",
        httpBaseUrl: "https://relay.example.com",
        relayManaged: true,
      },
    ]);

    expect(candidates).toEqual([
      {
        environmentId: envMac,
        label: "MacBook Pro",
        baseUrls: ["http://192.168.1.20:3773", "https://macbook.tailnet.ts.net"],
      },
    ]);
  });

  it("registers tokens once, deduplicates identical syncs, re-syncs on rotation, and clears removed environments", async () => {
    const register = vi.fn<
      (
        environmentId: EnvironmentId,
        input: Parameters<Parameters<typeof createPrivatePushSyncController>[0]["register"]>[1],
      ) => ReturnType<Parameters<typeof createPrivatePushSyncController>[0]["register"]>
    >(async () => ({
      device: {
        deviceId: "dev-1",
        label: "iPhone",
        bundleId: "app.chunqiu.t3.mobile",
        apsEnvironment: "production" as const,
        iosMajorVersion: 26,
        appVersion: "2.3.0",
        hasAlertToken: false,
        hasWidgetPushToken: true,
        hasLiveActivityPushToStartToken: true,
        hasLiveActivityUpdateToken: false,
        activeActivityId: null,
        widgetKinds: ["WorkspaceStatus"],
        alertsEnabled: false,
        liveActivitiesEnabled: true,
        widgetsEnabled: true,
        lastRegisteredAt: "2026-11-29T10:00:00.000Z",
        lastPushAt: null,
        lastPushError: null,
        lastWidgetRefreshAt: null,
      },
      apnsConfigured: true,
      widgetSnapshotToken: "t3w1.payload.sig",
      widgetSnapshotTokenExpiresAt: "2026-12-29T10:00:00.000Z",
    }));
    const syncNativeCredentials = vi.fn<(configJson: string, tokensByEnvJson: string) => boolean>(
      () => true,
    );
    const clearNativeCredentials = vi.fn<() => boolean>(() => true);

    const controller = createPrivatePushSyncController({
      register,
      syncNativeCredentials,
      clearNativeCredentials,
    });

    const envList = [
      {
        environmentId: envMac,
        label: "MacBook Pro",
        baseUrls: ["http://100.64.0.2:3773"],
      },
    ];

    const baseInput = {
      deviceId: "dev-1",
      deviceLabel: "iPhone",
      bundleId: "app.chunqiu.t3.mobile",
      urlScheme: "t3-chunqiu",
      apsEnvironment: "production" as const,
      iosMajorVersion: 26,
      appVersion: "2.3.0",
      connectedDirectEnvironments: envList,
      allDirectEnvironments: envList,
      tokens: {
        alertToken: "aa".repeat(32),
        widgetPushToken: "bb".repeat(32),
        widgetKinds: ["WorkspaceStatus"],
        liveActivityPushToStartToken: "cc".repeat(32),
        liveActivityUpdateToken: null,
        activeActivityId: null,
      },
      preferences: {
        alertsEnabled: false,
        liveActivitiesEnabled: true,
        widgetsEnabled: true,
      },
      statusCopy: baseCopy,
      nowMs: Date.parse("2026-11-29T10:00:00.000Z"),
    };

    const first = await controller.sync(baseInput);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0]?.[1]).toMatchObject({
      alertToken: null,
      widgetPushToken: "bb".repeat(32),
      issueWidgetSnapshotCredential: true,
    });
    expect(syncNativeCredentials).toHaveBeenCalledTimes(1);
    expect(JSON.parse(syncNativeCredentials.mock.calls[0]![1]!)).toEqual({
      [envMac]: "t3w1.payload.sig",
    });
    expect(first.configuredServerCount).toBe(1);
    expect(first.hasAlertToken).toBe(false);

    // Identical state does not call RPC or rewrite Keychain.
    await controller.sync(baseInput);
    expect(register).toHaveBeenCalledTimes(1);
    expect(syncNativeCredentials).toHaveBeenCalledTimes(1);

    // Rotating the ActivityKit update token triggers a fresh registration without re-minting the snapshot token.
    await controller.sync({
      ...baseInput,
      tokens: {
        ...baseInput.tokens,
        liveActivityUpdateToken: "dd".repeat(32),
        activeActivityId: "act-1",
      },
    });
    expect(register).toHaveBeenCalledTimes(2);
    expect(register.mock.calls[1]?.[1]).toMatchObject({
      liveActivityUpdateToken: "dd".repeat(32),
      activeActivityId: "act-1",
    });
    expect(register.mock.calls[1]?.[1]?.issueWidgetSnapshotCredential).toBeUndefined();

    // Removing all paired environments clears native Keychain credentials.
    await controller.sync({
      ...baseInput,
      connectedDirectEnvironments: [],
      allDirectEnvironments: [],
    });
    expect(clearNativeCredentials).toHaveBeenCalledTimes(1);
  });
});

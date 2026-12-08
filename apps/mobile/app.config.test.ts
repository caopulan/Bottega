import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({
    APP_VARIANT: process.env.APP_VARIANT,
    T3CODE_IOS_PERSONAL_TEAM: process.env.T3CODE_IOS_PERSONAL_TEAM,
    T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID: process.env.T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID,
  }),
}));
afterEach(() => vi.unstubAllEnvs());
async function loadConfig(variant: string | undefined, personalTeam = "1") {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  vi.stubEnv("T3CODE_IOS_PERSONAL_TEAM", personalTeam);
  vi.stubEnv("T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID", undefined);
  return (await import("./app.config.ts")).default;
}
it.each(["prod", ""])("rejects invalid APP_VARIANT=%j", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});
it.each([undefined, "development", "preview", "production"])(
  "maintains private app identity for APP_VARIANT=%j",
  async (value) => {
    const config = await loadConfig(value);
    expect(config.ios?.bundleIdentifier).toBe("app.chunqiu.t3.mobile");
    expect(config.android?.package).toBe("app.chunqiu.t3.mobile");
    expect(config.scheme).toBe("t3-chunqiu");
    expect(config.extra?.relay.url).toBeNull();
    expect(config.extra?.iosWorkspaceWidgetsEnabled).toBe(false);
    expect(config.plugins).not.toContain("./plugins/withBotNotificationService.cjs");
  },
);
it("enables the paid-team widget extension without enabling T3 Connect or changing the bundle id", async () => {
  const config = await loadConfig("production", "0");
  expect(config.ios?.bundleIdentifier).toBe("app.chunqiu.t3.mobile");
  expect(config.ios?.entitlements?.["aps-environment"]).toBe("production");
  expect(config.ios?.entitlements?.["com.apple.developer.usernotifications.communication"]).toBe(
    true,
  );
  expect(config.ios?.infoPlist?.NSUserActivityTypes).toContain("INSendMessageIntent");
  expect(config.extra?.iosWorkspaceWidgetsEnabled).toBe(true);
  expect(config.extra?.relay.url).toBeNull();
  expect(config.extra?.iosSharingEnabled).toBe(false);
  expect(config.plugins).toContain("./plugins/withPrivateWidgetPushSync.cjs");
  expect(config.plugins).toContain("./plugins/withBotNotificationService.cjs");
  const widget = config.plugins?.find(
    (entry) => Array.isArray(entry) && entry[0] === "expo-widgets",
  );
  expect(widget).toMatchObject([
    "expo-widgets",
    {
      bundleIdentifier: "app.chunqiu.t3.mobile.widgets",
      groupIdentifier: "group.app.chunqiu.t3.mobile",
      enablePushNotifications: true,
      widgets: [
        { name: "SubscriptionUsage" },
        {
          name: "WorkspaceStatus",
          ios: { supportedFamilies: ["accessoryRectangular"] },
          android: null,
        },
      ],
    },
  ]);
});

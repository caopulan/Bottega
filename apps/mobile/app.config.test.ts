import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({
    APP_VARIANT: process.env.APP_VARIANT,
    BOTTEGA_IOS_PERSONAL_TEAM: process.env.BOTTEGA_IOS_PERSONAL_TEAM,
    BOTTEGA_IOS_PERSONAL_TEAM_BUNDLE_ID: process.env.BOTTEGA_IOS_PERSONAL_TEAM_BUNDLE_ID,
  }),
}));
afterEach(() => vi.unstubAllEnvs());
async function loadConfig(variant: string | undefined, personalTeam = "1") {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  vi.stubEnv("BOTTEGA_IOS_PERSONAL_TEAM", personalTeam);
  vi.stubEnv("BOTTEGA_IOS_PERSONAL_TEAM_BUNDLE_ID", undefined);
  return (await import("./app.config.ts")).default;
}
it.each(["prod", ""])("rejects invalid APP_VARIANT=%j", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});
it.each([
  [undefined, "Bottega", "bottega", "ai.renaissancemind.bottega"],
  ["production", "Bottega", "bottega", "ai.renaissancemind.bottega"],
  ["development", "Bottega Dev", "bottega-dev", "ai.renaissancemind.bottega.dev"],
  ["preview", "Bottega Preview", "bottega-preview", "ai.renaissancemind.bottega.preview"],
] as const)(
  "uses the Bottega identity for APP_VARIANT=%j",
  async (value, name, scheme, identifier) => {
    const config = await loadConfig(value);
    expect(config.name).toBe(name);
    expect(config.slug).toBe("bottega");
    expect(config.ios?.bundleIdentifier).toBe(identifier);
    expect(config.android?.package).toBe(identifier);
    expect(config.scheme).toBe(scheme);
    expect(config.extra?.relay.url).toBeNull();
    expect(config.extra?.iosWorkspaceWidgetsEnabled).toBe(false);
    expect(config.extra?.iosSharingEnabled).toBe(false);
    expect(config.plugins).not.toContain("./plugins/withBotNotificationService.cjs");
    expect(config.plugins).not.toContain("./plugins/withShareExtensionDisplayName.cjs");
    expect(config.plugins).not.toContain("./plugins/withShareExtensionIntents.cjs");
  },
);
it("enables the paid-team widget and share extensions without enabling Bottega Connect or changing the bundle id", async () => {
  const config = await loadConfig("production", "0");
  expect(config.ios?.bundleIdentifier).toBe("ai.renaissancemind.bottega");
  expect(config.ios?.entitlements?.["aps-environment"]).toBe("production");
  expect(config.ios?.entitlements?.["com.apple.developer.usernotifications.communication"]).toBe(
    true,
  );
  expect(config.ios?.infoPlist?.NSUserActivityTypes).toContain("INSendMessageIntent");
  expect(config.extra?.iosWorkspaceWidgetsEnabled).toBe(true);
  expect(config.extra?.relay.url).toBeNull();
  expect(config.extra?.iosSharingEnabled).toBe(true);
  expect(config.plugins).toContain("./plugins/withPrivateWidgetPushSync.cjs");
  expect(config.plugins).toContain("./plugins/withBotNotificationService.cjs");
  expect(config.plugins).toContain("./plugins/withShareExtensionDisplayName.cjs");
  expect(config.plugins).toContain("./plugins/withShareExtensionIntents.cjs");
  const sharing = config.plugins?.find(
    (entry) => Array.isArray(entry) && entry[0] === "expo-sharing",
  );
  expect(sharing).toMatchObject([
    "expo-sharing",
    {
      ios: {
        enabled: true,
        extensionBundleIdentifier: "ai.renaissancemind.bottega.sharing",
        appGroupId: "group.ai.renaissancemind.bottega",
      },
    },
  ]);
  expect(config.extra?.eas?.build?.experimental?.ios?.appExtensions).toContainEqual({
    targetName: "expo-sharing-extension",
    bundleIdentifier: "ai.renaissancemind.bottega.sharing",
    entitlements: {
      "com.apple.security.application-groups": ["group.ai.renaissancemind.bottega"],
    },
  });
  const widget = config.plugins?.find(
    (entry) => Array.isArray(entry) && entry[0] === "expo-widgets",
  );
  expect(widget).toMatchObject([
    "expo-widgets",
    {
      bundleIdentifier: "ai.renaissancemind.bottega.widgets",
      groupIdentifier: "group.ai.renaissancemind.bottega",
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

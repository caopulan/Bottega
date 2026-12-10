"use strict";

// Register BEFORE expo-widgets in app.config.ts (Expo runs mods in reverse order so this runs after
// expo-widgets creates and populates ios/ExpoWidgetsTarget).

const fs = require("fs");
const path = require("path");
const plist = require("@expo/plist").default ?? require("@expo/plist");
const { withDangerousMod, withXcodeProject } = require("expo/config-plugins");
const {
  TARGET_NAME,
  REMOTE_SYNC_SWIFT_FILE,
  BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT,
  patchWorkspaceStatusSwift,
  patchSubscriptionUsageSwift,
  addWidgetSwiftSourceFile,
} = require("./lib/privateWidgetPushSync.cjs");

function withPrivateWidgetFiles(config) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      const targetDir = path.join(cfg.modRequest.platformProjectRoot, TARGET_NAME);
      if (!fs.existsSync(targetDir)) {
        return cfg;
      }

      fs.writeFileSync(
        path.join(targetDir, REMOTE_SYNC_SWIFT_FILE),
        BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT,
      );

      const workspaceStatusPath = path.join(targetDir, "WorkspaceStatus.swift");
      if (fs.existsSync(workspaceStatusPath)) {
        const current = fs.readFileSync(workspaceStatusPath, "utf8");
        fs.writeFileSync(workspaceStatusPath, patchWorkspaceStatusSwift(current));
      }

      const subscriptionUsagePath = path.join(targetDir, "SubscriptionUsage.swift");
      if (fs.existsSync(subscriptionUsagePath)) {
        const current = fs.readFileSync(subscriptionUsagePath, "utf8");
        fs.writeFileSync(subscriptionUsagePath, patchSubscriptionUsageSwift(current));
      }

      const bundleIdentifier = cfg.ios?.bundleIdentifier ?? "ai.renaissancemind.bottega";
      const scheme =
        typeof cfg.scheme === "string"
          ? cfg.scheme
          : Array.isArray(cfg.scheme)
            ? (cfg.scheme[0] ?? "bottega")
            : "bottega";

      // Allow LAN/Tailscale HTTP/HTTPS snapshot fetches from the widget extension.
      const infoPlistPath = path.join(targetDir, "Info.plist");
      if (fs.existsSync(infoPlistPath)) {
        const parsed = plist.parse(fs.readFileSync(infoPlistPath, "utf8"));
        parsed.NSAppTransportSecurity = { NSAllowsArbitraryLoads: true };
        parsed.T3AppBundleIdentifier = bundleIdentifier;
        parsed.T3AppUrlScheme = scheme;
        fs.writeFileSync(infoPlistPath, plist.build(parsed));
      }

      // Share the main app's keychain access group so minimal read-only snapshot tokens stay in Keychain.
      const entitlementsPath = path.join(targetDir, `${TARGET_NAME}.entitlements`);
      if (fs.existsSync(entitlementsPath)) {
        const parsed = plist.parse(fs.readFileSync(entitlementsPath, "utf8"));
        const keychainGroup = `$(AppIdentifierPrefix)${bundleIdentifier}`;
        const existingGroups = Array.isArray(parsed["keychain-access-groups"])
          ? parsed["keychain-access-groups"]
          : [];
        if (!existingGroups.includes(keychainGroup)) {
          parsed["keychain-access-groups"] = [...existingGroups, keychainGroup];
        }
        fs.writeFileSync(entitlementsPath, plist.build(parsed));
      }

      return cfg;
    },
  ]);
}

function withPrivateWidgetXcodeWiring(config) {
  return withXcodeProject(config, (cfg) => {
    addWidgetSwiftSourceFile(cfg.modResults, {
      targetName: TARGET_NAME,
      fileName: REMOTE_SYNC_SWIFT_FILE,
    });
    return cfg;
  });
}

module.exports = function withPrivateWidgetPushSync(config) {
  return withPrivateWidgetXcodeWiring(withPrivateWidgetFiles(config));
};

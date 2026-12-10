"use strict";

const fs = require("node:fs");
const path = require("node:path");
const plist = require("@expo/plist").default;
const { withDangerousMod } = require("expo/config-plugins");

const TARGET_NAME = "expo-sharing-extension";
const SUGGESTED_TARGET_DEFAULTS_KEY = "t3.shareInto.suggestedConversationId";

function patchShareExtensionInfoPlist(source) {
  const parsed = plist.parse(source);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Could not parse ${TARGET_NAME}/Info.plist.`);
  }
  const extension = parsed.NSExtension;
  if (!extension || typeof extension !== "object" || Array.isArray(extension)) {
    throw new Error(`${TARGET_NAME}/Info.plist is missing NSExtension.`);
  }
  const attributes = extension.NSExtensionAttributes;
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) {
    throw new Error(`${TARGET_NAME}/Info.plist is missing NSExtensionAttributes.`);
  }
  const existing = Array.isArray(attributes.IntentsSupported) ? attributes.IntentsSupported : [];
  if (!existing.includes("INSendMessageIntent")) {
    attributes.IntentsSupported = [...existing, "INSendMessageIntent"];
  }
  return plist.build(parsed);
}

function patchShareIntoViewController(source) {
  let next = source;
  if (!/^import Intents$/m.test(next)) {
    const uiKitImport = /^import UIKit$/m;
    if (!uiKitImport.test(next)) {
      throw new Error(
        `Could not find 'import UIKit' in ${TARGET_NAME}/ShareIntoViewController.swift.`,
      );
    }
    next = next.replace(uiKitImport, "import UIKit\nimport Intents");
  }

  if (!next.includes(SUGGESTED_TARGET_DEFAULTS_KEY)) {
    const marker = "userDefaults.set(encoded, forKey: SHARE_INTO_DEFAULTS_KEY)";
    if (!next.includes(marker)) {
      throw new Error(
        `Could not find payload save marker in ${TARGET_NAME}/ShareIntoViewController.swift.`,
      );
    }
    const snippet = [
      marker,
      "      let suggestedConversationId = (self.extensionContext?.intent as? INSendMessageIntent)",
      "        .flatMap { $0.conversationIdentifier ?? $0.recipients?.first?.customIdentifier }",
      "      if let suggestedConversationId, !suggestedConversationId.isEmpty {",
      `        userDefaults.set(suggestedConversationId, forKey: "${SUGGESTED_TARGET_DEFAULTS_KEY}")`,
      "      } else {",
      `        userDefaults.removeObject(forKey: "${SUGGESTED_TARGET_DEFAULTS_KEY}")`,
      "      }",
    ].join("\n");
    next = next.replace(marker, snippet);
  }

  return next;
}

function withShareExtensionIntents(config) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      const targetRoot = path.join(cfg.modRequest.platformProjectRoot, TARGET_NAME);
      const plistPath = path.join(targetRoot, "Info.plist");
      if (!fs.existsSync(plistPath)) {
        throw new Error(
          `${TARGET_NAME}/Info.plist was not generated. Register withShareExtensionIntents before expo-sharing.`,
        );
      }
      const nextPlist = patchShareExtensionInfoPlist(fs.readFileSync(plistPath, "utf8"));
      fs.writeFileSync(plistPath, nextPlist);

      const controllerPath = path.join(targetRoot, "ShareIntoViewController.swift");
      if (!fs.existsSync(controllerPath)) {
        throw new Error(
          `${TARGET_NAME}/ShareIntoViewController.swift was not generated. Register withShareExtensionIntents before expo-sharing.`,
        );
      }
      const source = fs.readFileSync(controllerPath, "utf8");
      const nextSource = patchShareIntoViewController(source);
      if (nextSource !== source) {
        fs.writeFileSync(controllerPath, nextSource);
      }
      return cfg;
    },
  ]);
}

module.exports = withShareExtensionIntents;
module.exports.SUGGESTED_TARGET_DEFAULTS_KEY = SUGGESTED_TARGET_DEFAULTS_KEY;
module.exports.patchShareExtensionInfoPlist = patchShareExtensionInfoPlist;
module.exports.patchShareIntoViewController = patchShareIntoViewController;

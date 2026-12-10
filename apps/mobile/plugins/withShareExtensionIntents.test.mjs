import { describe, expect, it } from "vite-plus/test";
import plist from "@expo/plist";

import plugin from "./withShareExtensionIntents.cjs";

const {
  SUGGESTED_TARGET_DEFAULTS_KEY,
  patchShareExtensionInfoPlist,
  patchShareIntoViewController,
} = plugin;

const SAMPLE_PLIST = plist.build({
  AppGroupId: "group.ai.renaissancemind.bottega",
  MainTargetUrlScheme: "bottega",
  NSExtension: {
    NSExtensionAttributes: {
      NSExtensionActivationRule: {
        NSExtensionActivationSupportsText: true,
      },
    },
    NSExtensionPointIdentifier: "com.apple.share-services",
    NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).ShareIntoViewController",
  },
});

const SAMPLE_SWIFT = `import UIKit
import Social

class ShareIntoViewController: SLComposeServiceViewController {
  private func saveToUserDefaults(_ payload: [SharePayload]) {
    guard let userDefaults = UserDefaults(suiteName: appGroupId) else {
      return
    }

    if let encoded = try? JSONEncoder().encode(payload) {
      userDefaults.set(encoded, forKey: SHARE_INTO_DEFAULTS_KEY)
      userDefaults.synchronize()
    }
  }
}
`;

describe("withShareExtensionIntents", () => {
  it("adds INSendMessageIntent to NSExtensionAttributes.IntentsSupported idempotently", () => {
    const once = patchShareExtensionInfoPlist(SAMPLE_PLIST);
    const parsedOnce = plist.parse(once);
    expect(parsedOnce.NSExtension.NSExtensionAttributes.IntentsSupported).toEqual([
      "INSendMessageIntent",
    ]);
    expect(parsedOnce.NSExtension.NSExtensionAttributes.NSExtensionActivationRule).toEqual({
      NSExtensionActivationSupportsText: true,
    });

    const twice = patchShareExtensionInfoPlist(once);
    const parsedTwice = plist.parse(twice);
    expect(parsedTwice.NSExtension.NSExtensionAttributes.IntentsSupported).toEqual([
      "INSendMessageIntent",
    ]);
  });

  it("injects Intents import and suggested conversation capture into ShareIntoViewController.swift idempotently", () => {
    const once = patchShareIntoViewController(SAMPLE_SWIFT);
    expect(once).toContain("import UIKit\nimport Intents");
    expect(once).toContain("self.extensionContext?.intent as? INSendMessageIntent");
    expect(once).toContain(SUGGESTED_TARGET_DEFAULTS_KEY);

    const twice = patchShareIntoViewController(once);
    expect(twice).toBe(once);
  });

  it("throws when ShareIntoViewController.swift no longer contains the expected save marker", () => {
    expect(() => patchShareIntoViewController("import UIKit\nfinal class Foo {}\n")).toThrow(
      /payload save marker/,
    );
  });
});

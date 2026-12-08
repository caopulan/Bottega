import ExpoModulesCore
import Foundation
import Security
import UIKit
import WidgetKit

private enum T3PrivatePushStorageKeys {
  static let syncConfig = "t3.privatePush.widgetSyncConfig.v1"
  static let widgetPushToken = "t3.privatePush.widgetPushToken"
  static let widgetKinds = "t3.privatePush.widgetKinds"
  static let widgetPushTokenUpdatedAt = "t3.privatePush.widgetPushTokenUpdatedAt"
  static let keychainService = "ai.renaissancemind.bottega.widget-snapshot"
  static let keychainAccount = "tokens-by-env-json"
}

public final class T3PrivatePushModule: Module {
  private var appGroupIdentifier: String? {
    Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String
  }

  private var sharedDefaults: UserDefaults? {
    guard let groupId = appGroupIdentifier, !groupId.isEmpty else { return nil }
    return UserDefaults(suiteName: groupId)
  }

  public func definition() -> ModuleDefinition {
    Name("T3PrivatePush")

    AsyncFunction("setBotNotificationAvatar") {
      (environment: String, binding: String, agent: String, image: SharedRef<UIImage>?) in
      guard let group = self.appGroupIdentifier,
            let url = BotNotificationAvatar.cacheURL(group: group, environment: environment, binding: binding, agent: agent) else {
        return
      }
      try BotNotificationAvatar.save(image?.ref, to: url)
    }

    Function("getWidgetPushTokenState") { () -> [String: Any] in
      guard let defaults = self.sharedDefaults else {
        return [
          "available": false,
          "token": NSNull(),
          "widgetKinds": [],
          "updatedAt": NSNull(),
        ]
      }
      let token = defaults.string(forKey: T3PrivatePushStorageKeys.widgetPushToken)
      let kinds = defaults.stringArray(forKey: T3PrivatePushStorageKeys.widgetKinds) ?? []
      let updatedAt = defaults.object(forKey: T3PrivatePushStorageKeys.widgetPushTokenUpdatedAt) as? Double
      return [
        "available": true,
        "token": token ?? NSNull(),
        "widgetKinds": kinds,
        "updatedAt": updatedAt ?? NSNull(),
      ]
    }

    Function("syncWidgetCredentials") { (configJson: String, tokensByEnvJson: String) -> Bool in
      guard let defaults = self.sharedDefaults else { return false }
      defaults.set(configJson, forKey: T3PrivatePushStorageKeys.syncConfig)
      return self.writeKeychainSecret(tokensByEnvJson)
    }

    Function("clearWidgetCredentials") { () -> Bool in
      self.sharedDefaults?.removeObject(forKey: T3PrivatePushStorageKeys.syncConfig)
      return self.deleteKeychainSecret()
    }

    Function("reloadWorkspaceWidgets") { () in
      WidgetCenter.shared.reloadTimelines(ofKind: "WorkspaceStatus")
      WidgetCenter.shared.reloadTimelines(ofKind: "SubscriptionUsage")
    }
  }

  private func baseKeychainQuery() -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: T3PrivatePushStorageKeys.keychainService,
      kSecAttrAccount as String: T3PrivatePushStorageKeys.keychainAccount,
    ]
  }

  private func writeKeychainSecret(_ secret: String) -> Bool {
    guard let data = secret.data(using: .utf8) else { return false }
    let deleteQuery = baseKeychainQuery()
    SecItemDelete(deleteQuery as CFDictionary)

    var addQuery = deleteQuery
    addQuery[kSecValueData as String] = data
    // AfterFirstUnlock lets the WidgetKit extension authenticate LAN/Tailscale pulls while the phone is locked.
    addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
    let status = SecItemAdd(addQuery as CFDictionary, nil)
    return status == errSecSuccess
  }

  private func deleteKeychainSecret() -> Bool {
    let status = SecItemDelete(baseKeychainQuery() as CFDictionary)
    return status == errSecSuccess || status == errSecItemNotFound
  }
}

import ExpoModulesCore
import Foundation
import Intents
import Security
import UIKit
import WidgetKit

private enum T3PrivatePushStorageKeys {
  static let syncConfig = "t3.privatePush.widgetSyncConfig.v1"
  static let widgetPushToken = "t3.privatePush.widgetPushToken"
  static let widgetKinds = "t3.privatePush.widgetKinds"
  static let widgetPushTokenUpdatedAt = "t3.privatePush.widgetPushTokenUpdatedAt"
  static let incomingShareSuggestedConversationId = "t3.shareInto.suggestedConversationId"
  static let keychainService = "ai.renaissancemind.bottega.widget-snapshot"
  static let keychainAccount = "tokens-by-env-json"
}

public final class T3PrivatePushModule: Module {
  private var appGroupIdentifier: String? {
    (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String)
      ?? (Bundle.main.object(forInfoDictionaryKey: "ExpoShareIntoAppGroupId") as? String)
  }

  private var sharedDefaults: UserDefaults? {
    guard let groupId = appGroupIdentifier, !groupId.isEmpty else { return nil }
    return UserDefaults(suiteName: groupId)
  }

  public func definition() -> ModuleDefinition {
    Name("T3PrivatePush")

    AsyncFunction("setBotNotificationAvatar") { (environment: String, binding: String, agent: String, image: SharedRef<UIImage>?) in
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

    Function("getIncomingShareSuggestedTarget") { () -> String? in
      guard let defaults = self.sharedDefaults else { return nil }
      let value = defaults.string(forKey: T3PrivatePushStorageKeys.incomingShareSuggestedConversationId)
      guard let value, !value.isEmpty else { return nil }
      return value
    }

    Function("clearIncomingShareSuggestedTarget") { () in
      self.sharedDefaults?.removeObject(
        forKey: T3PrivatePushStorageKeys.incomingShareSuggestedConversationId
      )
    }

    AsyncFunction("donateShareSuggestion") { (conversationId: String, displayName: String, isGroup: Bool, environmentId: String?, bindingId: String?, agentId: String?, avatarText: String?) async -> Bool in
      await self.donateShareSuggestionInteraction(
        ShareSuggestionRequest(
          conversationId: conversationId,
          displayName: displayName,
          isGroup: isGroup,
          environmentId: environmentId,
          bindingId: bindingId,
          agentId: agentId,
          avatarText: avatarText
        )
      )
    }

    AsyncFunction("deleteShareSuggestion") { (conversationId: String) async -> Bool in
      let trimmedId = conversationId.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !trimmedId.isEmpty else { return false }
      do {
        try await INInteraction.delete(with: [trimmedId])
        return true
      } catch {
        return false
      }
    }
  }

  private struct ShareSuggestionRequest {
    let conversationId: String
    let displayName: String
    let isGroup: Bool
    let environmentId: String?
    let bindingId: String?
    let agentId: String?
    let avatarText: String?
  }

  private func donateShareSuggestionInteraction(_ request: ShareSuggestionRequest) async -> Bool {
    let trimmedId = request.conversationId.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedName = request.displayName.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedId.isEmpty, !trimmedName.isEmpty else { return false }

    let image = self.shareSuggestionImage(
      displayName: trimmedName,
      environmentId: request.environmentId,
      bindingId: request.bindingId,
      agentId: request.agentId,
      avatarText: request.avatarText
    )
    let recipient = INPerson(
      personHandle: INPersonHandle(value: trimmedId, type: .unknown),
      nameComponents: nil,
      displayName: trimmedName,
      image: image,
      contactIdentifier: nil,
      customIdentifier: trimmedId
    )
    let groupName = request.isGroup ? INSpeakableString(spokenPhrase: trimmedName) : nil
    let intent = INSendMessageIntent(
      recipients: [recipient],
      outgoingMessageType: .outgoingMessageText,
      content: nil,
      speakableGroupName: groupName,
      conversationIdentifier: trimmedId,
      serviceName: nil,
      sender: nil,
      attachments: nil
    )
    if let image {
      if request.isGroup {
        intent.setImage(image, forParameterNamed: \.speakableGroupName)
      } else {
        intent.setImage(image, forParameterNamed: \.recipients)
      }
    }
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .outgoing
    interaction.groupIdentifier = trimmedId
    do {
      try await interaction.donate()
      return true
    } catch {
      return false
    }
  }

  private func shareSuggestionImage(
    displayName: String,
    environmentId: String?,
    bindingId: String?,
    agentId: String?,
    avatarText: String?
  ) -> INImage? {
    if let group = self.appGroupIdentifier,
       let environmentId, let bindingId, let agentId,
       let url = BotNotificationAvatar.cacheURL(
         group: group,
         environment: environmentId,
         binding: bindingId,
         agent: agentId
       ),
       let bytes = try? Data(contentsOf: url),
       UIImage(data: bytes) != nil {
      return INImage(imageData: bytes)
    }
    let label: String
    if let avatarText, !avatarText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      label = String(avatarText.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2))
    } else {
      let initials = displayName.split(whereSeparator: \.isWhitespace).prefix(2).compactMap(\.first)
      label = initials.isEmpty ? "?" : String(initials)
    }
    let color = UIColor(red: 0.20, green: 0.29, blue: 0.37, alpha: 1)
    let rendered = BotNotificationAvatar.render { bounds in
      color.setFill()
      UIRectFill(bounds)
      let attributes: [NSAttributedString.Key: Any] = [
        .font: UIFont.systemFont(ofSize: label.count > 1 ? 61 : 86, weight: .semibold),
        .foregroundColor: UIColor.white,
      ]
      let glyphs = NSAttributedString(string: label, attributes: attributes)
      let size = glyphs.size()
      glyphs.draw(
        at: CGPoint(x: (bounds.width - size.width) / 2, y: (bounds.height - size.height) / 2)
      )
    }
    return rendered.pngData().map { INImage(imageData: $0) }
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

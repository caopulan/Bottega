import CryptoKit
import Foundation
import ImageIO
import Intents
import UIKit
import UserNotifications

// Siri's incoming interaction donation and the system expiration callback can finish on different queues.
final class BotNotificationDelivery {
  private let lock = NSLock()
  private var pending: (handler: (UNNotificationContent, String) -> Void, fallback: () -> UNNotificationContent)?
  private var timer: DispatchWorkItem?

  init(original: UNNotificationContent, handler: @escaping (UNNotificationContent, String) -> Void) {
    pending = (handler, { original })
  }

  var isPending: Bool { lock.withLock { pending != nil } }

  func arm(until deadline: DispatchTime, fallback: @escaping () -> UNNotificationContent) {
    let task = DispatchWorkItem { [weak self] in self?.finish(reason: "deadline") }
    let armed = lock.withLock {
      guard pending != nil else { return false }
      pending?.fallback = fallback
      timer = task
      return true
    }
    if armed { DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: deadline, execute: task) }
  }

  func finish(_ content: UNNotificationContent? = nil, reason: String) {
    let delivery = lock.withLock {
      let delivery = pending
      pending = nil
      timer?.cancel()
      timer = nil
      return delivery
    }
    if let delivery { delivery.handler(content ?? delivery.fallback(), reason) }
  }
}

func decodeInlineJpeg(_ encoded: String?) -> Data? {
  guard let encoded,
        encoded.utf8.count <= 4096,
        let data = Data(base64Encoded: encoded),
        let source = CGImageSourceCreateWithData(data as CFData, nil),
        CGImageSourceGetType(source) as String? == "public.jpeg",
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
        let width = properties[kCGImagePropertyPixelWidth] as? Int, (1...256).contains(width),
        let height = properties[kCGImagePropertyPixelHeight] as? Int, (1...256).contains(height) else {
    return nil
  }
  return data
}

enum OpenClawPushArtwork {
  case jpeg(Data)
  case text(String)
  case initials
  case legacyCache

  init(metadata: [String: String]?) {
    guard let metadata else {
      self = .legacyCache
      return
    }
    if metadata["kind"] == "text", let text = metadata["text"], !text.isEmpty {
      self = .text(String(text.prefix(2)))
    } else if metadata["kind"] == "image", let data = decodeInlineJpeg(metadata["jpegBase64"]) {
      self = .jpeg(data)
    } else {
      self = .initials
    }
  }
}

enum ProjectPushArtwork {
  case jpeg(Data)
  case text(String, color: String?)
  case none

  init(metadata: [String: String]?) {
    guard let metadata else {
      self = .none
      return
    }
    if metadata["kind"] == "text", let text = metadata["text"], !text.isEmpty {
      self = .text(String(text.prefix(2)), color: metadata["color"])
    } else if metadata["kind"] == "image", let data = decodeInlineJpeg(metadata["jpegBase64"]) {
      self = .jpeg(data)
    } else {
      self = .none
    }
  }
}

final class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var current: BotNotificationDelivery?

  private struct Artwork {
    let bytes: Data
    let fileExtension: String
    let source: String
  }

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    let start = DispatchTime.now()
    let receivedAt = Date().timeIntervalSince1970
    let content = request.content
    guard let data = content.userInfo["body"] as? [String: Any],
          let kind = data["kind"] as? String,
          let environment = data["environmentId"] as? String else {
      contentHandler(content)
      return
    }

    let group = Bundle.main.object(forInfoDictionaryKey: "T3BotAvatarAppGroup") as? String
    let metadata = content.userInfo["botAvatar"] as? [String: String]
    let art: Artwork?
    if kind == "bot.message" {
      guard let target = data["target"] as? [String: Any] else {
        contentHandler(content)
        return
      }
      art = artwork(target: target, environment: environment, group: group,
                    metadata: metadata, title: content.title)
    } else if kind == "thread.notification" || kind == "agent.notification" {
      art = projectArtwork(metadata: metadata)
    } else {
      contentHandler(content)
      return
    }
    let delivery = BotNotificationDelivery(original: content) { result, mode in
      let handedOffAt = Date().timeIntervalSince1970
      contentHandler(result)
      if let group, let key = content.userInfo["botMessageKey"] as? String, key.utf8.count == 43,
         let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) {
        // One local receipt separates APNs transit from extension work without retaining message content.
        let receipt: [String: Any] = [
          "messageKey": key, "receivedAtMs": Int64(receivedAt * 1000),
          "handedOffAtMs": Int64(handedOffAt * 1000), "presentation": mode,
          "avatarSource": art?.source ?? "none",
          "avatarHash": art.map { SHA256.hash(data: $0.bytes).prefix(8).map { String(format: "%02x", $0) }.joined() } ?? "",
        ]
        let dir = container.appendingPathComponent("Library/Caches/T3BotNotifications", isDirectory: true)
        if let bytes = try? JSONSerialization.data(withJSONObject: receipt) {
          try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
          try? bytes.write(to: dir.appendingPathComponent("last-delivery.json"),
                           options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
      }
    }
    lock.withLock { current = delivery }
    guard let art else {
      delivery.finish(reason: "plain")
      return
    }

    delivery.arm(until: start + .milliseconds(300)) { Self.withAttachment(content, art) }
    let identity = content.threadIdentifier.isEmpty
      ? (data["threadId"] as? String ?? environment)
      : content.threadIdentifier
    let image = INImage(imageData: art.bytes)
    let sender = INPerson(personHandle: INPersonHandle(value: identity, type: .unknown),
                          nameComponents: nil, displayName: content.title, image: image,
                          contactIdentifier: nil, customIdentifier: identity)
    let intent = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText,
                                     content: nil, speakableGroupName: nil, conversationIdentifier: identity,
                                     serviceName: nil, sender: sender, attachments: nil)
    intent.setImage(image, forParameterNamed: \.sender)
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .incoming
    interaction.donate { error in
      guard delivery.isPending else { return }
      if error == nil, let communication = try? content.updating(from: intent) {
        delivery.finish(communication, reason: "communication")
      } else {
        delivery.finish(reason: "attachment")
      }
    }
  }

  override func serviceExtensionTimeWillExpire() {
    lock.withLock { current }?.finish(reason: "expiration")
  }

  private static func withAttachment(_ original: UNNotificationContent, _ artwork: Artwork) -> UNNotificationContent {
    guard let content = original.mutableCopy() as? UNMutableNotificationContent else { return original }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      .appendingPathExtension(artwork.fileExtension)
    do {
      try artwork.bytes.write(to: url)
      content.attachments = [try UNNotificationAttachment(identifier: "bot-avatar", url: url)]
      return content
    } catch {
      try? FileManager.default.removeItem(at: url)
      return original
    }
  }

  private func artwork(
    target: [String: Any], environment: String, group: String?, metadata: [String: String]?, title: String
  ) -> Artwork? {
    guard target["kind"] as? String == "openclaw" else { return nil }
    var label: String?
    var source = "initials"
    let color = UIColor(red: 0.20, green: 0.29, blue: 0.37, alpha: 1)
    switch OpenClawPushArtwork(metadata: metadata) {
    case let .jpeg(bytes):
      return Artwork(bytes: bytes, fileExtension: "jpg", source: "inline")
    case let .text(text):
      label = text
      source = "text"
    case .legacyCache:
      if let group, let binding = target["bindingId"] as? String, let agent = target["agentId"] as? String,
         let url = BotNotificationAvatar.cacheURL(group: group, environment: environment, binding: binding, agent: agent),
         let bytes = try? Data(contentsOf: url), UIImage(data: bytes) != nil {
        return Artwork(bytes: bytes, fileExtension: "png", source: "legacy-cache")
      }
    case .initials:
      break
    }
    let initials = title.split(whereSeparator: \.isWhitespace).prefix(2).compactMap(\.first)
    let text = label ?? (initials.isEmpty ? "?" : String(initials))
    let image = BotNotificationAvatar.render { bounds in
      color.setFill()
      UIRectFill(bounds)
      let attributes: [NSAttributedString.Key: Any] = [
        .font: UIFont.systemFont(ofSize: text.count > 1 ? 61 : 86, weight: .semibold),
        .foregroundColor: UIColor.white,
      ]
      let glyphs = NSAttributedString(string: text, attributes: attributes)
      let size = glyphs.size()
      glyphs.draw(at: CGPoint(x: (bounds.width - size.width) / 2, y: (bounds.height - size.height) / 2))
    }
    return image.pngData().map { Artwork(bytes: $0, fileExtension: "png", source: source) }
  }

  private func projectArtwork(metadata: [String: String]?) -> Artwork? {
    switch ProjectPushArtwork(metadata: metadata) {
    case let .jpeg(bytes):
      return Artwork(bytes: bytes, fileExtension: "jpg", source: "project-inline")
    case let .text(text, colorHex):
      let color = tileColor(colorHex) ?? UIColor(red: 0.15, green: 0.18, blue: 0.23, alpha: 1)
      let image = BotNotificationAvatar.render { bounds in
        color.setFill()
        UIRectFill(bounds)
        let attributes: [NSAttributedString.Key: Any] = [
          .font: UIFont.systemFont(ofSize: text.count > 1 ? 61 : 86, weight: .semibold),
          .foregroundColor: UIColor.white,
        ]
        let glyphs = NSAttributedString(string: text, attributes: attributes)
        let size = glyphs.size()
        glyphs.draw(at: CGPoint(x: (bounds.width - size.width) / 2, y: (bounds.height - size.height) / 2))
      }
      return image.pngData().map { Artwork(bytes: $0, fileExtension: "png", source: "project-text") }
    case .none:
      return nil
    }
  }

  private func tileColor(_ hex: String?) -> UIColor? {
    guard let hex, hex.count == 7, hex.first == "#", let rgb = UInt32(hex.dropFirst(), radix: 16) else {
      return nil
    }
    return UIColor(red: CGFloat((rgb >> 16) & 255) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
                   blue: CGFloat(rgb & 255) / 255, alpha: 1)
  }
}

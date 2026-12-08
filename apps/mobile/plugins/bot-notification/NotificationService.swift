import Intents
import UIKit
import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var pending: ((UNNotificationContent) -> Void, UNNotificationContent)?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    lock.lock()
    pending = (contentHandler, request.content)
    lock.unlock()

    guard let data = request.content.userInfo["body"] as? [String: Any],
          data["kind"] as? String == "bot.message",
          let target = data["target"] as? [String: Any],
          let environment = data["environmentId"] as? String,
          let content = request.content.mutableCopy() as? UNMutableNotificationContent,
          let thumbnail = avatar(target: target, environment: environment,
                                 metadata: content.userInfo["botAvatar"] as? [String: String],
                                 title: content.title)?.pngData() else {
      finish()
      return
    }

    let identity = content.threadIdentifier
    let sender = INPerson(personHandle: INPersonHandle(value: identity, type: .unknown),
                          nameComponents: nil, displayName: content.title, image: INImage(imageData: thumbnail),
                          contactIdentifier: nil, customIdentifier: identity)
    let intent = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText,
                                     content: nil, speakableGroupName: nil, conversationIdentifier: identity,
                                     serviceName: nil, sender: sender, attachments: nil)
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .incoming
    interaction.donate { error in
      if error == nil, let communication = try? content.updating(from: intent) {
        self.finish(communication)
      } else {
        self.finishWithAttachment(content, thumbnail)
      }
    }
  }

  private func finishWithAttachment(_ content: UNMutableNotificationContent, _ thumbnail: Data) {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      .appendingPathExtension("png")
    do {
      try thumbnail.write(to: url)
      content.attachments = [try UNNotificationAttachment(identifier: "bot-avatar", url: url)]
      finish(content)
    } catch {
      try? FileManager.default.removeItem(at: url)
      finish()
    }
  }

  override func serviceExtensionTimeWillExpire() {
    finish()
  }

  private func finish(_ content: UNNotificationContent? = nil) {
    lock.lock()
    let delivery = pending
    pending = nil
    lock.unlock()
    if let (handler, original) = delivery { handler(content ?? original) }
  }

  private func avatar(
    target: [String: Any], environment: String, metadata: [String: String]?, title: String
  ) -> UIImage? {
    var picture: UIImage?
    var label: String?
    var color = UIColor(red: 0.20, green: 0.29, blue: 0.37, alpha: 1)
    switch target["kind"] as? String {
    case "bot":
      if metadata?["kind"] == "mascot", let mascot = metadata?["mascot"],
         mascot.range(of: "^[A-Z][0-9]$", options: .regularExpression) != nil,
         let url = Bundle.main.url(forResource: mascot, withExtension: "webp") {
        picture = UIImage(contentsOfFile: url.path)
        color = tileColor(metadata?["color"]) ?? color
      }
    case "openclaw":
      if metadata?["kind"] == "text", let value = metadata?["text"], !value.isEmpty {
        label = String(value.prefix(2))
      } else if let binding = target["bindingId"] as? String, let agent = target["agentId"] as? String,
                let group = Bundle.main.object(forInfoDictionaryKey: "T3BotAvatarAppGroup") as? String,
                let url = BotNotificationAvatar.cacheURL(group: group, environment: environment, binding: binding, agent: agent),
                let cached = UIImage(contentsOfFile: url.path) {
        return cached
      }
    default:
      return nil
    }
    let initials = title.split(whereSeparator: \.isWhitespace).prefix(2).compactMap(\.first)
    let text = label ?? (initials.isEmpty ? "?" : String(initials))
    return BotNotificationAvatar.render { bounds in
      color.setFill()
      UIRectFill(bounds)
      if let picture {
        BotNotificationAvatar.draw(picture, in: bounds.insetBy(dx: 9, dy: 9))
      } else {
        let attributes: [NSAttributedString.Key: Any] = [
          .font: UIFont.systemFont(ofSize: text.count > 1 ? 61 : 86, weight: .semibold),
          .foregroundColor: UIColor.white,
        ]
        let glyphs = NSAttributedString(string: text, attributes: attributes)
        let size = glyphs.size()
        glyphs.draw(at: CGPoint(x: (bounds.width - size.width) / 2, y: (bounds.height - size.height) / 2))
      }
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

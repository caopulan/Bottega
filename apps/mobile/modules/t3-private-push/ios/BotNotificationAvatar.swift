import CryptoKit
import Foundation
import UIKit

enum BotNotificationAvatar {
  static let side: CGFloat = 160

  static func cacheURL(group: String, environment: String, binding: String, agent: String) -> URL? {
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
      return nil
    }
    let identity = [environment, binding, agent].map { "\($0.utf8.count):\($0)" }.joined()
    let digest = SHA256.hash(data: Data(identity.utf8)).map { String(format: "%02x", $0) }.joined()
    return container.appendingPathComponent("Library/Caches/T3BotAvatars", isDirectory: true)
      .appendingPathComponent(digest).appendingPathExtension("png")
  }

  static func render(_ draw: (CGRect) -> Void) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let bounds = CGRect(x: 0, y: 0, width: side, height: side)
    return UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in draw(bounds) }
  }

  static func draw(_ image: UIImage, in bounds: CGRect) {
    guard image.size.width > 0, image.size.height > 0 else { return }
    let scale = min(bounds.width / image.size.width, bounds.height / image.size.height)
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    image.draw(in: CGRect(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2,
                          width: size.width, height: size.height))
  }

  static func save(_ image: UIImage?, to url: URL) throws {
    guard let image else {
      if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
      return
    }
    let thumbnail = render { bounds in
      UIColor.white.setFill()
      UIRectFill(bounds)
      draw(image, in: bounds)
    }
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try thumbnail.pngData()?.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
}

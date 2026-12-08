import Foundation
import UIKit
import UserNotifications

func verify(_ condition: @autoclosure () -> Bool, _ message: String) {
  if !condition() { fatalError(message) }
}

func jpeg(_ color: UIColor) -> Data {
  BotNotificationAvatar.render { rect in
    color.setFill()
    UIRectFill(rect)
  }.jpegData(compressionQuality: 0.55)!
}

for color in [UIColor.red, UIColor.blue] {
  let expected = jpeg(color)
  let metadata = ["kind": "image", "jpegBase64": expected.base64EncodedString()]
  guard case let .jpeg(selected) = OpenClawPushArtwork(metadata: metadata) else {
    fatalError("A new message must use its own avatar without an app-group cache")
  }
  verify(selected == expected, "The bytes signed into this notification must win")
}
for metadata in [["kind": "none"], ["kind": "image", "jpegBase64": "bad"], ["kind": "future"]] {
  guard case .initials = OpenClawPushArtwork(metadata: metadata) else {
    fatalError("Cleared or unreadable current artwork must not restore an old image")
  }
}
guard case .legacyCache = OpenClawPushArtwork(metadata: nil) else { fatalError("Legacy push") }

let projectJpeg = jpeg(.systemGreen)
guard case let .jpeg(decodedProjectJpeg) = ProjectPushArtwork(
  metadata: ["kind": "image", "jpegBase64": projectJpeg.base64EncodedString()]
) else {
  fatalError("Project image metadata must decode to JPEG artwork")
}
verify(decodedProjectJpeg == projectJpeg, "Project JPEG bytes must match")

guard case let .text(monogram, color) = ProjectPushArtwork(
  metadata: ["kind": "text", "text": "BT", "color": "#3b82f6"]
) else {
  fatalError("Project monogram metadata must decode to text artwork")
}
verify(monogram == "BT" && color == "#3b82f6", "Project monogram and color must be preserved")

for metadata in [nil, ["kind": "none"], ["kind": "image", "jpegBase64": "bad"], ["kind": "text", "text": ""]] {
  guard case .none = ProjectPushArtwork(metadata: metadata) else {
    fatalError("Missing or invalid project artwork must fall back to default app icon")
  }
}

let original = UNMutableNotificationContent()
let decorated = UNMutableNotificationContent()
decorated.title = "Bot"
let resolved = DispatchSemaphore(value: 0)
var observed: [(String, String)] = []
let delayed = BotNotificationDelivery(original: original) { content, reason in
  observed.append((content.title, reason))
  resolved.signal()
}
delayed.arm(until: .now() + .milliseconds(15)) { original }
verify(resolved.wait(timeout: .now() + .seconds(2)) == .success, "A stalled donation held the banner")
delayed.finish(decorated, reason: "communication")
verify(observed.count == 1 && observed[0].1 == "deadline", "Late donation delivered twice")

var results: [String] = []
let fast = BotNotificationDelivery(original: original) { content, _ in results.append(content.title) }
fast.arm(until: .now() + .seconds(30)) { original }
fast.finish(decorated, reason: "communication")
fast.finish(reason: "expiration")
verify(results == ["Bot"], "A completed communication must win exactly once")
print("Notification artwork and deadline checks passed")

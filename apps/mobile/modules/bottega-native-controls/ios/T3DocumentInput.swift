import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

final class T3FolderPickerDelegate: NSObject, UIDocumentPickerDelegate {
  private let completion: ([URL]) -> Void

  init(completion: @escaping ([URL]) -> Void) {
    self.completion = completion
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    completion(urls)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    completion([])
  }
}

enum T3DocumentInput {
  static func copyFolder(_ root: URL, maxFiles: Int) throws -> [String: Any] {
    let accessed = root.startAccessingSecurityScopedResource()
    defer {
      if accessed { root.stopAccessingSecurityScopedResource() }
    }
    let manager = FileManager.default
    let temporary = manager.temporaryDirectory
      .appendingPathComponent("T3Folders", isDirectory: true)
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try manager.createDirectory(at: temporary, withIntermediateDirectories: true)
    var files: [[String: Any]] = []
    var truncated = false
    do {
      guard let enumerator = manager.enumerator(
        at: root,
        includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey],
        options: [.skipsHiddenFiles]
      ) else { return ["files": [], "truncated": false] }
      for case let file as URL in enumerator {
        if files.count >= maxFiles {
          truncated = true
          break
        }
        let values = try file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values.isRegularFile == true else { continue }
        let relative = String(file.path.dropFirst(root.path.count + 1))
        let name = "\(root.lastPathComponent)/\(relative)"
        let destination = temporary.appendingPathComponent(name)
        try manager.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
        try manager.copyItem(at: file, to: destination)
        let mimeType = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
        files.append([
          "uri": destination.absoluteString,
          "name": name,
          "mimeType": mimeType ?? "application/octet-stream",
          "sizeBytes": values.fileSize ?? 0,
        ])
      }
      return ["files": files, "truncated": truncated]
    } catch {
      try? manager.removeItem(at: temporary)
      throw error
    }
  }

  static func annotateImage(uri: String, strokes: [[String: Any]], outputName: String) throws -> [String: Any] {
    guard let url = URL(string: uri) else { throw URLError(.badURL) }
    let data = try Data(contentsOf: url)
    guard let image = UIImage(data: data) else { throw URLError(.cannotDecodeContentData) }
    let format = UIGraphicsImageRendererFormat()
    format.opaque = false
    format.scale = 1
    let rendered = UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: image.size))
      for stroke in strokes {
        guard let rawPoints = stroke["points"] as? [[String: Any]], !rawPoints.isEmpty else { continue }
        let color = (stroke["color"] as? String).flatMap(UIColor.init(hex:)) ?? UIColor.systemRed
        let width = (stroke["width"] as? NSNumber)?.doubleValue ?? 0.006
        let path = UIBezierPath()
        path.lineWidth = max(1, image.size.width * width)
        path.lineCapStyle = .round
        path.lineJoinStyle = .round
        for (index, raw) in rawPoints.enumerated() {
          let x = (raw["x"] as? NSNumber)?.doubleValue ?? 0
          let y = (raw["y"] as? NSNumber)?.doubleValue ?? 0
          let point = CGPoint(x: image.size.width * x, y: image.size.height * y)
          if index == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        if rawPoints.count == 1 { path.addLine(to: path.currentPoint) }
        color.setStroke()
        path.stroke()
      }
    }
    guard let bytes = rendered.pngData() else { throw URLError(.cannotWriteToFile) }
    let manager = FileManager.default
    let directory = manager.temporaryDirectory.appendingPathComponent("T3Annotations", isDirectory: true)
    try manager.createDirectory(at: directory, withIntermediateDirectories: true)
    let basename = outputName.replacingOccurrences(of: #"[^\w. -]"#, with: "-", options: .regularExpression)
    let destination = directory.appendingPathComponent("\(UUID().uuidString)-\(basename).png")
    try bytes.write(to: destination)
    return ["uri": destination.absoluteString, "mimeType": "image/png", "sizeBytes": bytes.count]
  }
}

private extension UIColor {
  convenience init?(hex: String) {
    let value = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    guard value.count == 6 || value.count == 8,
      let number = UInt64(value, radix: 16)
    else { return nil }
    let red = CGFloat((number >> (value.count == 8 ? 24 : 16)) & 255) / 255
    let green = CGFloat((number >> (value.count == 8 ? 16 : 8)) & 255) / 255
    let blue = CGFloat((number >> (value.count == 8 ? 8 : 0)) & 255) / 255
    let alpha = value.count == 8 ? CGFloat(number & 255) / 255 : 1
    self.init(red: red, green: green, blue: blue, alpha: alpha)
  }
}

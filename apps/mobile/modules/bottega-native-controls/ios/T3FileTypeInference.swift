import Foundation
import UniformTypeIdentifiers

enum T3FileTypeInference {
  private static let explicitExtensionsByMimeType: [String: String] = [
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.ms-word.document.macroenabled.12": "docm",
    "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.ms-excel.sheet.macroenabled.12": "xlsm",
    "application/vnd.ms-excel": "xls",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "application/vnd.ms-powerpoint.presentation.macroenabled.12": "pptm",
    "application/vnd.ms-powerpoint": "ppt",
    "application/vnd.oasis.opendocument.text": "odt",
    "application/vnd.oasis.opendocument.spreadsheet": "ods",
    "application/vnd.oasis.opendocument.presentation": "odp",
    "application/rtf": "rtf",
    "text/rtf": "rtf",
    "application/epub+zip": "epub",
    "application/x-ipynb+json": "ipynb",
    "text/csv": "csv",
    "text/tab-separated-values": "tsv",
    "text/markdown": "md",
    "text/x-markdown": "md",
    "text/html": "html",
    "text/plain": "txt",
    "application/json": "json",
    "application/xml": "xml",
    "text/xml": "xml",
    "application/zip": "zip",
    "application/x-zip-compressed": "zip",
    "image/svg+xml": "svg",
  ]

  static func normalizedMimeType(_ raw: String?) -> String? {
    guard let raw else { return nil }
    let trimmed = raw.split(separator: ";", maxSplits: 1)[0]
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .lowercased()
    guard !trimmed.isEmpty,
      trimmed != "application/octet-stream",
      trimmed != "binary/octet-stream"
    else { return nil }
    return trimmed
  }

  static func preferredMimeType(_ candidates: String?...) -> String? {
    for candidate in candidates {
      if let normalized = normalizedMimeType(candidate) {
        return normalized
      }
    }
    return nil
  }

  static func isPlausibleExtension(_ candidate: String) -> Bool {
    guard (1...16).contains(candidate.count) else { return false }
    var hasLetter = false
    for scalar in candidate.unicodeScalars {
      let isLetter = (scalar.value >= 65 && scalar.value <= 90)
        || (scalar.value >= 97 && scalar.value <= 122)
      let isDigit = scalar.value >= 48 && scalar.value <= 57
      if !isLetter && !isDigit { return false }
      if isLetter { hasLetter = true }
    }
    return hasLetter
  }

  static func extensionFromMimeType(_ rawMimeType: String?) -> String? {
    guard let mime = normalizedMimeType(rawMimeType) else { return nil }
    if let explicit = explicitExtensionsByMimeType[mime] {
      return explicit
    }
    if let ext = UTType(mimeType: mime)?.preferredFilenameExtension,
      isPlausibleExtension(ext) {
      return ext
    }
    return nil
  }

  private static func chooseExtension(
    titleExtension: String,
    inferredExtension: String,
    detectedType: UTType?
  ) -> String {
    if let detectedType {
      if !titleExtension.isEmpty,
        let titleType = UTType(filenameExtension: titleExtension),
        titleType.conforms(to: detectedType) {
        return titleExtension
      }
      return detectedType.preferredFilenameExtension
        ?? (!titleExtension.isEmpty ? titleExtension : inferredExtension)
    }
    return !titleExtension.isEmpty ? titleExtension : inferredExtension
  }

  static func resolvedFilename(
    title: String,
    urlExtension: String,
    detectedType: UTType?,
    mimeType: String?
  ) -> String {
    let sanitizedTitle = title
      .replacingOccurrences(of: "\\", with: "/")
      .split(separator: "/")
      .last
      .map(String.init) ?? ""
    let nsFilename = sanitizedTitle as NSString
    let rawExtension = nsFilename.pathExtension
    let hasValidTitleExtension = isPlausibleExtension(rawExtension)
    let titleExtension = hasValidTitleExtension ? rawExtension : ""
    let fallbackUrlExtension = isPlausibleExtension(urlExtension) ? urlExtension : ""
    let inferredExtension =
      detectedType?.preferredFilenameExtension
      ?? extensionFromMimeType(mimeType)
      ?? fallbackUrlExtension
    let fileExtension = chooseExtension(
      titleExtension: titleExtension,
      inferredExtension: inferredExtension,
      detectedType: detectedType
    )

    let rawStem = hasValidTitleExtension ? nsFilename.deletingPathExtension : sanitizedTitle
    let trimmedStem = rawStem.trimmingCharacters(in: .whitespacesAndNewlines)
    var name = String(trimmedStem.prefix(60))
      .components(separatedBy: .controlCharacters)
      .joined(separator: "_")
    if name.allSatisfy({ $0 == "." }) { name = "" }
    while name.utf8.count > 200 { name.removeLast() }
    let baseName = name.isEmpty ? "Preview" : name
    return fileExtension.isEmpty ? baseName : "\(baseName).\(fileExtension)"
  }
}

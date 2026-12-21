import Foundation
import CoreGraphics
import UniformTypeIdentifiers

func expect(_ condition: @autoclosure () -> Bool, _ label: String) {
  precondition(condition(), label)
}

// IMG_0407: the opened sidebar pane occupies about 736/3pt. Four tabs and two
// status counters must fit inside a single capsule, including its margins.
let unfoldedPane = 736.0/3
let horizontal = T3WorkspaceStatusGeometry.dockMetrics(available: unfoldedPane-12, tabCount: 4, statusCount: 2)
expect(horizontal.extent <= unfoldedPane-12, "The capsule must stay inside the pane")
expect(!horizontal.compactStatus && horizontal.statusCount == 2, "Do not discard a status ring when both can fit")
expect(horizontal.tabSize >= 38, "All four navigation buttons retain usable targets")

let narrow = T3WorkspaceStatusGeometry.dockMetrics(available: 240, tabCount: 5, statusCount: 4)
expect(narrow.compactStatus && narrow.statusCount == 1, "Combine counters before shrinking five navigation buttons")
expect(narrow.tabSize >= 38, "Keep five navigation buttons in the compact dock")
let empty = T3WorkspaceStatusGeometry.dockMetrics(available: 280, tabCount: 5, statusCount: 0)
expect(empty.statusCount == 1, "A neutral zero count remains visible")
let emptyHidden = T3WorkspaceStatusGeometry.dockMetrics(available: 280, tabCount: 5, statusCount: 0, statusMode: "auto", showEmptyStatus: false)
expect(emptyHidden.statusCount == 0 && emptyHidden.ringSize == 0, "Empty ring hides when disabled")
let forcedHidden = T3WorkspaceStatusGeometry.dockMetrics(available: 280, tabCount: 5, statusCount: 3, statusMode: "hidden")
expect(forcedHidden.statusCount == 0 && forcedHidden.ringSize == 0, "Hidden mode removes all status rings")
let forcedCompact = T3WorkspaceStatusGeometry.dockMetrics(available: 320, tabCount: 4, statusCount: 3, statusMode: "compact")
expect(forcedCompact.compactStatus && forcedCompact.statusCount == 1, "Compact mode combines rings even with room")
let forcedExpanded = T3WorkspaceStatusGeometry.dockMetrics(available: 240, tabCount: 4, statusCount: 3, statusMode: "expanded")
expect(!forcedExpanded.compactStatus && forcedExpanded.statusCount == 3, "Expanded mode keeps separate rings")

expect(
  T3FileTypeInference.resolvedFilename(
    title: "季度报告.pdf",
    urlExtension: "pdf",
    detectedType: .pdf,
    mimeType: "application/pdf"
  ) == "季度报告.pdf",
  "Preserves localized PDF filenames"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "File",
    urlExtension: "",
    detectedType: nil,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) == "File.docx",
  "Infers .docx for extensionless Office document titles"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "文件",
    urlExtension: "",
    detectedType: nil,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; charset=utf-8"
  ) == "文件.xlsx",
  "Infers .xlsx from parameterized Office MIME types"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "Report v1.2",
    urlExtension: "",
    detectedType: nil,
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) == "Report v1.2.pptx",
  "Does not mistake a numeric version suffix for a file extension"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "Preview",
    urlExtension: "docx",
    detectedType: nil,
    mimeType: "application/octet-stream"
  ) == "Preview.docx",
  "Falls back to URL path extension when title and MIME type are generic"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "../../..",
    urlExtension: "",
    detectedType: .pdf,
    mimeType: nil
  ) == "Preview.pdf",
  "Sanitizes dot-only titles while keeping detected PDF extension"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "diagram.jpeg",
    urlExtension: "jpeg",
    detectedType: .jpeg,
    mimeType: "image/jpeg"
  ) == "diagram.jpeg",
  "Keeps conforming image extensions unchanged"
)
expect(
  T3FileTypeInference.resolvedFilename(
    title: "misnamed.jpg",
    urlExtension: "jpg",
    detectedType: .png,
    mimeType: "image/jpeg"
  ) == "misnamed.png",
  "Replaces mismatched extension with detected content type"
)

print("Native controls geometry and file-type inference: 14 assertions passed")

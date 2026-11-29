import Foundation
import CoreGraphics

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
print("Native horizontal workspace dock geometry: 6 assertions passed")

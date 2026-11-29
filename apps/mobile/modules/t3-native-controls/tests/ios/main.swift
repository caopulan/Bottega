import Foundation
import CoreGraphics

func expect(_ condition: @autoclosure () -> Bool, _ label: String) {
  precondition(condition(), label)
}

// IMG_0406: 1375 x 2000 pixels, three-pixel UIKit points. The original tab group is
// at the bottom of the right rail, below the ellipsis control (bottom ≈ 277pt).
let folded = CGRect(x: 0, y: 0, width: 1375.0/3, height: 2000.0/3)
let anchor = T3WorkspaceStatusGeometry.railAnchor(bounds: folded, edge: .right, sideInset: 22, reservedSide: 74, bottomInset: 26.7)
let vertical = T3WorkspaceStatusGeometry.dockMetrics(available: anchor.y-285, tabCount: 5, statusCount: 2)
expect(abs(anchor.y-640) < 1, "Keep the original rail's bottom anchor")
expect(abs(anchor.x+26-411) < 4, "Stay centered in the visible right rail")
expect(!vertical.compactStatus && vertical.statusCount == 2, "Both counters must fit above the five navigation icons")
expect(vertical.tabSize >= 40 && anchor.y-vertical.extent >= 285, "Keep the native back/menu group unobscured")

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
let mirrored = T3WorkspaceStatusGeometry.railAnchor(bounds: folded, edge: .left, sideInset: 22, reservedSide: 74, bottomInset: 26.7)
expect(abs(mirrored.x + anchor.x + T3WorkspaceStatusGeometry.thickness - folded.width) < 0.01, "Mirror the rail when the system changes edges")
print("Native workspace dock geometry: 10 assertions passed")

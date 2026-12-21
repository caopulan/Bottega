import Foundation
import CoreGraphics

struct T3WorkspaceDockMetrics: Equatable {
  let extent: CGFloat
  let tabSize: CGFloat
  let ringSize: CGFloat
  let compactStatus: Bool
  let statusCount: Int
}

enum T3WorkspaceStatusGeometry {
  static let thickness: CGFloat = 52
  static let padding: CGFloat = 5
  static let ringSpacing: CGFloat = 4
  static let sectionGap: CGFloat = 7

  static func dockMetrics(
    available: CGFloat,
    tabCount: Int,
    statusCount: Int,
    statusMode: String = "auto",
    showEmptyStatus: Bool = true
  ) -> T3WorkspaceDockMetrics {
    let tabs = CGFloat(max(1, tabCount))
    if statusMode == "hidden" || (statusCount == 0 && !showEmptyStatus) {
      let content = max(0, available - 2 * padding)
      let tab = min(48, max(0, content / tabs))
      let extent = min(available, tabs * tab + 2 * padding)
      return T3WorkspaceDockMetrics(extent: extent, tabSize: tab, ringSize: 0, compactStatus: false, statusCount: 0)
    }
    let groups = max(1, statusCount)
    let content = max(0, available - 2 * padding - sectionGap)
    var ring: CGFloat = 30
    let allRings = CGFloat(groups) * ring + CGFloat(groups - 1) * ringSpacing
    if content < tabs * 40 + allRings {
      ring = 26
    }
    let reducedRings = CGFloat(groups) * ring + CGFloat(groups - 1) * ringSpacing
    let compact: Bool
    if statusCount == 0 {
      compact = false
    } else if statusMode == "compact" {
      compact = true
    } else if statusMode == "expanded" {
      compact = false
      if content < tabs * 34 + reducedRings {
        ring = 22
      }
    } else {
      compact = content < tabs * 38 + reducedRings
    }
    let visibleGroups = compact ? 1 : groups
    let statusExtent = CGFloat(visibleGroups) * ring + CGFloat(visibleGroups - 1) * ringSpacing
    let tab = min(48, max(0, (content - statusExtent) / tabs))
    let extent = min(available, tabs * tab + statusExtent + sectionGap + 2 * padding)
    return T3WorkspaceDockMetrics(extent: extent, tabSize: tab, ringSize: ring, compactStatus: compact, statusCount: visibleGroups)
  }

}

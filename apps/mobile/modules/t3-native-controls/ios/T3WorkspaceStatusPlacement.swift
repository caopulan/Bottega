import Foundation
import CoreGraphics

enum T3WorkspaceStatusEdge: String {
  case left, right, bottom
}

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

  static func dockMetrics(available: CGFloat, tabCount: Int, statusCount: Int) -> T3WorkspaceDockMetrics {
    let tabs = CGFloat(max(1, tabCount))
    let groups = max(1, statusCount)
    let content = max(0, available - 2 * padding - sectionGap)
    var ring: CGFloat = 30
    let allRings = CGFloat(groups) * ring + CGFloat(groups - 1) * ringSpacing
    if content < tabs * 40 + allRings {
      ring = 26
    }
    let reducedRings = CGFloat(groups) * ring + CGFloat(groups-1) * ringSpacing
    let compact = content < tabs * 38 + reducedRings
    let visibleGroups = compact ? 1 : groups
    let statusExtent = CGFloat(visibleGroups) * ring + CGFloat(visibleGroups - 1) * ringSpacing
    let tab = min(48, max(0, (content-statusExtent)/tabs))
    let extent = min(available, tabs*tab+statusExtent+sectionGap+2*padding)
    return T3WorkspaceDockMetrics(extent: extent, tabSize: tab, ringSize: ring, compactStatus: compact, statusCount: visibleGroups)
  }

  /// The public UIKit bar layout region keeps the original bottom/edge anchor. The enlarged
  /// dock uses precisely that anchor and expands upward on a vertical rail.
  static func railAnchor(bounds: CGRect, edge: T3WorkspaceStatusEdge, sideInset: CGFloat, reservedSide: CGFloat, bottomInset: CGFloat) -> CGPoint {
    let maxPadding = max(16, reservedSide - thickness - 2)
    let padding = min(max(8, sideInset), maxPadding)
    let x = edge == .left ? bounds.minX + padding : bounds.maxX - padding - thickness
    return CGPoint(x: x, y: bounds.maxY - max(16, bottomInset))
  }
}

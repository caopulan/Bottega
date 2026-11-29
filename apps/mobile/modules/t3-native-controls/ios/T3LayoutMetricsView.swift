import ExpoModulesCore
import UIKit

/// Reports geometry in the observing view's coordinate space, including system
/// reservations that safe-area rectangles cannot represent, such as the fold.
final class T3LayoutMetricsView: ExpoView {
  let onMetricsChange = EventDispatcher()
  private var lastMetrics: NSDictionary?
  private var hasHinge: Bool? = false
  var observeWorkspaceBar = false { didSet { if observeWorkspaceBar != oldValue { publishMetrics(); scheduleBarMetrics() } } }
  var workspaceTabLabels: [String] = [] { didSet { if workspaceTabLabels != oldValue { publishMetrics(); scheduleBarMetrics() } } }
  private var barUpdateScheduled = false
  private var barMeasurementReady = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    registerForTraitChanges([UITraitHorizontalSizeClass.self, UITraitVerticalSizeClass.self]) { (view: T3LayoutMetricsView, _: UITraitCollection) in
      view.publishMetrics()
      view.scheduleBarMetrics()
    }
    // The hinge and vertical-bar APIs ship in the iOS 27.1 SDK, whose UIKit is 9127.0.85.
    // Xcode 27.0 has Swift 6.4 but the 27.0 SDK (UIKit 9127.0.84), so gate on the SDK.
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      hasHinge = nil
      addInteraction(UIHingeInteraction { [weak self] _, update in
        guard let self, self.window != nil else { return }
        // Capability survives temporary detachment and does not follow the hinge angle.
        let hasHinge = self.hasHinge == true || update.hinge != nil
        guard self.hasHinge != hasHinge else { return }
        self.hasHinge = hasHinge
        self.publishMetrics()
      })
      registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (view: T3LayoutMetricsView, _: UITraitCollection) in
        view.publishMetrics()
        view.scheduleBarMetrics()
      }
    }
    #endif
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    lastMetrics = nil
    assumeNoHingeIfSilent()
    publishMetrics()
    scheduleBarMetrics()
  }

  /// UIKit only sends hinge updates on devices that have a hinge. Without this,
  /// an ordinary iPhone never publishes and the navigator never attaches.
  private func assumeNoHingeIfSilent() {
    guard window != nil, hasHinge == nil else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
      guard let self, self.window != nil, self.hasHinge == nil else { return }
      self.hasHinge = false
      self.publishMetrics()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    publishMetrics()
    scheduleBarMetrics()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    publishMetrics()
    scheduleBarMetrics()
  }

  // UIKit lays out the tab controls after the JS host's geometry changes. Read again after its
  // layout pass and the brief native transition rather than polling during idle.
  private func scheduleBarMetrics() {
    guard observeWorkspaceBar, window != nil, !barUpdateScheduled else { return }
    barUpdateScheduled = true
    barMeasurementReady = false
    DispatchQueue.main.async { [weak self] in self?.publishMetrics() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
      guard let self else { return }
      self.barUpdateScheduled = false
      self.barMeasurementReady = true
      if self.observeWorkspaceBar { self.publishMetrics() }
    }
  }

  private func visibleViews<T: UIView>(of type: T.Type, in view: UIView) -> [T] {
    guard !view.isHidden, view.alpha > 0.01 else { return [] }
    if let match = view as? T { return [match] }
    return view.subviews.flatMap { visibleViews(of: type, in: $0) }
  }

  private func visibleControlFrame(in bar: UIView, rail: Bool) -> CGRect? {
    func controlFrames(in view: UIView) -> [CGRect] {
      guard !view.isHidden, view.alpha > 0.01 else { return [] }
      if view is UIControl, view.bounds.width >= 16, view.bounds.height >= 16 {
        let frame = convert(view.bounds, from: view)
        if (rail ? frame.height : frame.width) <= 150, !frame.intersection(bounds).isEmpty {
          return [frame]
        }
      }
      return view.subviews.flatMap { controlFrames(in: $0) }
    }
    let controls = controlFrames(in: bar)
    let frame = controls.reduce(CGRect.null) { $0.union($1) }
    if !frame.isNull, !frame.isEmpty { return frame.intersection(bounds) }
    let fallback = convert(bar.bounds, from: bar).intersection(bounds)
    return fallback.isNull || fallback.isEmpty ? nil : fallback
  }

  private func workspaceBarMetrics(in window: UIWindow, rail: Bool) -> [String: Any]? {
    let bars = visibleViews(of: UITabBar.self, in: window).filter { ($0.items?.count ?? 0) > 0 }
    let frames = bars.compactMap { visibleControlFrame(in: $0, rail: rail) }
    let measuredTabBar = frames.max(by: { $0.width * $0.height < $1.width * $1.height })
    // Some system rail configurations host the item controls outside UITabBar's subtree.
    // Match the accessibility labels supplied by Tabs.Screen, only on the bar edge.
    let labelledControls = visibleViews(of: UIControl.self, in: window).filter { control in
      guard let label = control.accessibilityLabel, workspaceTabLabels.contains(label) else { return false }
      return control.bounds.width >= 16 && control.bounds.height >= 16
    }.map { convert($0.bounds, from: $0).intersection(bounds) }.filter { frame in
      guard !frame.isEmpty, !frame.isNull, frame.width <= 150, frame.height <= 150 else { return false }
      if rail { return frame.midX < bounds.width * 0.25 || frame.midX > bounds.width * 0.75 }
      return frame.midY > bounds.height * 0.65
    }
    let labelledFrame = labelledControls.count >= max(2, workspaceTabLabels.count)
      ? labelledControls.reduce(CGRect.null) { $0.union($1) } : nil
    let measuredItems = measuredTabBar.flatMap { frame -> CGRect? in
      let extent = rail ? frame.height / bounds.height : frame.width / bounds.width
      return extent < 0.92 ? frame : nil
    }
    guard let frame = measuredItems ?? labelledFrame ?? measuredTabBar else { return nil }
    func rect(_ frame: CGRect) -> [String: CGFloat] {
      ["x": frame.minX, "y": frame.minY, "width": frame.width, "height": frame.height]
    }
    let occupied = visibleViews(of: UIToolbar.self, in: window).flatMap { toolbar in
      visibleViews(of: UIControl.self, in: toolbar).map { convert($0.bounds, from: $0).intersection(bounds) }
    }.filter { !$0.isEmpty && !$0.isNull }.map(rect)
    return ["tabBar": rect(frame), "occupied": occupied]
  }

  private func publishMetrics() {
    guard let window, bounds.width > 0, bounds.height > 0, let hasHinge else { return }
    if hasHinge {
      T3WorkspaceOrientationSubscriber.allowHingeOrientations(in: window)
    }
    var verticalBarEdge = "none"
    var regions: [[String: Any]] = []
    var bottomBarInset: CGFloat?
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      let rtl = effectiveUserInterfaceLayoutDirection == .rightToLeft
      switch traitCollection.verticalBarEdge {
      case .leading: verticalBarEdge = rtl ? "right" : "left"
      case .trailing: verticalBarEdge = rtl ? "left" : "right"
      default: break
      }
      // Where UIKit floats a bar as tall as the app's bottom controls, level with its tab bar.
      bottomBarInset = edgeInsets(for: .bar(onEdge: UIRectEdge.bottom, extent: 48)).bottom
      for kind in [UIView.ReservedRegion.Kind.division, .occlusion] {
        for region in reservedRegions(kind: kind) where region.isActive {
          let frame = region.frame.intersection(bounds)
          guard !frame.isNull, !frame.isEmpty else { continue }
          regions.append([
            "kind": kind == .division ? "division" : "occlusion",
            "x": frame.minX, "y": frame.minY,
            "width": frame.width, "height": frame.height,
          ])
        }
      }
    }
    #endif
    var metrics: [String: Any] = [
      "width": bounds.width, "height": bounds.height,
      "hasHinge": hasHinge,
      "horizontalSizeClass": traitCollection.horizontalSizeClass == .regular ? "regular" : "compact",
      "verticalBarEdge": verticalBarEdge,
      "safeArea": [
        "top": safeAreaInsets.top, "bottom": safeAreaInsets.bottom,
        "left": safeAreaInsets.left, "right": safeAreaInsets.right,
      ],
      "reservedRegions": regions,
    ]
    metrics["bottomBarInset"] = bottomBarInset
    if observeWorkspaceBar {
      metrics["workspaceBar"] = workspaceBarMetrics(in: window, rail: verticalBarEdge != "none")
      metrics["workspaceBarReady"] = barMeasurementReady
    }
    let next = metrics as NSDictionary
    guard lastMetrics?.isEqual(next) != true else { return }
    lastMetrics = next
    onMetricsChange(metrics)
  }
}

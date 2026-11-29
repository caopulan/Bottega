import ExpoModulesCore
import UIKit

private struct WorkspaceStatusItem: Codable, Equatable {
  let id: String
  let title: String
  let subtitle: String?
}

private struct WorkspaceStatusGroup: Codable, Equatable {
  let kind: String
  let label: String
  let items: [WorkspaceStatusItem]
}

private final class WorkspaceStatusRingButton: UIButton {
  private let track = CAShapeLayer()
  private let beam = CAShapeLayer()
  private let highlight = CAShapeLayer()
  private let spinner = CALayer()
  private let ringColor: UIColor
  private let animated: Bool

  init(count: Int, color: UIColor, label: String, menu: UIMenu?, animated: Bool) {
    self.ringColor = color
    self.animated = animated
    super.init(frame: .zero)
    backgroundColor = color.withAlphaComponent(0.08)
    setTitle(String(count), for: .normal)
    setTitleColor(color, for: .normal)
    titleLabel?.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
    titleLabel?.adjustsFontSizeToFitWidth = true
    titleLabel?.minimumScaleFactor = 0.6
    accessibilityLabel = label
    self.menu = menu
    showsMenuAsPrimaryAction = menu != nil
    for ring in [track, beam, highlight] {
      ring.fillColor = UIColor.clear.cgColor
      ring.lineWidth = 1.8
      ring.lineCap = .round
    }
    track.strokeColor = color.withAlphaComponent(animated ? 0.4 : 0.8).cgColor
    beam.strokeColor = color.cgColor
    beam.strokeEnd = 0.19
    highlight.strokeColor = UIColor.white.withAlphaComponent(0.9).cgColor
    highlight.strokeStart = 0.5
    highlight.strokeEnd = 0.57
    layer.insertSublayer(track, at: 0)
    spinner.addSublayer(beam)
    spinner.addSublayer(highlight)
    if animated { layer.insertSublayer(spinner, above: track) }
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func layoutSubviews() {
    super.layoutSubviews()
    let size = min(bounds.width, bounds.height)
    layer.cornerRadius = size / 2
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    let path = UIBezierPath(ovalIn: bounds.insetBy(dx: 1, dy: 1)).cgPath
    track.frame = bounds
    track.path = path
    spinner.frame = bounds
    beam.frame = spinner.bounds
    highlight.frame = spinner.bounds
    beam.path = path
    highlight.path = path
    CATransaction.commit()
    if animated, !UIAccessibility.isReduceMotionEnabled, spinner.animation(forKey: "flow") == nil {
      let rotation = CABasicAnimation(keyPath: "transform.rotation.z")
      rotation.fromValue = 0
      rotation.toValue = 2 * Double.pi
      rotation.duration = 1.8
      rotation.repeatCount = .infinity
      rotation.timingFunction = CAMediaTimingFunction(name: .linear)
      spinner.add(rotation, forKey: "flow")
    }
  }
}

/// One glass navigation surface contains both the session counters and the existing tab actions.
/// In window mode it attaches at UIKit's rail edge, outside the React content safe area.
final class T3WorkspaceDockView: ExpoView {
  let onSelectionChange = EventDispatcher()
  let onSessionSelect = EventDispatcher()
  let onCompose = EventDispatcher()
  var tabs: [String] = [] { didSet { if tabs != oldValue { invalidate() } } }
  var tabLabels: [String] = [] { didSet { if tabLabels != oldValue { invalidate() } } }
  var selectedTab = "threads" { didSet { if selectedTab != oldValue { invalidate() } } }
  var selectedColor = UIColor.systemBlue { didSet { invalidate() } }
  var appearance = "light" { didSet { capsule.overrideUserInterfaceStyle = appearance == "dark" ? .dark : .light; invalidate() } }
  var showsCompose = false { didSet { if showsCompose != oldValue { schedule() } } }
  var reservesCompose = false { didSet { if reservesCompose != oldValue { schedule() } } }
  var windowMode = false { didSet { if windowMode != oldValue { schedule() } } }
  var preferredEdge = "none" { didSet { if preferredEdge != oldValue { schedule() } } }
  var serializedGroups = "[]" { didSet { if serializedGroups != oldValue { updateGroups() } } }
  var emptyLabel = "" { didSet { if emptyLabel != oldValue { invalidate() } } }
  var composeLabel = "" { didSet { composeButton.accessibilityLabel = composeLabel } }
  var layoutKey = "" { didSet { if layoutKey != oldValue { schedule() } } }
  private var groups: [WorkspaceStatusGroup] = []
  private let capsule: UIVisualEffectView
  private let composeButton = UIButton(type: .system)
  private var renderedMetrics: T3WorkspaceDockMetrics?
  private var renderedVertical = false
  private var scheduled = false
  private var notificationTokens: [NSObjectProtocol] = []
  private weak var reservedController: UIViewController?
  private var reservedBaseInsets: UIEdgeInsets?
  private var ownedSideInset: CGFloat = 0
  private var reservedEdge: T3WorkspaceStatusEdge?
  private var reportedDock: String?

  required init(appContext: AppContext? = nil) {
    if #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: .regular)
      glass.isInteractive = true
      capsule = UIVisualEffectView(effect: glass)
      capsule.cornerConfiguration = .capsule()
    } else {
      capsule = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
    }
    super.init(appContext: appContext)
    capsule.accessibilityIdentifier = "workspace-integrated-navigation-dock"
    capsule.isAccessibilityElement = false
    capsule.clipsToBounds = true
    capsule.contentView.backgroundColor = UIColor.systemBackground.withAlphaComponent(0.18)
    var configuration: UIButton.Configuration
    if #available(iOS 26.0, *) { configuration = .glass() }
    else { configuration = .gray() }
    configuration.cornerStyle = .capsule
    configuration.baseForegroundColor = .label
    configuration.image = UIImage(systemName: "square.and.pencil", withConfiguration: UIImage.SymbolConfiguration(pointSize: 23, weight: .medium))
    composeButton.configuration = configuration
    composeButton.addAction(UIAction { [weak self] _ in self?.onCompose() }, for: .touchUpInside)
    registerForTraitChanges([UITraitHorizontalSizeClass.self, UITraitVerticalSizeClass.self]) { (view: T3WorkspaceDockView, _: UITraitCollection) in view.schedule() }
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (view: T3WorkspaceDockView, _: UITraitCollection) in view.schedule() }
    }
    #endif
    for name in [UIApplication.didBecomeActiveNotification, UIDevice.orientationDidChangeNotification, UIAccessibility.reduceMotionStatusDidChangeNotification] {
      notificationTokens.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.invalidate() })
    }
  }

  deinit {
    notificationTokens.forEach { NotificationCenter.default.removeObserver($0) }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { detach(); return }
    schedule()
  }
  override func layoutSubviews() { super.layoutSubviews(); schedule() }
  override func safeAreaInsetsDidChange() { super.safeAreaInsetsDidChange(); schedule() }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if windowMode { return nil }
    if showsCompose, let target = composeButton.hitTest(composeButton.convert(point, from: self), with: event) { return target }
    return capsule.hitTest(capsule.convert(point, from: self), with: event)
  }

  private func updateGroups() {
    guard let next = try? JSONDecoder().decode([WorkspaceStatusGroup].self, from: Data(serializedGroups.utf8)), next != groups else { return }
    groups = next
    invalidate()
  }
  private func invalidate() { renderedMetrics = nil; schedule() }
  private func schedule() {
    guard window != nil else { detach(); return }
    if scheduled { return }
    scheduled = true
    DispatchQueue.main.async { [weak self] in self?.layoutDock() }
    // The rail and safe area settle just after the native split/tab transition.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
      guard let self else { return }
      self.scheduled = false
      self.layoutDock()
    }
  }

  private func detach() {
    capsule.removeFromSuperview()
    composeButton.removeFromSuperview()
    restoreReservation()
  }

  private func edge(in window: UIWindow) -> T3WorkspaceStatusEdge {
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      let rtl = window.effectiveUserInterfaceLayoutDirection == .rightToLeft
      for traits in [window.rootViewController?.traitCollection, Optional(traitCollection), Optional(window.traitCollection)].compactMap({ $0 }) {
        switch traits.verticalBarEdge {
        case .leading: return rtl ? .right : .left
        case .trailing: return rtl ? .left : .right
        default: break
        }
      }
    }
    #endif
    return preferredEdge == "left" ? .left : preferredEdge == "right" ? .right : .bottom
  }

  private func safeInsets(in window: UIWindow) -> UIEdgeInsets {
    let root = window.rootViewController?.viewIfLoaded?.safeAreaInsets ?? .zero
    return UIEdgeInsets(top: max(root.top, window.safeAreaInsets.top), left: max(root.left, window.safeAreaInsets.left), bottom: max(root.bottom, window.safeAreaInsets.bottom), right: max(root.right, window.safeAreaInsets.right))
  }

  private func systemBarInsets(in view: UIView, edge: T3WorkspaceStatusEdge) -> (side: CGFloat, bottom: CGFloat) {
    var side: CGFloat = 16
    var bottom = max(8, view.safeAreaInsets.bottom)
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      let rectEdge: UIRectEdge = edge == .left ? .left : .right
      let insets = view.edgeInsets(for: .bar(onEdge: rectEdge, extent: T3WorkspaceStatusGeometry.thickness))
      side = edge == .left ? insets.left : insets.right
      bottom = max(8, view.edgeInsets(for: .bar(onEdge: UIRectEdge.bottom, extent: T3WorkspaceStatusGeometry.thickness)).bottom)
    }
    #endif
    return (side, bottom)
  }

  private func controlFrames(in view: UIView, window: UIWindow) -> [CGRect] {
    guard !view.isHidden, view.alpha > 0.01, view !== capsule, view !== composeButton else { return [] }
    if view is UIControl, view.bounds.width >= 16, view.bounds.height >= 16 {
      let frame = window.convert(view.bounds, from: view).intersection(window.bounds)
      if !frame.isNull, !frame.isEmpty, frame.width <= 150, frame.height <= 150 { return [frame] }
    }
    return view.subviews.flatMap { controlFrames(in: $0, window: window) }
  }

  private func restoreReservation() {
    if let controller = reservedController, let base = reservedBaseInsets { controller.additionalSafeAreaInsets = base }
    reservedController = nil
    reservedBaseInsets = nil
    reservedEdge = nil
    ownedSideInset = 0
  }

  private func reserveRail(in window: UIWindow, edge: T3WorkspaceStatusEdge, frame: CGRect) {
    guard let controller = window.rootViewController else { return }
    if reservedController !== controller || reservedEdge != edge {
      restoreReservation()
      reservedController = controller
      reservedBaseInsets = controller.additionalSafeAreaInsets
      reservedEdge = edge
    }
    guard let base = reservedBaseInsets else { return }
    let actual = edge == .left ? controller.view.safeAreaInsets.left : controller.view.safeAreaInsets.right
    let desired = edge == .left ? frame.maxX + 5 - window.bounds.minX : window.bounds.maxX - frame.minX + 5
    let amount = max(0, desired - max(0, actual - ownedSideInset))
    if abs(amount-ownedSideInset) < 0.5 { return }
    ownedSideInset = amount
    var next = base
    if edge == .left { next.left += amount } else { next.right += amount }
    controller.additionalSafeAreaInsets = next
  }

  private func layoutDock() {
    guard let window, !isHidden, !tabs.isEmpty else { detach(); return }
    if windowMode, let presented = window.rootViewController?.presentedViewController,
       let view = presented.viewIfLoaded, view.window === window, !isDescendant(of: view), !presented.isBeingDismissed {
      detach(); return
    }
    let thickness = T3WorkspaceStatusGeometry.thickness
    let edge = windowMode ? edge(in: window) : .bottom
    let host: UIView = windowMode ? window : self
    if capsule.superview !== host { capsule.removeFromSuperview(); host.addSubview(capsule) }
    var frame: CGRect
    var metrics: T3WorkspaceDockMetrics
    if edge != .bottom {
      let safe = safeInsets(in: window)
      let insets = systemBarInsets(in: window, edge: edge)
      let anchor = T3WorkspaceStatusGeometry.railAnchor(bounds: window.bounds, edge: edge, sideInset: insets.side, reservedSide: max(0, (edge == .left ? safe.left : safe.right) - ownedSideInset), bottomInset: insets.bottom)
      let rail = CGRect(x: anchor.x, y: window.bounds.minY, width: thickness, height: window.bounds.height)
      // The existing navigation items occupy the bottom of the rail; grow upward, stopping
      // below the separate native back/menu/compose controls.
      let top = controlFrames(in: window, window: window).filter { rail.minX <= $0.midX && $0.midX <= rail.maxX && $0.maxY < anchor.y - CGFloat(tabs.count) * 38 }.map(\.maxY).max() ?? safe.top
      let minimum = CGFloat(tabs.count) * 34 + 44
      let available = max(min(anchor.y-safe.top, minimum), anchor.y - max(safe.top, top + 8))
      metrics = T3WorkspaceStatusGeometry.dockMetrics(available: available, tabCount: tabs.count, statusCount: groups.count)
      frame = CGRect(x: anchor.x, y: anchor.y-metrics.extent, width: thickness, height: metrics.extent)
      reserveRail(in: window, edge: edge, frame: frame)
    } else {
      restoreReservation()
      let safe = windowMode ? safeInsets(in: window) : safeAreaInsets
      let bottom = systemBarInsets(in: host, edge: .bottom).bottom
      let y = host.bounds.maxY - max(8, bottom) - thickness
      let composeSpace: CGFloat = !windowMode && reservesCompose ? 62 : 0
      var left = host.bounds.minX + max(6, safe.left)
      var right = host.bounds.maxX - max(6, safe.right) - composeSpace
      if windowMode {
        let band = CGRect(x: left, y: y, width: max(0, right-left), height: thickness)
        let blockers = controlFrames(in: window, window: window).filter { $0.intersects(band) }.sorted { $0.minX < $1.minX }
        var segments: [(CGFloat,CGFloat)] = []
        var cursor = left
        for blocker in blockers {
          if blocker.minX > cursor { segments.append((cursor, blocker.minX-5)) }
          cursor = max(cursor, blocker.maxX+5)
        }
        if cursor < right { segments.append((cursor,right)) }
        if let free = segments.max(by: { $0.1-$0.0 < $1.1-$1.0 }), free.1-free.0 >= CGFloat(tabs.count)*34+38 { left=free.0; right=free.1 }
      }
      metrics = T3WorkspaceStatusGeometry.dockMetrics(available: max(0,right-left), tabCount: tabs.count, statusCount: groups.count)
      frame = CGRect(x: left + max(0,(right-left-metrics.extent)/2), y: y, width: metrics.extent, height: thickness)
    }
    capsule.frame = frame
    capsule.layer.cornerRadius = thickness / 2
    host.bringSubviewToFront(capsule)
    let vertical = edge != .bottom
    if renderedMetrics != metrics || renderedVertical != vertical { render(metrics, vertical: vertical) }
    if ProcessInfo.processInfo.environment["T3_WORKSPACE_DOCK_DIAGNOSTICS"] == "1" {
      let counts = groups.map { "\($0.kind)=\($0.items.count)" }.joined(separator: ",")
      let report = "[workspace-dock] mode=\(windowMode ? "window" : "inline") edge=\(edge.rawValue) host=\(Int(host.bounds.width.rounded()))x\(Int(host.bounds.height.rounded())) frame=\(Int(frame.minX.rounded())),\(Int(frame.minY.rounded())),\(Int(frame.width.rounded())),\(Int(frame.height.rounded())) tabs=\(tabs.count) status=\(counts.isEmpty ? "0" : counts) compact=\(metrics.compactStatus) controls=\(capsule.contentView.subviews.count)"
      if report != reportedDock { reportedDock = report; print(report) }
    }
    if !windowMode && showsCompose {
      if composeButton.superview !== self { addSubview(composeButton) }
      composeButton.frame = CGRect(x: frame.maxX+8, y: frame.midY-25, width: 50, height: 50)
      composeButton.isHidden = false
    } else { composeButton.removeFromSuperview() }
  }

  private func color(for kind: String) -> UIColor {
    switch kind {
    case "working": return .systemBlue
    case "attention": return .systemOrange
    case "failed": return .systemRed
    case "done": return .systemGreen
    default: return .secondaryLabel
    }
  }
  private func actions(for group: WorkspaceStatusGroup) -> [UIMenuElement] {
    group.items.map { item in UIAction(title: item.title, subtitle: item.subtitle) { [weak self] _ in self?.onSessionSelect(["id": item.id]) } }
  }
  private func tabIcon(_ tab: String, selected: Bool) -> UIImage? {
    let iconBundle = Bundle(for: Self.self).url(forResource: "T3NativeControlIcons", withExtension: "bundle").flatMap(Bundle.init(url:))
    if tab == "pullRequests" || tab == "issues" {
      guard let image = UIImage(named: tab == "pullRequests" ? "pull-request" : "issue", in: iconBundle, compatibleWith: nil) else { return nil }
      let canvas = CGSize(width: 26, height: 26)
      let scale = min(24/image.size.width, 24/image.size.height)
      let size = CGSize(width: image.size.width*scale, height: image.size.height*scale)
      return UIGraphicsImageRenderer(size: canvas).image { _ in image.draw(in: CGRect(x: (canvas.width-size.width)/2, y: (canvas.height-size.height)/2, width: size.width, height: size.height)) }.withRenderingMode(.alwaysTemplate)
    }
    let symbols = ["threads": selected ? "text.bubble.fill" : "text.bubble", "bots":"text.bubble", "workflows":"point.3.connected.trianglepath.dotted", "usage":"chart.bar.xaxis", "settings":"gearshape"]
    return UIImage(systemName: symbols[tab] ?? "circle", withConfiguration: UIImage.SymbolConfiguration(pointSize: 24, weight: .medium))
  }

  private func render(_ metrics: T3WorkspaceDockMetrics, vertical: Bool) {
    renderedMetrics = metrics
    renderedVertical = vertical
    capsule.contentView.subviews.forEach { $0.removeFromSuperview() }
    let thickness = T3WorkspaceStatusGeometry.thickness
    let ringSize = metrics.ringSize
    let rings: [WorkspaceStatusRingButton]
    if groups.isEmpty {
      rings = [WorkspaceStatusRingButton(count: 0, color: .secondaryLabel, label: emptyLabel, menu: nil, animated: false)]
    } else if metrics.compactStatus {
      let count = groups.reduce(0) { $0 + $1.items.count }
      let label = groups.map { "\($0.label), \($0.items.count)" }.joined(separator: ", ")
      let priority = ["attention", "failed", "working", "done"].first { kind in groups.contains { $0.kind == kind } } ?? "working"
      let menu = UIMenu(children: groups.map { UIMenu(title: "\($0.label) (\($0.items.count))", children: actions(for: $0)) })
      rings = [WorkspaceStatusRingButton(count: count, color: color(for: priority), label: label, menu: menu, animated: true)]
    } else {
      rings = groups.map { group in WorkspaceStatusRingButton(count: group.items.count, color: color(for: group.kind), label: "\(group.label), \(group.items.count)", menu: UIMenu(title: group.label, children: actions(for: group)), animated: true) }
    }
    var cursor = T3WorkspaceStatusGeometry.padding
    for ring in rings {
      ring.frame = CGRect(x: vertical ? (thickness-ringSize)/2 : cursor, y: vertical ? cursor : (thickness-ringSize)/2, width: ringSize, height: ringSize)
      capsule.contentView.addSubview(ring)
      cursor += ringSize + T3WorkspaceStatusGeometry.ringSpacing
    }
    cursor += T3WorkspaceStatusGeometry.sectionGap - T3WorkspaceStatusGeometry.ringSpacing
    for (index, tab) in tabs.enumerated() {
      let selected = tab == selectedTab
      let button = UIButton(type: .system)
      button.accessibilityIdentifier = "workspace-tab-\(tab)"
      button.accessibilityLabel = index < tabLabels.count ? tabLabels[index] : tab
      button.accessibilityTraits = selected ? [.button, .selected] : .button
      button.tintColor = selected ? selectedColor : .label
      button.setImage(tabIcon(tab, selected: selected), for: .normal)
      button.imageView?.contentMode = .scaleAspectFit
      button.imageView?.clipsToBounds = true
      button.imageEdgeInsets = UIEdgeInsets(top: 10, left: 8, bottom: 10, right: 8)
      button.backgroundColor = selected ? UIColor.systemFill : .clear
      button.frame = CGRect(x: vertical ? 3 : cursor, y: vertical ? cursor : 3, width: vertical ? thickness-6 : metrics.tabSize, height: vertical ? metrics.tabSize : thickness-6)
      button.layer.cornerRadius = min(button.frame.width, button.frame.height)/2
      button.addAction(UIAction { [weak self] _ in self?.onSelectionChange(["tab": tab]) }, for: .touchUpInside)
      capsule.contentView.addSubview(button)
      cursor += metrics.tabSize
    }
  }
}

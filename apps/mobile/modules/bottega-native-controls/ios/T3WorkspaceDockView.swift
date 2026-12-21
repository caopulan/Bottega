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
/// Only the horizontal workspace dock uses a custom view; UIKit owns its vertical rail.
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
  var serializedGroups = "[]" { didSet { if serializedGroups != oldValue { updateGroups() } } }
  var statusDisplayMode = "auto" { didSet { if statusDisplayMode != oldValue { invalidate() } } }
  var showEmptyStatusRing = true { didSet { if showEmptyStatusRing != oldValue { invalidate() } } }
  var statusRingFlow = true { didSet { if statusRingFlow != oldValue { invalidate() } } }
  var emptyLabel = "" { didSet { if emptyLabel != oldValue { invalidate() } } }
  var composeLabel = "" { didSet { composeButton.accessibilityLabel = composeLabel } }
  var layoutKey = "" { didSet { if layoutKey != oldValue { schedule() } } }
  private var groups: [WorkspaceStatusGroup] = []
  private let capsule: UIVisualEffectView
  private let composeButton = UIButton(type: .system)
  private var renderedMetrics: T3WorkspaceDockMetrics?
  private var scheduled = false
  private var notificationTokens: [NSObjectProtocol] = []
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
    if #available(iOS 26.0, *) { configuration = .glass() } else { configuration = .gray() }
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
    if showsCompose, composeButton.frame.contains(point), let target = composeButton.hitTest(composeButton.convert(point, from: self), with: event) { return target }
    guard capsule.frame.contains(point) else { return nil }
    // Only the actual controls receive touches, never the empty glass or the full-height host.
    for control in capsule.contentView.subviews.reversed() {
      if let target = control.hitTest(control.convert(point, from: self), with: event) { return target }
    }
    return nil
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
  }

  private func bottomInset() -> CGFloat {
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      return max(8, edgeInsets(for: .bar(onEdge: UIRectEdge.bottom, extent: T3WorkspaceStatusGeometry.thickness)).bottom)
    }
    #endif
    return max(8, safeAreaInsets.bottom)
  }

  private func layoutDock() {
    guard window != nil, !isHidden, !tabs.isEmpty, bounds.width > 0 else { detach(); return }
    let thickness = T3WorkspaceStatusGeometry.thickness
    if capsule.superview !== self { capsule.removeFromSuperview(); addSubview(capsule) }
    let y = bounds.maxY - bottomInset() - thickness
    let composeSpace: CGFloat = reservesCompose ? 62 : 0
    let left = bounds.minX + max(6, safeAreaInsets.left)
    let right = bounds.maxX - max(6, safeAreaInsets.right) - composeSpace
    let metrics = T3WorkspaceStatusGeometry.dockMetrics(
      available: max(0, right - left),
      tabCount: tabs.count,
      statusCount: groups.count,
      statusMode: statusDisplayMode,
      showEmptyStatus: showEmptyStatusRing
    )
    let frame = CGRect(x: left + max(0, (right - left - metrics.extent) / 2), y: y, width: metrics.extent, height: thickness)
    capsule.frame = frame
    capsule.layer.cornerRadius = thickness / 2
    bringSubviewToFront(capsule)
    if renderedMetrics != metrics { render(metrics) }
    if ProcessInfo.processInfo.environment["BOTTEGA_WORKSPACE_DOCK_DIAGNOSTICS"] == "1" {
      let counts = groups.map { "\($0.kind)=\($0.items.count)" }.joined(separator: ",")
      let report = "[workspace-dock] mode=inline edge=bottom host=\(Int(bounds.width.rounded()))x\(Int(bounds.height.rounded())) frame=\(Int(frame.minX.rounded())),\(Int(frame.minY.rounded())),\(Int(frame.width.rounded())),\(Int(frame.height.rounded())) tabs=\(tabs.count) status=\(counts.isEmpty ? "0" : counts) compact=\(metrics.compactStatus) controls=\(capsule.contentView.subviews.count)"
      if report != reportedDock { reportedDock = report; print(report) }
    }
    if showsCompose {
      if composeButton.superview !== self { addSubview(composeButton) }
      composeButton.frame = CGRect(x: frame.maxX + 8, y: frame.midY - 25, width: 50, height: 50)
      composeButton.isHidden = false
    } else { composeButton.removeFromSuperview() }
  }

  private func color(for kind: String) -> UIColor {
    switch kind {
    case "working": return .systemBlue
    case "waiting": return .secondaryLabel
    case "attention": return .systemOrange
    case "failed": return .systemRed
    case "done": return .systemGreen
    default: return .secondaryLabel
    }
  }
  private func statusHasFlow(_ kind: String) -> Bool {
    kind != "working" && kind != "waiting"
  }
  private func actions(for group: WorkspaceStatusGroup) -> [UIMenuElement] {
    group.items.map { item in UIAction(title: item.title, subtitle: item.subtitle) { [weak self] _ in self?.onSessionSelect(["id": item.id]) } }
  }
  private func tabIcon(_ tab: String, selected: Bool) -> UIImage? {
    let iconBundle = Bundle(for: Self.self).url(forResource: "T3NativeControlIcons", withExtension: "bundle").flatMap(Bundle.init(url:))
    if tab == "pullRequests" || tab == "issues" {
      guard let image = UIImage(named: tab == "pullRequests" ? "pull-request" : "issue", in: iconBundle, compatibleWith: nil) else { return nil }
      let canvas = CGSize(width: 26, height: 26)
      let scale = min(24 / image.size.width, 24 / image.size.height)
      let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
      return UIGraphicsImageRenderer(size: canvas).image { _ in image.draw(in: CGRect(x: (canvas.width - size.width) / 2, y: (canvas.height - size.height) / 2, width: size.width, height: size.height)) }.withRenderingMode(.alwaysTemplate)
    }
    let symbols = ["threads": selected ? "text.bubble.fill" : "text.bubble", "bots": "text.bubble", "workflows": "point.3.connected.trianglepath.dotted", "usage": "chart.bar.xaxis", "settings": "gearshape"]
    return UIImage(systemName: symbols[tab] ?? "circle", withConfiguration: UIImage.SymbolConfiguration(pointSize: 24, weight: .medium))
  }

  private func render(_ metrics: T3WorkspaceDockMetrics) {
    renderedMetrics = metrics
    capsule.contentView.subviews.forEach { $0.removeFromSuperview() }
    let thickness = T3WorkspaceStatusGeometry.thickness
    let ringSize = metrics.ringSize
    let rings: [WorkspaceStatusRingButton]
    if metrics.statusCount == 0 {
      rings = []
    } else if groups.isEmpty {
      rings = [WorkspaceStatusRingButton(count: 0, color: .secondaryLabel, label: emptyLabel, menu: nil, animated: false)]
    } else if metrics.compactStatus {
      let count = groups.reduce(0) { $0 + $1.items.count }
      let label = groups.map { "\($0.label), \($0.items.count)" }.joined(separator: ", ")
      let priority = ["attention", "failed", "working", "waiting", "done"].first { kind in groups.contains { $0.kind == kind } } ?? "working"
      let menu = UIMenu(children: groups.map { UIMenu(title: "\($0.label) (\($0.items.count))", children: actions(for: $0)) })
      rings = [WorkspaceStatusRingButton(count: count, color: color(for: priority), label: label, menu: menu, animated: statusRingFlow && statusHasFlow(priority))]
    } else {
      rings = groups.map { group in WorkspaceStatusRingButton(count: group.items.count, color: color(for: group.kind), label: "\(group.label), \(group.items.count)", menu: UIMenu(title: group.label, children: actions(for: group)), animated: statusRingFlow && statusHasFlow(group.kind)) }
    }
    var cursor = T3WorkspaceStatusGeometry.padding
    if !rings.isEmpty {
      for ring in rings {
        ring.frame = CGRect(x: cursor, y: (thickness - ringSize) / 2, width: ringSize, height: ringSize)
        capsule.contentView.addSubview(ring)
        cursor += ringSize + T3WorkspaceStatusGeometry.ringSpacing
      }
      cursor += T3WorkspaceStatusGeometry.sectionGap - T3WorkspaceStatusGeometry.ringSpacing
    }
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
      button.frame = CGRect(x: cursor, y: 3, width: metrics.tabSize, height: thickness - 6)
      button.layer.cornerRadius = min(button.frame.width, button.frame.height) / 2
      button.addAction(UIAction { [weak self] _ in self?.onSelectionChange(["tab": tab]) }, for: .touchUpInside)
      capsule.contentView.addSubview(button)
      cursor += metrics.tabSize
    }
  }
}

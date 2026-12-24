import ExpoModulesCore
import UIKit

final class T3PresentationSources {
  private class Entry {
    weak var view: UIView?
    init(_ view: UIView) { self.view = view }
  }

  /// The same file embedded twice registers twice; removing one copy keeps the other.
  private var entries: [String: [Entry]] = [:]

  func register(_ view: UIView, identifier: String) {
    var list = (entries[identifier] ?? []).filter { $0.view != nil && $0.view !== view }
    list.append(Entry(view))
    entries[identifier] = list
  }

  func remove(_ view: UIView, identifier: String) {
    let list = (entries[identifier] ?? []).filter { $0.view != nil && $0.view !== view }
    entries[identifier] = list.isEmpty ? nil : list
  }

  func view(for identifier: String) -> UIView? {
    let views = (entries[identifier] ?? []).compactMap(\.view)
    // Prefer an on-screen copy, the latest first; use the child bounds, not the wrapper's stretched ones.
    let source = views.last(where: { view in
      guard let window = view.window else { return false }
      return window.bounds.intersects(view.convert(view.bounds, to: window))
    }) ?? views.last
    return source?.subviews.first
  }
}

final class T3PresentationSourceView: ExpoView {
  weak var sources: T3PresentationSources?
  var identifier = "" {
    didSet {
      sources?.remove(self, identifier: oldValue)
      if !identifier.isEmpty { sources?.register(self, identifier: identifier) }
    }
  }

  deinit {
    sources?.remove(self, identifier: identifier)
  }
}

final class T3ContextSheetSizeView: ExpoView {
  var contentHeight: CGFloat = 0 {
    didSet { updateSheet() }
  }
  private weak var configuredSheet: UISheetPresentationController?
  private var appliedHeight: CGFloat = 0

  override func didMoveToWindow() {
    super.didMoveToWindow()
    // The modal's presentation controller is attached after the content view.
    DispatchQueue.main.async { [weak self] in self?.updateSheet() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    updateSheet()
  }

  private func updateSheet() {
    guard window != nil, contentHeight > 0 else { return }
    var responder: UIResponder? = self
    while let current = responder {
      if let controller = current as? UIViewController,
         controller.presentingViewController != nil,
         let sheet = controller.sheetPresentationController {
        guard configuredSheet !== sheet || abs(appliedHeight - contentHeight) > 1 else { return }
        configuredSheet = sheet
        appliedHeight = contentHeight
        let height = contentHeight
        let identifier = UISheetPresentationController.Detent.Identifier("t3-context-content")
        sheet.animateChanges {
          sheet.detents = [.custom(identifier: identifier) { context in
            min(height, context.maximumDetentValue * 0.92)
          }]
          sheet.selectedDetentIdentifier = identifier
          sheet.prefersGrabberVisible = true
          sheet.prefersScrollingExpandsWhenScrolledToEdge = false
        }
        return
      }
      responder = current.next
    }
  }
}

struct T3PresentationCallbacks {
  var isCancelled: (() -> Bool)?
  var configure: ((UIViewController) -> Void)?
  var onPresented: (() -> Void)?
  var onFailure: (Error) -> Void
}

struct T3FileShareItem {
  let url: URL
  let title: String
  let mimeType: String?
}

struct T3ShareStaging {
  let file: URL
  let cleanupDirectory: URL?
}

private func deferPresentationIfTransitioning(
  _ viewController: UIViewController,
  presenter: UIViewController,
  animated: Bool,
  attemptsRemaining: Int,
  resolvePresenter: @escaping () -> UIViewController?,
  callbacks: T3PresentationCallbacks
) -> Bool {
  guard attemptsRemaining > 0 else { return false }
  let retry = {
    presentWhenReady(
      viewController,
      animated: animated,
      attemptsRemaining: attemptsRemaining - 1,
      resolvePresenter: resolvePresenter,
      callbacks: callbacks
    )
  }
  let activeCoordinator =
    presenter.presentedViewController?.transitionCoordinator
    ?? presenter.transitionCoordinator
    ?? presenter.navigationController?.transitionCoordinator
  if let coordinator = activeCoordinator,
    coordinator.animate(alongsideTransition: nil, completion: { _ in
      DispatchQueue.main.async(execute: retry)
    }) {
    return true
  }
  if presenter.presentedViewController != nil || presenter.isBeingPresented || presenter.isBeingDismissed {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05, execute: retry)
    return true
  }
  return false
}

func presentWhenReady(
  _ viewController: UIViewController,
  animated: Bool,
  attemptsRemaining: Int = 12,
  resolvePresenter: @escaping () -> UIViewController?,
  callbacks: T3PresentationCallbacks
) {
  if callbacks.isCancelled?() == true { return }
  guard let presenter = resolvePresenter(), presenter.viewIfLoaded?.window != nil else {
    callbacks.onFailure(NSError(
      domain: "T3NativePresentation",
      code: 2,
      userInfo: [NSLocalizedDescriptionKey: "The presenting screen is no longer open."]
    ))
    return
  }
  // Wait for dismissing menus/alerts or in-flight stack pushes so UIKit does not drop present().
  if deferPresentationIfTransitioning(
    viewController,
    presenter: presenter,
    animated: animated,
    attemptsRemaining: attemptsRemaining,
    resolvePresenter: resolvePresenter,
    callbacks: callbacks
  ) {
    return
  }
  if callbacks.isCancelled?() == true { return }
  if presenter.presentedViewController != nil || presenter.isBeingPresented || presenter.isBeingDismissed {
    callbacks.onFailure(NSError(
      domain: "T3NativePresentation",
      code: 4,
      userInfo: [NSLocalizedDescriptionKey: "Could not present the viewer right now. Please try again."]
    ))
    return
  }
  callbacks.configure?(presenter)
  var completed = false
  var failed = false
  presenter.present(viewController, animated: animated) {
    completed = true
    guard !failed else {
      if viewController.presentingViewController != nil && !viewController.isBeingDismissed {
        viewController.dismiss(animated: false)
      }
      return
    }
    callbacks.onPresented?()
  }
  // Remote controllers (QLPreviewController, UIActivityViewController) attach asynchronously while
  // their extension boots, so presentingViewController is still nil right after present() returns.
  if viewController.presentingViewController == nil {
    DispatchQueue.main.asyncAfter(deadline: .now() + 6.0) { [weak viewController, weak presenter] in
      guard !completed else { return }
      let isAttached =
        viewController?.presentingViewController != nil
        || viewController?.isBeingPresented == true
        || viewController?.viewIfLoaded?.window != nil
        || (viewController != nil && presenter?.presentedViewController === viewController)
      guard !isAttached else { return }
      failed = true
      callbacks.onFailure(NSError(
        domain: "T3NativePresentation",
        code: 4,
        userInfo: [NSLocalizedDescriptionKey: "Could not present the viewer right now. Please try again."]
      ))
    }
  }
}

private func prepareShareableFileURL(_ item: T3FileShareItem) -> T3ShareStaging {
  let currentExtension = item.url.pathExtension
  if T3FileTypeInference.isPlausibleExtension(currentExtension) {
    T3NativeFilePresentation.applyReadableProtection(at: item.url)
    return T3ShareStaging(file: item.url, cleanupDirectory: nil)
  }
  let candidateTitle = item.title.isEmpty ? item.url.lastPathComponent : item.title
  let resolvedName = T3FileTypeInference.resolvedFilename(
    title: candidateTitle,
    urlExtension: currentExtension,
    detectedType: nil,
    mimeType: item.mimeType
  )
  guard !(resolvedName as NSString).pathExtension.isEmpty else {
    T3NativeFilePresentation.applyReadableProtection(at: item.url)
    return T3ShareStaging(file: item.url, cleanupDirectory: nil)
  }
  let cachesRoot = (FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
    ?? FileManager.default.temporaryDirectory).resolvingSymlinksInPath()
  let directory = cachesRoot
    .appendingPathComponent("t3-native-shares", isDirectory: true)
    .appendingPathComponent(UUID().uuidString, isDirectory: true)
  do {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    T3NativeFilePresentation.applyReadableProtection(at: directory)
    let staged = directory.appendingPathComponent(resolvedName)
    try FileManager.default.copyItem(at: item.url, to: staged)
    T3NativeFilePresentation.applyReadableProtection(at: staged)
    return T3ShareStaging(file: URL(fileURLWithPath: staged.path), cleanupDirectory: directory)
  } catch {
    try? FileManager.default.removeItem(at: directory)
    return T3ShareStaging(file: item.url, cleanupDirectory: nil)
  }
}

private func visibleShareAnchor(_ source: UIView?) -> UIView? {
  guard let source, let window = source.window, !source.isHidden, source.alpha > 0.01,
    source.bounds.width > 0, source.bounds.height > 0,
    window.bounds.intersects(source.convert(source.bounds, to: window))
  else { return nil }
  return source
}

func presentFileShare(
  item: T3FileShareItem,
  resolveSource: @escaping () -> UIView?,
  resolvePresenter: @escaping () -> UIViewController?,
  promise: Promise
) throws {
  guard item.url.isFileURL, FileManager.default.isReadableFile(atPath: item.url.path) else {
    throw NSError(
      domain: "T3NativePresentation",
      code: 1,
      userInfo: [NSLocalizedDescriptionKey: "The file is no longer available."]
    )
  }

  let prepared = prepareShareableFileURL(item)
  var settled = false
  func settle(_ error: Error?) {
    guard !settled else { return }
    settled = true
    if let cleanupDirectory = prepared.cleanupDirectory {
      DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 60) {
        try? FileManager.default.removeItem(at: cleanupDirectory)
      }
    }
    if let error {
      promise.reject(error)
    } else {
      promise.resolve(nil)
    }
  }

  let activity = UIActivityViewController(activityItems: [prepared.file], applicationActivities: nil)
  activity.title = item.title
  activity.completionWithItemsHandler = { _, _, _, _ in settle(nil) }

  presentWhenReady(
    activity,
    animated: true,
    resolvePresenter: resolvePresenter,
    callbacks: T3PresentationCallbacks(
      isCancelled: { settled },
      configure: { presenter in
        let validSource = visibleShareAnchor(resolveSource())
        activity.overrideUserInterfaceStyle = validSource?.traitCollection.userInterfaceStyle
          ?? presenter.traitCollection.userInterfaceStyle
        if presenter.traitCollection.userInterfaceIdiom != .phone,
          let popover = activity.popoverPresentationController {
          if let validSource {
            popover.sourceView = validSource
            popover.sourceRect = validSource.bounds
          } else {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(
              x: presenter.view.bounds.midX,
              y: presenter.view.bounds.midY,
              width: 1,
              height: 1
            )
            popover.permittedArrowDirections = []
          }
        } else {
          // Let UIKit adapt the remote share scene to the phone, not an anchored popover.
          activity.modalPresentationStyle = .automatic
        }
      },
      onFailure: { error in
        settle(error)
      }
    )
  )
}

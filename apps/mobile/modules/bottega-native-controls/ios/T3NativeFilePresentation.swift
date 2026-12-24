import ImageIO
import QuickLook
import UIKit
import UniformTypeIdentifiers

private final class FilePreviewItem: NSObject, QLPreviewItem {
  var previewItemURL: URL?
  var previewItemTitle: String?
}

private final class FilePreviewController: QLPreviewController {
  var retainedPresentation: T3NativeFilePresentation?
  var onAppear: (() -> Void)?
  var onWillDismiss: (() -> Void)?
  var onDeinit: (() -> Void)?

  deinit {
    onDeinit?()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    onAppear?()
  }

  // Quick Look's didDismiss callback can lag behind the screen being tappable again, so release
  // the JS presentation slot here while keeping the item and staged file alive until dismissal ends.
  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed { onWillDismiss?() }
  }
}

private let spinnerDelayNanoseconds: UInt64 = 250_000_000
private let previewDirectoryRetentionSeconds: TimeInterval = 15 * 60

/// Quick Look for PDFs and documents; images open in T3NativeImageViewer.
final class T3NativeFilePresentation: NSObject, QLPreviewControllerDataSource,
  QLPreviewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  let identifier: String
  private var controller: FilePreviewController?
  private let completion: (Error?) -> Void
  private let onFinish: () -> Void
  private weak var sources: T3PresentationSources?
  private let sourceIdentifier: String
  private var file: URL?
  private var item: FilePreviewItem?
  private var download: Task<Void, Never>?
  private var spinnerDelay: Task<Void, Never>?
  private var spinner: UIView?
  private var openError: Error?
  private var presentationStarted = false
  private var presentationCompleted = false
  private var dismissRequested = false
  private var slotReleased = false
  private var finished = false

  init(
    identifier: String,
    sources: T3PresentationSources,
    sourceIdentifier: String,
    onFinish: @escaping () -> Void,
    completion: @escaping (Error?) -> Void
  ) {
    self.identifier = identifier
    self.sources = sources
    self.sourceIdentifier = sourceIdentifier
    self.onFinish = onFinish
    self.completion = completion
    super.init()
  }

  /// Downloads the file before presenting so Quick Look can refuse a format the caller should share instead.
  func present(
    url: URL,
    title: String,
    mimeType: String? = nil,
    resolvePresenter: @escaping () -> UIViewController?
  ) {
    spinnerDelay = Task { @MainActor [self] in
      try? await Task.sleep(nanoseconds: spinnerDelayNanoseconds)
      guard !Task.isCancelled else { return }
      showSpinner()
    }
    download = Task { @MainActor [self] in
      let result: Result<URL, Error>
      do {
        result = .success(try await Self.prepareFile(url: url, title: title, mimeType: mimeType))
      } catch {
        result = .failure(error)
      }
      download = nil
      settle(result, title: title, resolvePresenter: resolvePresenter)
    }
  }

  private func settle(
    _ result: Result<URL, Error>,
    title: String,
    resolvePresenter: @escaping () -> UIViewController?
  ) {
    guard !finished, controller == nil, !dismissRequested else {
      if case .success(let file) = result { Self.removeImmediately(file) }
      return
    }
    switch result {
    case .success(let file):
      #if !targetEnvironment(macCatalyst)
      // Quick Look knows which formats it renders; refuse before presenting so the caller
      // can fall back instead of showing an "unsupported format" page.
      guard QLPreviewController.canPreview(file as NSURL) else {
        Self.removeImmediately(file)
        openError = NSError(
          domain: "T3NativePresentation",
          code: 3,
          userInfo: [NSLocalizedDescriptionKey: "This file type cannot be previewed on this device."]
        )
        finish()
        return
      }
      #endif
      self.file = file
      show(file: file, title: title, resolvePresenter: resolvePresenter)
    case .failure(let error):
      openError = error
      finish()
    }
  }

  private func show(
    file: URL,
    title: String,
    resolvePresenter: @escaping () -> UIViewController?
  ) {
    cancelLoading()
    let item = FilePreviewItem()
    item.previewItemURL = URL(fileURLWithPath: file.path)
    item.previewItemTitle = title
    self.item = item
    let preview = FilePreviewController()
    preview.retainedPresentation = self
    preview.dataSource = self
    preview.delegate = self
    preview.currentPreviewItemIndex = 0
    preview.reloadData()
    preview.onAppear = { [weak self] in
      self?.presentationCompleted = true
      self?.resumePendingDismissal()
    }
    preview.onWillDismiss = { [weak self] in self?.releaseModuleSlot() }
    preview.onDeinit = { [weak self] in self?.finish() }
    controller = preview
    presentWhenReady(
      preview,
      animated: !UIAccessibility.isReduceMotionEnabled,
      resolvePresenter: resolvePresenter,
      callbacks: T3PresentationCallbacks(
        isCancelled: { [weak self] in
          self == nil || self?.dismissRequested == true || self?.finished == true
        },
        configure: { [weak self] _ in
          self?.presentationStarted = true
          preview.presentationController?.delegate = self
        },
        onPresented: { [weak self] in
          self?.presentationCompleted = true
          self?.resumePendingDismissal()
        },
        onFailure: { [weak self] error in
          guard let self else { return }
          if !self.dismissRequested {
            self.openError = error
          }
          self.finish()
        }
      )
    )
  }

  /// Shows over the tapped thumbnail that a slow open is on its way.
  private func showSpinner() {
    guard !finished, controller == nil, spinner == nil, !sourceIdentifier.isEmpty,
      let source = sources?.view(for: sourceIdentifier),
      let window = source.window,
      window.bounds.intersects(source.convert(source.bounds, to: window))
    else { return }
    let backing = UIView(frame: CGRect(x: 0, y: 0, width: 44, height: 44))
    backing.backgroundColor = UIColor.black.withAlphaComponent(0.55)
    backing.layer.cornerRadius = 22
    backing.isUserInteractionEnabled = false
    let indicator = UIActivityIndicatorView(style: .medium)
    indicator.color = .white
    indicator.center = CGPoint(x: 22, y: 22)
    indicator.startAnimating()
    backing.addSubview(indicator)
    backing.center = source.convert(CGPoint(x: source.bounds.midX, y: source.bounds.midY), to: window)
    window.addSubview(backing)
    spinner = backing
  }

  private func cancelLoading() {
    download?.cancel()
    download = nil
    spinnerDelay?.cancel()
    spinnerDelay = nil
    spinner?.removeFromSuperview()
    spinner = nil
  }

  func dismiss() {
    dismissRequested = true
    guard !finished else { return }
    guard let controller else {
      finish()
      return
    }
    // Let a delayed remote Quick Look presentation attach before dismissing it.
    if presentationStarted && !presentationCompleted && controller.presentingViewController == nil {
      return
    }
    guard controller.presentingViewController != nil || controller.isBeingPresented else {
      finish()
      return
    }
    // Drain Close from viewDidAppear after opening or cancelling an interactive dismissal.
    // Starting a second modal transition while UIKit is settling the first can strand it.
    guard !controller.isBeingPresented, !controller.isBeingDismissed else { return }
    controller.dismiss(animated: !UIAccessibility.isReduceMotionEnabled) { [weak self] in
      self?.finish()
    }
  }

  private func resumePendingDismissal() {
    // Appearance callbacks run before UIKit has cleared the current transition.
    DispatchQueue.main.async { [weak self] in
      if self?.dismissRequested == true { self?.dismiss() }
    }
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { item == nil ? 0 : 1 }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    item ?? FilePreviewItem()
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) { finish() }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish() }

  private func releaseModuleSlot() {
    guard !slotReleased else { return }
    slotReleased = true
    cancelLoading()
    let completion = self.completion
    let error = self.openError
    DispatchQueue.main.async { completion(error) }
    // After queueing the completion, so a new presentation JS starts on seeing this lands behind it.
    onFinish()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
      if self?.controller?.presentingViewController == nil {
        self?.finish()
      }
    }
  }

  private func finish() {
    releaseModuleSlot()
    guard !finished else { return }
    finished = true
    let stagedFile = file
    file = nil
    item = nil
    let activeController = controller
    controller = nil
    activeController?.onDeinit = nil
    activeController?.retainedPresentation = nil
    if let stagedFile {
      if openError != nil {
        Self.removeImmediately(stagedFile)
      } else {
        Self.scheduleRemoval(stagedFile)
      }
    }
  }

  private static func removeImmediately(_ file: URL) {
    try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
  }

  // Keep staged bytes briefly after Quick Look closes so an out-of-process Share extension still reading them succeeds.
  private static func scheduleRemoval(_ file: URL) {
    let directory = file.deletingLastPathComponent()
    DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 60) {
      try? FileManager.default.removeItem(at: directory)
    }
  }

  nonisolated static func applyReadableProtection(at url: URL) {
    #if !targetEnvironment(macCatalyst)
    try? FileManager.default.setAttributes(
      [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
      ofItemAtPath: url.path
    )
    #endif
  }

  nonisolated private static func previewsRootDirectory() -> URL {
    let base = (FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? FileManager.default.temporaryDirectory).resolvingSymlinksInPath()
    return base.appendingPathComponent("t3-native-previews", isDirectory: true)
  }

  nonisolated private static func sweepStalePreviewDirectories(in root: URL) {
    DispatchQueue.global(qos: .utility).async {
      guard let entries = try? FileManager.default.contentsOfDirectory(
        at: root,
        includingPropertiesForKeys: [.contentModificationDateKey, .creationDateKey],
        options: [.skipsHiddenFiles]
      ) else { return }
      let cutoff = Date().addingTimeInterval(-previewDirectoryRetentionSeconds)
      for entry in entries {
        let values = try? entry.resourceValues(forKeys: [.contentModificationDateKey, .creationDateKey])
        let modified = values?.contentModificationDate ?? values?.creationDate ?? .distantPast
        if modified < cutoff {
          try? FileManager.default.removeItem(at: entry)
        }
      }
    }
  }

  /// Writes the bytes behind a file, data or http(s) URL to `destination`, returning the MIME type it declares.
  nonisolated private static func copyOriginal(_ url: URL, to destination: URL) async throws -> String? {
    if url.isFileURL {
      try FileManager.default.copyItem(at: url, to: destination)
      return nil
    }
    if url.scheme?.lowercased() == "data" {
      let raw = url.absoluteString
      let declaredMime: String? = {
        guard let comma = raw.firstIndex(of: ",") else { return nil }
        let header = String(raw[raw.index(raw.startIndex, offsetBy: 5)..<comma])
        return T3FileTypeInference.normalizedMimeType(header)
      }()
      try Data(contentsOf: url).write(to: destination, options: .atomic)
      return declaredMime
    }
    guard ["https", "http"].contains(url.scheme?.lowercased() ?? "") else { throw URLError(.unsupportedURL) }
    let (temporaryFile, response) = try await URLSession.shared.download(from: url)
    guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
      throw URLError(.badServerResponse)
    }
    try FileManager.default.moveItem(at: temporaryFile, to: destination)
    return response.mimeType
  }

  /// Copy original bytes so preview and sharing do not mutate a draft or workspace file.
  nonisolated static func prepareFile(url: URL, title: String, mimeType: String? = nil) async throws -> URL {
    try Task.checkCancellation()
    let root = previewsRootDirectory()
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    applyReadableProtection(at: root)
    sweepStalePreviewDirectories(in: root)
    let directory = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    applyReadableProtection(at: directory)
    do {
      let download = directory.appendingPathComponent("original")
      let responseMimeType = try await copyOriginal(url, to: download)
      try Task.checkCancellation()
      let byteSize = (try? FileManager.default.attributesOfItem(atPath: download.path)[.size] as? NSNumber)?.int64Value ?? -1
      if byteSize == 0 {
        throw NSError(
          domain: "T3NativePresentation",
          code: 5,
          userInfo: [NSLocalizedDescriptionKey: "This file is empty and could not be loaded."]
        )
      }
      let effectiveMimeType = T3FileTypeInference.preferredMimeType(mimeType, responseMimeType)
      let titleExtension = (URL(fileURLWithPath: title).lastPathComponent as NSString).pathExtension
      var detectedType: UTType?
      if let image = CGImageSourceCreateWithURL(download as CFURL, nil),
        CGImageSourceGetCount(image) > 0, let imageType = CGImageSourceGetType(image),
        let imageUTType = UTType(imageType as String) {
        detectedType = imageUTType
      } else if CGPDFDocument(download as CFURL) != nil {
        detectedType = .pdf
      } else if titleExtension.lowercased() == "svg" || effectiveMimeType == "image/svg+xml" {
        // ImageIO cannot read SVG, and served images such as QR codes often have no extension.
        detectedType = .svg
      }
      let resolvedName = T3FileTypeInference.resolvedFilename(
        title: title,
        urlExtension: url.scheme?.lowercased() == "data" ? "" : url.pathExtension,
        detectedType: detectedType,
        mimeType: effectiveMimeType
      )
      let file = directory.appendingPathComponent(resolvedName)
      try FileManager.default.moveItem(at: download, to: file)
      applyReadableProtection(at: file)
      return URL(fileURLWithPath: file.path)
    } catch {
      try? FileManager.default.removeItem(at: directory)
      throw error
    }
  }
}

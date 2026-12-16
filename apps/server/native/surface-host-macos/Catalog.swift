import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import ScreenCaptureKit

enum SurfaceCatalogService {
    private static var iconCache: [String: String] = [:]
    private static let iconLock = NSLock()
    private static var latestAxElements: [String: AXUIElement] = [:]
    private static let axLock = NSLock()

    static func permissions() -> HostPermissions {
        let session = CGSessionCopyCurrentDictionary() as? [String: Any]
        let onConsole = (session?[kCGSessionOnConsoleKey as String] as? Bool) ?? true
        let loginDone = (session?[kCGSessionLoginDoneKey as String] as? Bool) ?? true
        let locked = (session?["CGSSessionScreenIsLocked"] as? Bool) ?? false
        let screenOk = CGPreflightScreenCaptureAccess()
        let axOk = AXIsProcessTrusted()
        return HostPermissions(
            screenRecording: screenOk ? "granted" : "denied",
            accessibility: axOk ? "granted" : "denied",
            guiSessionAvailable: onConsole && loginDone,
            screenLocked: locked
        )
    }

    static func requestPermission(kind: String) {
        if kind == "screen-recording" {
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
                NSWorkspace.shared.open(url)
            }
            // CGRequestScreenCaptureAccess blocks for ~30s while the macOS modal alert is open;
            // run it off the request path so the HTTP RPC returns immediately.
            DispatchQueue.global(qos: .userInitiated).async {
                _ = CGRequestScreenCaptureAccess()
            }
        } else if kind == "accessibility" {
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
                NSWorkspace.shared.open(url)
            }
            DispatchQueue.global(qos: .userInitiated).async {
                let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
                _ = AXIsProcessTrustedWithOptions(options)
            }
        }
    }

    private static func isSafeLocalAppDirectory(_ path: String) -> Bool {
        var st = Darwin.stat()
        guard Darwin.lstat(path, &st) == 0 else { return false }
        if (st.st_mode & S_IFMT) == S_IFLNK {
            return false
        }
        guard (st.st_mode & S_IFMT) == S_IFDIR else { return false }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        let values = try? url.resourceValues(forKeys: [.volumeIsLocalKey])
        return values?.volumeIsLocal ?? true
    }

    static func encodeIconImage(_ image: NSImage, cacheKey: String) -> String? {
        iconLock.lock()
        if let cached = iconCache[cacheKey] {
            iconLock.unlock()
            return cached
        }
        iconLock.unlock()

        let targetSize = NSSize(width: 64, height: 64)
        let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: 64,
            pixelsHigh: 64,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .calibratedRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        )
        guard let rep = bitmap else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        image.draw(in: NSRect(origin: .zero, size: targetSize))
        NSGraphicsContext.restoreGraphicsState()
        guard let png = rep.representation(using: .png, properties: [:]) else { return nil }
        let url = "data:image/png;base64," + png.base64EncodedString()

        iconLock.lock()
        if iconCache.count > 384 { iconCache.removeAll() }
        iconCache[cacheKey] = url
        iconLock.unlock()
        return url
    }

    static func bundleIconDataUrl(bundle: Bundle, path: String) -> String? {
        iconLock.lock()
        if let cached = iconCache[path] {
            iconLock.unlock()
            return cached
        }
        iconLock.unlock()

        let rawIcon = (bundle.object(forInfoDictionaryKey: "CFBundleIconFile") as? String)
            ?? (bundle.object(forInfoDictionaryKey: "CFBundleIconName") as? String)
        if let rawIcon, !rawIcon.isEmpty {
            let candidates = rawIcon.hasSuffix(".icns") ? [rawIcon] : ["\(rawIcon).icns", rawIcon]
            for candidate in candidates {
                let iconPath = (bundle.bundlePath as NSString)
                    .appendingPathComponent("Contents/Resources")
                    .appending("/\(candidate)")
                if FileManager.default.fileExists(atPath: iconPath),
                   let img = NSImage(contentsOfFile: iconPath) {
                    return encodeIconImage(img, cacheKey: path)
                }
            }
        }
        return nil
    }

    static func scaleFactor(for rect: CGRect) -> Double {
        let center = CGPoint(x: rect.midX, y: rect.midY)
        for screen in NSScreen.screens {
            if screen.frame.contains(center) {
                return Double(screen.backingScaleFactor)
            }
        }
        return Double(NSScreen.main?.backingScaleFactor ?? 2.0)
    }

    static func collectCatalog(query: String?, includeInstalled: Bool, includeIcons: Bool) async -> HostCatalogResponse {
        let perms = permissions()
        let lowerQuery = query?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        let selfBundleId = Bundle.main.bundleIdentifier ?? "com.bottega.surface-host"

        let rawWindows = (CGWindowListCopyWindowInfo([.excludeDesktopElements], kCGNullWindowID) as? [[CFString: Any]]) ?? []
        var runningByPid: [pid_t: NSRunningApplication] = [:]
        for app in NSWorkspace.shared.runningApplications where !app.isTerminated {
            if app.activationPolicy == .regular, app.bundleIdentifier != selfBundleId {
                runningByPid[app.processIdentifier] = app
            }
        }

        var windows: [HostWindowSummary] = []
        var windowCountByApp: [String: Int] = [:]

        for info in rawWindows {
            guard let pid = info[kCGWindowOwnerPID] as? pid_t,
                  let app = runningByPid[pid],
                  let windowNum = info[kCGWindowNumber] as? UInt32,
                  let layer = info[kCGWindowLayer] as? Int,
                  layer >= 0 && layer <= 25,
                  let boundsDict = info[kCGWindowBounds] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: boundsDict),
                  rect.width >= 140, rect.height >= 90,
                  (info[kCGWindowAlpha] as? Double ?? 1.0) > 0.01 else {
                continue
            }
            let appId = app.bundleIdentifier ?? (app.bundleURL?.path ?? "pid:\(pid)")
            let appName = app.localizedName ?? (info[kCGWindowOwnerName] as? String ?? appId)
            let onScreen = (info[kCGWindowIsOnscreen] as? Bool) ?? false
            let rawTitle = (info[kCGWindowName] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !onScreen && rawTitle.isEmpty { continue }

            if !lowerQuery.isEmpty {
                let hay = "\(appName) \(appId) \(rawTitle)".lowercased()
                if !hay.contains(lowerQuery) { continue }
            }

            let countForApp = windowCountByApp[appId, default: 0]
            windowCountByApp[appId] = countForApp + 1
            let isDialogLayer = layer > 0
            let role = isDialogLayer ? "dialog" : (countForApp == 0 ? "main" : "document")
            let summary = HostWindowSummary(
                windowId: String(windowNum),
                appId: appId,
                appName: appName,
                title: rawTitle.isEmpty ? appName : rawTitle,
                role: role,
                modal: isDialogLayer,
                onScreen: onScreen,
                bounds: HostBounds(rect),
                scaleFactor: scaleFactor(for: rect)
            )
            windows.append(summary)
        }

        var appsMap: [String: HostAppSummary] = [:]
        for (_, app) in runningByPid {
            let appId = app.bundleIdentifier ?? (app.bundleURL?.path ?? "pid:\(app.processIdentifier)")
            let name = app.localizedName ?? appId
            if !lowerQuery.isEmpty && !"\(name) \(appId)".lowercased().contains(lowerQuery) {
                continue
            }
            let bundlePath = app.bundleURL?.path
            let icon = (includeIcons && app.icon != nil) ? encodeIconImage(app.icon!, cacheKey: "run:\(appId)") : nil
            appsMap[appId] = HostAppSummary(
                appId: appId,
                name: name,
                bundlePath: bundlePath,
                running: true,
                active: app.isActive,
                windowCount: windowCountByApp[appId, default: 0],
                iconDataUrl: icon
            )
        }

        if includeInstalled {
            let dirs = [
                "/Applications",
                "/System/Applications",
                FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications").path
            ]
            var renderedInstalledIcons = 0
            for dir in dirs where isSafeLocalAppDirectory(dir) {
                guard let entries = try? FileManager.default.contentsOfDirectory(atPath: dir) else { continue }
                for entry in entries where entry.hasSuffix(".app") {
                    let fullPath = (dir as NSString).appendingPathComponent(entry)
                    guard isSafeLocalAppDirectory(fullPath), let bundle = Bundle(path: fullPath) else { continue }
                    let appId = bundle.bundleIdentifier ?? fullPath
                    if appId == selfBundleId || appsMap[appId] != nil { continue }
                    let name = (bundle.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String)
                        ?? (bundle.object(forInfoDictionaryKey: "CFBundleName") as? String)
                        ?? (entry as NSString).deletingPathExtension
                    if !lowerQuery.isEmpty && !"\(name) \(appId)".lowercased().contains(lowerQuery) {
                        continue
                    }
                    var icon: String? = nil
                    if includeIcons && renderedInstalledIcons < 60 {
                        icon = bundleIconDataUrl(bundle: bundle, path: fullPath)
                        if icon != nil { renderedInstalledIcons += 1 }
                    }
                    appsMap[appId] = HostAppSummary(
                        appId: appId,
                        name: name,
                        bundlePath: fullPath,
                        running: false,
                        active: false,
                        windowCount: 0,
                        iconDataUrl: icon
                    )
                }
            }
        }

        let sortedApps = appsMap.values.sorted { a, b in
            if a.running != b.running { return a.running && !b.running }
            if (a.windowCount > 0) != (b.windowCount > 0) { return a.windowCount > 0 }
            return a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending
        }

        var displays: [HostDisplaySummary] = []
        let mainDisplayId = CGMainDisplayID()
        for (idx, screen) in NSScreen.screens.enumerated() {
            let num = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID) ?? mainDisplayId
            let frame = screen.frame
            displays.append(
                HostDisplaySummary(
                    displayId: String(num),
                    name: screen.localizedName.isEmpty ? "Display \(idx + 1)" : screen.localizedName,
                    width: max(1, Int(frame.width.rounded())),
                    height: max(1, Int(frame.height.rounded())),
                    scaleFactor: Double(screen.backingScaleFactor),
                    isMain: num == mainDisplayId
                )
            )
        }

        return HostCatalogResponse(
            permissions: perms,
            apps: sortedApps,
            windows: windows,
            displays: displays
        )
    }

    static func launchOrActivateApp(appIdOrName: String) async -> (appId: String, name: String, pid: pid_t)? {
        let needle = appIdOrName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return nil }

        for app in NSWorkspace.shared.runningApplications where !app.isTerminated && app.activationPolicy == .regular {
            if app.bundleIdentifier?.caseInsensitiveCompare(needle) == .orderedSame
                || app.localizedName?.caseInsensitiveCompare(needle) == .orderedSame
                || app.bundleURL?.path == needle {
                app.unhide()
                app.activate()
                return (
                    app.bundleIdentifier ?? needle,
                    app.localizedName ?? needle,
                    app.processIdentifier
                )
            }
        }

        var appUrl: URL? = NSWorkspace.shared.urlForApplication(withBundleIdentifier: needle)
        if appUrl == nil && needle.hasPrefix("/") && FileManager.default.fileExists(atPath: needle) {
            appUrl = URL(fileURLWithPath: needle)
        }
        if appUrl == nil {
            let catalog = await collectCatalog(query: needle, includeInstalled: true, includeIcons: false)
            if let match = catalog.apps.first(where: {
                $0.appId.caseInsensitiveCompare(needle) == .orderedSame
                    || $0.name.caseInsensitiveCompare(needle) == .orderedSame
            }) ?? catalog.apps.first, let bundlePath = match.bundlePath {
                appUrl = URL(fileURLWithPath: bundlePath)
            }
        }
        guard let targetUrl = appUrl else { return nil }

        let cfg = NSWorkspace.OpenConfiguration()
        cfg.activates = true
        guard let launched = try? await NSWorkspace.shared.openApplication(at: targetUrl, configuration: cfg) else {
            return nil
        }
        for _ in 0..<20 {
            let wins = await collectCatalog(query: nil, includeInstalled: false, includeIcons: false).windows
            let bid = launched.bundleIdentifier ?? targetUrl.path
            if wins.contains(where: { $0.appId == bid }) { break }
            try? await Task.sleep(nanoseconds: 150_000_000)
        }
        return (
            launched.bundleIdentifier ?? targetUrl.path,
            launched.localizedName ?? targetUrl.deletingPathExtension().lastPathComponent,
            launched.processIdentifier
        )
    }

    static func captureSnapshot(
        targetKind: String,
        targetId: String,
        includeImage: Bool,
        includeAx: Bool
    ) async -> HostSnapshotResponse? {
        guard let shareable = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false) else {
            return nil
        }

        var filter: SCContentFilter?
        var pointSize = CGSize(width: 1280, height: 800)
        var scale: Double = 2.0
        var targetPid: pid_t?
        var windowBounds: CGRect?
        var windowTitle = targetId

        if targetKind == "display" {
            let chosen = shareable.displays.first(where: { String($0.displayID) == targetId })
                ?? (targetId == "main" ? shareable.displays.first(where: { $0.displayID == CGMainDisplayID() }) : nil)
                ?? shareable.displays.first
            guard let display = chosen else { return nil }
            filter = SCContentFilter(display: display, excludingWindows: [])
            pointSize = CGSize(width: display.width, height: display.height)
            scale = SurfaceCatalogService.scaleFactor(for: display.frame)
            windowBounds = display.frame
            windowTitle = "Display \(display.displayID)"
        } else {
            let win: SCWindow?
            if targetKind == "window", let wid = UInt32(targetId) {
                win = shareable.windows.first(where: { $0.windowID == wid })
            } else {
                win = shareable.windows.first(where: {
                    $0.owningApplication?.bundleIdentifier == targetId && $0.isOnScreen && $0.frame.width >= 160
                }) ?? shareable.windows.first(where: {
                    $0.owningApplication?.bundleIdentifier == targetId && $0.frame.width >= 160
                })
            }
            guard let chosen = win else { return nil }
            filter = SCContentFilter(desktopIndependentWindow: chosen)
            pointSize = chosen.frame.size
            scale = max(1.0, Double(filter?.pointPixelScale ?? 2.0))
            targetPid = chosen.owningApplication?.processID
            windowBounds = chosen.frame
            windowTitle = chosen.title ?? chosen.owningApplication?.applicationName ?? targetId
        }

        var pngBase64: String? = nil
        var outW = max(64, Int((pointSize.width * min(2.0, scale)).rounded()))
        var outH = max(64, Int((pointSize.height * min(2.0, scale)).rounded()))
        if outW * outH > 8_294_400 {
            let ratio = sqrt(8_294_400.0 / Double(outW * outH))
            outW = max(64, Int(Double(outW) * ratio))
            outH = max(64, Int(Double(outH) * ratio))
        }

        if includeImage, let filter {
            let cfg = SCStreamConfiguration()
            cfg.width = outW & ~1
            cfg.height = outH & ~1
            cfg.showsCursor = false
            cfg.capturesAudio = false
            if #available(macOS 14.0, *) {
                if let cgImage = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg),
                   let png = StillImageEncoder.pngData(from: cgImage) {
                    pngBase64 = png.base64EncodedString()
                    outW = cgImage.width
                    outH = cgImage.height
                }
            }
        }

        var nodes: [HostAxNode] = []
        var truncated = false
        if includeAx, AXIsProcessTrusted(), let pid = targetPid {
            let inspected = readAccessibilityNodes(pid: pid, windowBounds: windowBounds)
            nodes = inspected.nodes
            truncated = inspected.truncated
        }

        return HostSnapshotResponse(
            width: outW,
            height: outH,
            pngBase64: pngBase64,
            windowTitle: windowTitle,
            truncated: truncated,
            nodes: nodes
        )
    }

    static func lookupAxElement(_ id: String) -> AXUIElement? {
        axLock.lock()
        defer { axLock.unlock() }
        return latestAxElements[id]
    }

    private static func readAccessibilityNodes(pid: pid_t, windowBounds: CGRect?) -> (nodes: [HostAxNode], truncated: Bool) {
        let appEl = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(appEl, 0.15)

        func attr(_ el: AXUIElement, _ key: String) -> CFTypeRef? {
            var val: CFTypeRef?
            return AXUIElementCopyAttributeValue(el, key as CFString, &val) == .success ? val : nil
        }

        var rootWindow: AXUIElement?
        if let wins = attr(appEl, kAXWindowsAttribute) as? [AXUIElement] {
            if let expected = windowBounds {
                rootWindow = wins.first(where: { w in
                    guard let b = axBounds(w) else { return false }
                    return abs(b.minX - expected.minX) < 12 && abs(b.minY - expected.minY) < 12
                }) ?? wins.first
            } else {
                rootWindow = wins.first
            }
        }
        guard let root = rootWindow else { return ([], false) }

        var nodes: [HostAxNode] = []
        var elementMap: [String: AXUIElement] = [:]
        var truncated = false
        var counter = 0
        var queue: [(el: AXUIElement, parentId: String?, depth: Int)] = [(root, nil, 0)]

        while !queue.isEmpty {
            let current = queue.removeFirst()
            if counter >= 160 {
                truncated = true
                break
            }
            if current.depth > 14 { continue }
            counter += 1
            let nodeId = "@e\(counter)"
            elementMap[nodeId] = current.el

            let role = (attr(current.el, kAXRoleAttribute) as? String) ?? "AXUnknown"
            let subrole = attr(current.el, kAXSubroleAttribute) as? String
            let isSecure = subrole == (kAXSecureTextFieldSubrole as String)
            let title = (attr(current.el, kAXTitleAttribute) as? String)
                ?? (attr(current.el, kAXDescriptionAttribute) as? String)
            let rawValue = isSecure ? "[Protected]" : (attr(current.el, kAXValueAttribute) as? String)
            let desc = attr(current.el, kAXRoleDescriptionAttribute) as? String
            let enabled = (attr(current.el, kAXEnabledAttribute) as? Bool) ?? true
            let focused = (attr(current.el, kAXFocusedAttribute) as? Bool) ?? false
            var settable: DarwinBoolean = false
            let editable = !isSecure && AXUIElementIsAttributeSettable(current.el, kAXValueAttribute as CFString, &settable) == .success && settable.boolValue
            let rect = axBounds(current.el)

            let normalizedRect: HostBounds?
            if let rect, let base = windowBounds, base.width > 0, base.height > 0 {
                normalizedRect = HostBounds(CGRect(
                    x: (rect.minX - base.minX) / base.width,
                    y: (rect.minY - base.minY) / base.height,
                    width: rect.width / base.width,
                    height: rect.height / base.height
                ))
            } else {
                normalizedRect = rect.map { HostBounds($0) }
            }

            nodes.append(
                HostAxNode(
                    id: nodeId,
                    parentId: current.parentId,
                    role: role,
                    title: title?.prefix(200).description,
                    value: rawValue?.prefix(300).description,
                    description: desc?.prefix(160).description,
                    enabled: enabled,
                    focused: focused,
                    editable: editable,
                    bounds: normalizedRect
                )
            )

            if let children = attr(current.el, kAXChildrenAttribute) as? [AXUIElement] {
                for child in children.prefix(40) {
                    queue.append((child, nodeId, current.depth + 1))
                }
            }
        }

        axLock.lock()
        latestAxElements = elementMap
        axLock.unlock()

        return (nodes, truncated)
    }

    private static func axBounds(_ el: AXUIElement) -> CGRect? {
        var posRef: CFTypeRef?
        var sizeRef: CFTypeRef?
        guard AXUIElementCopyAttributeValue(el, kAXPositionAttribute as CFString, &posRef) == .success,
              AXUIElementCopyAttributeValue(el, kAXSizeAttribute as CFString, &sizeRef) == .success,
              let posVal = posRef, CFGetTypeID(posVal) == AXValueGetTypeID(),
              let sizeVal = sizeRef, CFGetTypeID(sizeVal) == AXValueGetTypeID() else {
            return nil
        }
        var pt = CGPoint.zero
        var sz = CGSize.zero
        guard AXValueGetValue(posVal as! AXValue, .cgPoint, &pt),
              AXValueGetValue(sizeVal as! AXValue, .cgSize, &sz) else {
            return nil
        }
        return CGRect(origin: pt, size: sz)
    }
}

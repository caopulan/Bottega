import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

final class SurfaceInputTracker {
    private var heldButtons = Set<Int>()
    private var heldKeys = Set<UInt16>()
    private var lastPoint = CGPoint(x: 100, y: 100)
    private let source = CGEventSource(stateID: .hidSystemState)
    private let lock = NSLock()

    func releaseAll() {
        lock.lock()
        let buttons = heldButtons
        let keys = heldKeys
        let pt = lastPoint
        heldButtons.removeAll()
        heldKeys.removeAll()
        lock.unlock()

        for btn in buttons {
            let (upType, cgBtn): (CGEventType, CGMouseButton) = btn == 1
                ? (.rightMouseUp, .right)
                : (btn == 2 ? (.otherMouseUp, .center) : (.leftMouseUp, .left))
            CGEvent(mouseEventSource: source, mouseType: upType, mouseCursorPosition: pt, mouseButton: cgBtn)?
                .post(tap: .cghidEventTap)
        }
        for code in keys {
            CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: false)?
                .post(tap: .cghidEventTap)
        }
    }

    func handlePointer(
        phase: String,
        u: Double,
        v: Double,
        buttonName: String,
        clickCount: Int,
        modifiers: [String],
        bounds: CGRect,
        pid: pid_t?,
        windowId: UInt32?,
        directed: Bool
    ) {
        guard AXIsProcessTrusted(), bounds.width > 1, bounds.height > 1 else { return }
        let clampedU = min(1.0, max(0.0, u))
        let clampedV = min(1.0, max(0.0, v))
        let globalPt = CGPoint(
            x: bounds.minX + clampedU * (bounds.width - 1),
            y: bounds.minY + clampedV * (bounds.height - 1)
        )

        if !directed, phase == "down", let pid {
            SurfaceInputBridge.focusWindow(pid: pid, windowId: windowId, bounds: bounds)
        }

        let btnIndex = buttonName == "right" ? 1 : (buttonName == "middle" ? 2 : 0)
        let cgBtn: CGMouseButton = btnIndex == 1 ? .right : (btnIndex == 2 ? .center : .left)

        let eventType: CGEventType
        switch phase {
        case "down":
            eventType = btnIndex == 1 ? .rightMouseDown : (btnIndex == 2 ? .otherMouseDown : .leftMouseDown)
            lock.lock()
            heldButtons.insert(btnIndex)
            lastPoint = globalPt
            lock.unlock()
        case "up":
            eventType = btnIndex == 1 ? .rightMouseUp : (btnIndex == 2 ? .otherMouseUp : .leftMouseUp)
            lock.lock()
            heldButtons.remove(btnIndex)
            lastPoint = globalPt
            lock.unlock()
        default:
            lock.lock()
            let dragging = heldButtons.contains(btnIndex) || !heldButtons.isEmpty
            lastPoint = globalPt
            lock.unlock()
            if dragging {
                eventType = btnIndex == 1 ? .rightMouseDragged : (btnIndex == 2 ? .otherMouseDragged : .leftMouseDragged)
            } else {
                eventType = .mouseMoved
            }
        }

        guard let ev = CGEvent(mouseEventSource: source, mouseType: eventType, mouseCursorPosition: globalPt, mouseButton: cgBtn) else {
            return
        }
        ev.flags = SurfaceInputBridge.eventFlags(from: modifiers)
        if phase == "down" || phase == "up" {
            ev.setIntegerValueField(.mouseEventClickState, value: Int64(max(1, min(3, clickCount))))
        }
        if directed, let pid {
            ev.postToPid(pid)
        } else {
            ev.post(tap: .cghidEventTap)
        }
    }

    func handleWheel(
        u: Double,
        v: Double,
        deltaX: Double,
        deltaY: Double,
        bounds: CGRect,
        pid: pid_t?,
        directed: Bool
    ) {
        guard AXIsProcessTrusted(), bounds.width > 1, bounds.height > 1 else { return }
        let globalPt = CGPoint(
            x: bounds.minX + min(1.0, max(0.0, u)) * (bounds.width - 1),
            y: bounds.minY + min(1.0, max(0.0, v)) * (bounds.height - 1)
        )
        let dy = Int32(max(-2400, min(2400, -deltaY)).rounded())
        let dx = Int32(max(-2400, min(2400, -deltaX)).rounded())
        guard let ev = CGEvent(
            scrollWheelEvent2Source: source,
            units: .pixel,
            wheelCount: 2,
            wheel1: dy,
            wheel2: dx,
            wheel3: 0
        ) else { return }
        ev.location = globalPt
        ev.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
        if directed, let pid {
            ev.postToPid(pid)
        } else {
            ev.post(tap: .cghidEventTap)
        }
    }

    func handleKey(
        phase: String,
        key: String,
        modifiers: [String],
        pid: pid_t?,
        windowId: UInt32?,
        bounds: CGRect,
        directed: Bool
    ) {
        guard AXIsProcessTrusted() else { return }
        guard let code = SurfaceInputBridge.virtualKeyCode(for: key) else {
            if phase != "up" && key.count == 1 && modifiers.isEmpty {
                commitText(key, pid: pid, windowId: windowId, bounds: bounds, directed: directed)
            }
            return
        }
        if !directed, phase != "up", let pid {
            SurfaceInputBridge.focusWindow(pid: pid, windowId: windowId, bounds: bounds)
        }
        let flags = SurfaceInputBridge.eventFlags(from: modifiers)
        let phases: [Bool] = phase == "tap" ? [true, false] : [phase == "down"]
        for isDown in phases {
            lock.lock()
            if isDown { heldKeys.insert(code) } else { heldKeys.remove(code) }
            lock.unlock()
            guard let ev = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: isDown) else { continue }
            ev.flags = flags
            if directed, let pid {
                ev.postToPid(pid)
            } else {
                ev.post(tap: .cghidEventTap)
            }
        }
    }

    func commitText(_ text: String, pid: pid_t?, windowId: UInt32?, bounds: CGRect, directed: Bool) {
        guard AXIsProcessTrusted(), !text.isEmpty else { return }
        if !directed, let pid {
            SurfaceInputBridge.focusWindow(pid: pid, windowId: windowId, bounds: bounds)
        }
        if text.count > 64 || text.contains("\n") {
            SurfaceInputBridge.pasteTextTransactional(text, pid: pid, directed: directed)
            return
        }
        let utf16 = Array(text.utf16)
        var offset = 0
        while offset < utf16.count {
            let end = min(utf16.count, offset + 16)
            let slice = Array(utf16[offset..<end])
            for down in [true, false] {
                guard let ev = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down) else { continue }
                ev.flags = []
                ev.keyboardSetUnicodeString(stringLength: slice.count, unicodeString: slice)
                if directed, let pid {
                    ev.postToPid(pid)
                } else {
                    ev.post(tap: .cghidEventTap)
                }
            }
            offset = end
        }
    }
}

enum SurfaceInputBridge {
    static func focusWindow(pid: pid_t, windowId: UInt32?, bounds: CGRect) {
        if let app = NSRunningApplication(processIdentifier: pid), !app.isActive {
            app.unhide()
            app.activate()
        }
        let appEl = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(appEl, 0.1)
        var val: CFTypeRef?
        if AXUIElementCopyAttributeValue(appEl, kAXWindowsAttribute as CFString, &val) == .success,
           let wins = val as? [AXUIElement] {
            let matched = wins.first(where: { w in
                var posRef: CFTypeRef?
                guard AXUIElementCopyAttributeValue(w, kAXPositionAttribute as CFString, &posRef) == .success,
                      let pv = posRef, CFGetTypeID(pv) == AXValueGetTypeID() else { return false }
                var pt = CGPoint.zero
                guard AXValueGetValue(pv as! AXValue, .cgPoint, &pt) else { return false }
                return abs(pt.x - bounds.minX) < 16 && abs(pt.y - bounds.minY) < 16
            }) ?? wins.first
            if let matched {
                AXUIElementSetAttributeValue(matched, kAXMainAttribute as CFString, kCFBooleanTrue)
                AXUIElementPerformAction(matched, kAXRaiseAction as CFString)
            }
        }
    }

    static func performAxAction(elementId: String, action: String) -> Bool {
        guard AXIsProcessTrusted(), let el = SurfaceCatalogService.lookupAxElement(elementId) else {
            return false
        }
        if action == "focus" {
            return AXUIElementSetAttributeValue(el, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success
        }
        return AXUIElementPerformAction(el, kAXPressAction as CFString) == .success
    }

    static func pasteTextTransactional(_ text: String, pid: pid_t?, directed: Bool) {
        let board = NSPasteboard.general
        let previousText = board.string(forType: .string)
        let marker = NSPasteboard.PasteboardType("com.bottega.surface.transient." + UUID().uuidString)
        let item = NSPasteboardItem()
        item.setString(text, forType: .string)
        item.setData(Data(), forType: marker)
        board.clearContents()
        board.writeObjects([item])
        let changeAfterWrite = board.changeCount

        sendCommandV(pid: pid, directed: directed)
        restoreClipboardLater(board: board, expectedChange: changeAfterWrite, marker: marker, previousText: previousText)
    }

    static func writeClipboardAndOptionalPaste(
        text: String?,
        pngBase64: String?,
        filePaths: [String]?,
        triggerPaste: Bool,
        pid: pid_t?,
        windowId: UInt32?,
        bounds: CGRect,
        directed: Bool
    ) -> Bool {
        let board = NSPasteboard.general
        let previousText = triggerPaste ? board.string(forType: .string) : nil
        let marker = NSPasteboard.PasteboardType("com.bottega.surface.transient." + UUID().uuidString)

        if let paths = filePaths, !paths.isEmpty {
            let urls = paths.map { URL(fileURLWithPath: $0) as NSURL }
            board.clearContents()
            guard board.writeObjects(urls) else { return false }
        } else if let pngBase64, let pngData = Data(base64Encoded: pngBase64) {
            let item = NSPasteboardItem()
            item.setData(pngData, forType: .png)
            item.setData(Data(), forType: marker)
            board.clearContents()
            guard board.writeObjects([item]) else { return false }
        } else if let text {
            let item = NSPasteboardItem()
            item.setString(text, forType: .string)
            item.setData(Data(), forType: marker)
            board.clearContents()
            guard board.writeObjects([item]) else { return false }
        } else {
            return false
        }

        let changeAfterWrite = board.changeCount
        if triggerPaste, AXIsProcessTrusted() {
            if !directed, let pid {
                focusWindow(pid: pid, windowId: windowId, bounds: bounds)
            }
            sendCommandV(pid: pid, directed: directed)
            if filePaths == nil {
                restoreClipboardLater(board: board, expectedChange: changeAfterWrite, marker: marker, previousText: previousText)
            }
        }
        return true
    }

    static func readClipboardText() -> String? {
        NSPasteboard.general.string(forType: .string)
    }

    private static func sendCommandV(pid: pid_t?, directed: Bool) {
        let src = CGEventSource(stateID: .hidSystemState)
        for down in [true, false] {
            guard let ev = CGEvent(keyboardEventSource: src, virtualKey: 9, keyDown: down) else { continue }
            ev.flags = .maskCommand
            if directed, let pid {
                ev.postToPid(pid)
            } else {
                ev.post(tap: .cghidEventTap)
            }
        }
    }

    private static func restoreClipboardLater(
        board: NSPasteboard,
        expectedChange: Int,
        marker: NSPasteboard.PasteboardType,
        previousText: String?
    ) {
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(700)) {
            guard board.changeCount == expectedChange, board.types?.contains(marker) == true else { return }
            board.clearContents()
            if let previousText {
                board.setString(previousText, forType: .string)
            }
        }
    }

    static func eventFlags(from modifiers: [String]) -> CGEventFlags {
        var flags: CGEventFlags = []
        for mod in modifiers {
            switch mod.lowercased() {
            case "meta", "cmd", "command": flags.insert(.maskCommand)
            case "ctrl", "control": flags.insert(.maskControl)
            case "alt", "option": flags.insert(.maskAlternate)
            case "shift": flags.insert(.maskShift)
            default: break
            }
        }
        return flags
    }

    static func virtualKeyCode(for key: String) -> UInt16? {
        switch key.lowercased() {
        case "a": return 0
        case "s": return 1
        case "d": return 2
        case "f": return 3
        case "h": return 4
        case "g": return 5
        case "z": return 6
        case "x": return 7
        case "c": return 8
        case "v": return 9
        case "b": return 11
        case "q": return 12
        case "w": return 13
        case "e": return 14
        case "r": return 15
        case "y": return 16
        case "t": return 17
        case "1", "!": return 18
        case "2", "@": return 19
        case "3", "#": return 20
        case "4", "$": return 21
        case "6", "^": return 22
        case "5", "%": return 23
        case "=", "+": return 24
        case "9", "(": return 25
        case "7", "&": return 26
        case "-", "_": return 27
        case "8", "*": return 28
        case "0", ")": return 29
        case "]", "}": return 30
        case "o": return 31
        case "u": return 32
        case "[", "{": return 33
        case "i": return 34
        case "p": return 35
        case "enter", "return": return 36
        case "l": return 37
        case "j": return 38
        case "'", "\"": return 39
        case "k": return 40
        case ";", ":": return 41
        case "\\", "|": return 42
        case ",", "<": return 43
        case "/", "?": return 44
        case "n": return 45
        case "m": return 46
        case ".", ">": return 47
        case "tab": return 48
        case " ", "space": return 49
        case "`", "~": return 50
        case "backspace": return 51
        case "escape", "esc": return 53
        case "delete": return 117
        case "home": return 115
        case "end": return 119
        case "pageup": return 116
        case "pagedown": return 121
        case "arrowleft", "left": return 123
        case "arrowright", "right": return 124
        case "arrowdown", "down": return 125
        case "arrowup", "up": return 126
        default: return nil
        }
    }
}

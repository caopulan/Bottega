import AppKit
import Darwin
import Foundation

final class SurfaceHostAppDelegate: NSObject, NSApplicationDelegate {
    private var server: SurfaceHostHttpServer?
    private var statusItem: NSStatusItem?
    private var watchdogTimer: DispatchSourceTimer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        let env = ProcessInfo.processInfo.environment
        guard let token = env["BOTTEGA_SURFACE_HOST_TOKEN"], !token.isEmpty else {
            fputs("Missing BOTTEGA_SURFACE_HOST_TOKEN\n", stderr)
            exit(1)
        }
        let requestedPort = UInt16(env["BOTTEGA_SURFACE_HOST_PORT"] ?? "0") ?? 0
        let parentPid = Int32(env["BOTTEGA_SURFACE_PARENT_PID"] ?? "0") ?? 0

        do {
            let srv = try SurfaceHostHttpServer(port: requestedPort, token: token)
            srv.onActiveCountChanged = { [weak self] count in
                self?.updatePrivacyStatusItem(activeCount: count)
            }
            srv.start { actualPort in
                let readyLine = "BOTTEGA_SURFACE_HOST_READY port=\(actualPort) pid=\(getpid())\n"
                FileHandle.standardOutput.write(Data(readyLine.utf8))
            }
            self.server = srv
        } catch {
            fputs("Failed to start SurfaceHostHttpServer: \(error)\n", stderr)
            exit(1)
        }

        if parentPid > 0 {
            let timer = DispatchSource.makeTimerSource(queue: .main)
            timer.schedule(deadline: .now() + 2.0, repeating: 2.0)
            timer.setEventHandler { [weak self] in
                if kill(parentPid, 0) != 0 && errno == ESRCH {
                    self?.server?.stopAllStreams()
                    NSApp.terminate(nil)
                }
            }
            timer.resume()
            watchdogTimer = timer
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        server?.stopAllStreams()
    }

    private func updatePrivacyStatusItem(activeCount: Int) {
        if activeCount <= 0 {
            if let item = statusItem {
                NSStatusBar.system.removeStatusItem(item)
                statusItem = nil
            }
            return
        }
        if statusItem == nil {
            let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            let menu = NSMenu()
            let stopItem = NSMenuItem(
                title: "Stop All Remote App & Screen Streams",
                action: #selector(stopAllClicked),
                keyEquivalent: ""
            )
            stopItem.target = self
            menu.addItem(stopItem)
            item.menu = menu
            statusItem = item
        }
        statusItem?.button?.title = "Bottega Remote (\(activeCount))"
    }

    @objc private func stopAllClicked() {
        server?.stopAllStreams()
    }
}

let app = NSApplication.shared
let delegate = SurfaceHostAppDelegate()
app.delegate = delegate
app.run()

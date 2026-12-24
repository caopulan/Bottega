import AppKit
import CoreGraphics
import CryptoKit
import Foundation
import Network

final class LoopbackWsClient {
    private let connection: NWConnection
    private let capture: SurfaceCaptureSession
    private let inputTracker = SurfaceInputTracker()
    private var directedMode = false
    private var buffer = Data()
    private var closed = false
    var onClose: (() -> Void)?

    init(connection: NWConnection, capture: SurfaceCaptureSession, initialInputMode: String) {
        self.connection = connection
        self.capture = capture
        self.directedMode = initialInputMode == "directed"
    }

    func start() {
        capture.sendBinaryFrame = { [weak self] payload in
            self?.sendFrame(opcode: 0x02, payload: payload)
        }
        capture.sendJsonControl = { [weak self] obj in
            guard let json = try? JSONSerialization.data(withJSONObject: obj) else { return }
            self?.sendFrame(opcode: 0x01, payload: json)
        }
        Task {
            do {
                try await capture.start()
            } catch {
                capture.sendJsonControl?(["type": "streamError", "message": error.localizedDescription])
                close()
            }
        }
        readLoop()
    }

    func close() {
        guard !closed else { return }
        closed = true
        inputTracker.releaseAll()
        capture.stop()
        connection.cancel()
        onClose?()
    }

    private func sendFrame(opcode: UInt8, payload: Data) {
        guard !closed else { return }
        var frame = Data()
        frame.append(0x80 | (opcode & 0x0F))
        let len = payload.count
        if len < 126 {
            frame.append(UInt8(len))
        } else if len <= 65535 {
            frame.append(126)
            var be = UInt16(len).bigEndian
            withUnsafeBytes(of: &be) { frame.append(contentsOf: $0) }
        } else {
            frame.append(127)
            var be = UInt64(len).bigEndian
            withUnsafeBytes(of: &be) { frame.append(contentsOf: $0) }
        }
        frame.append(payload)
        connection.send(content: frame, completion: .contentProcessed { [weak self] err in
            if err != nil { self?.close() }
        })
    }

    private func readLoop() {
        connection.receive(minimumIncompleteLength: 2, maximumLength: 65536) { [weak self] data, _, isComplete, err in
            guard let self, !self.closed else { return }
            if let data, !data.isEmpty {
                self.buffer.append(data)
                self.consumeFrames()
            }
            if err != nil || isComplete {
                self.close()
                return
            }
            self.readLoop()
        }
    }

    private func consumeFrames() {
        while buffer.count >= 2 {
            let b0 = buffer[buffer.startIndex]
            let b1 = buffer[buffer.startIndex + 1]
            let opcode = b0 & 0x0F
            let masked = (b1 & 0x80) != 0
            var offset = 2
            var payloadLen = Int(b1 & 0x7F)

            if payloadLen == 126 {
                guard buffer.count >= 4 else { return }
                payloadLen = (Int(buffer[buffer.startIndex + 2]) << 8) | Int(buffer[buffer.startIndex + 3])
                offset = 4
            } else if payloadLen == 127 {
                guard buffer.count >= 10 else { return }
                var len64: UInt64 = 0
                for i in 0..<8 {
                    len64 = (len64 << 8) | UInt64(buffer[buffer.startIndex + 2 + i])
                }
                guard len64 <= 16_000_000 else { close(); return }
                payloadLen = Int(len64)
                offset = 10
            }

            let maskBytesCount = masked ? 4 : 0
            let totalNeeded = offset + maskBytesCount + payloadLen
            guard buffer.count >= totalNeeded else { return }

            var payload = Data(buffer[(buffer.startIndex + offset + maskBytesCount)..<(buffer.startIndex + totalNeeded)])
            if masked {
                let maskStart = buffer.startIndex + offset
                let m0 = buffer[maskStart]
                let m1 = buffer[maskStart + 1]
                let m2 = buffer[maskStart + 2]
                let m3 = buffer[maskStart + 3]
                let masks = [m0, m1, m2, m3]
                payload.withUnsafeMutableBytes { ptr in
                    guard let bytes = ptr.bindMemory(to: UInt8.self).baseAddress else { return }
                    for i in 0..<payloadLen {
                        bytes[i] ^= masks[i & 3]
                    }
                }
            }
            buffer.removeFirst(totalNeeded)

            switch opcode {
            case 0x08:
                close()
                return
            case 0x09:
                sendFrame(opcode: 0x0A, payload: payload)
            case 0x01, 0x02:
                handleTextControl(payload)
            default:
                break
            }
        }
    }

    private func handleTextControl(_ data: Data) {
        guard let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = msg["type"] as? String else { return }

        switch type {
        case "ack":
            let rawSeq = (msg["seq"] as? UInt32)
                ?? (msg["seq"] as? Int).map({ UInt32(max(0, $0)) })
                ?? (msg["sequence"] as? UInt32)
                ?? (msg["sequence"] as? Int).map({ UInt32(max(0, $0)) })
            if let seq = rawSeq {
                let q = (msg["decodeQueueSize"] as? Int) ?? 0
                capture.acknowledge(sequence: seq, decodeQueueSize: q)
            }
        case "requestKeyframe":
            capture.requestKeyframe()
        case "ping":
            sendFrame(opcode: 0x01, payload: Data("{\"type\":\"pong\"}".utf8))
        case "setInputMode":
            if let mode = msg["inputMode"] as? String {
                directedMode = (mode == "directed")
            }
        case "releaseAll":
            inputTracker.releaseAll()
        case "pointer":
            HumanActivityTracker.noteHumanInput()
            let geo = capture.refreshLiveGeometry()
            if let expectedRev = msg["geometryRevision"] as? Int,
               expectedRev > 0,
               UInt32(expectedRev) != geo.revision {
                return
            }
            let phase = (msg["action"] as? String) ?? (msg["phase"] as? String) ?? "move"
            let u = (msg["u"] as? Double) ?? 0.5
            let v = (msg["v"] as? Double) ?? 0.5
            let button = (msg["button"] as? String) ?? "left"
            let clickCount = (msg["clickCount"] as? Int) ?? 1
            let mods = (msg["modifiers"] as? [String]) ?? []
            inputTracker.handlePointer(
                phase: phase,
                u: u,
                v: v,
                buttonName: button,
                clickCount: clickCount,
                modifiers: mods,
                bounds: geo.bounds,
                pid: geo.pid,
                windowId: geo.windowId,
                directed: directedMode
            )
        case "wheel":
            HumanActivityTracker.noteHumanInput()
            let geo = capture.refreshLiveGeometry()
            let u = (msg["u"] as? Double) ?? 0.5
            let v = (msg["v"] as? Double) ?? 0.5
            let dx = (msg["deltaX"] as? Double) ?? 0.0
            let dy = (msg["deltaY"] as? Double) ?? 0.0
            inputTracker.handleWheel(
                u: u,
                v: v,
                deltaX: dx,
                deltaY: dy,
                bounds: geo.bounds,
                pid: geo.pid,
                directed: directedMode
            )
        case "key":
            HumanActivityTracker.noteHumanInput()
            let geo = capture.refreshLiveGeometry()
            let phase = (msg["action"] as? String) ?? (msg["phase"] as? String) ?? "tap"
            let key = (msg["key"] as? String) ?? ""
            let mods = (msg["modifiers"] as? [String]) ?? []
            inputTracker.handleKey(
                phase: phase,
                key: key,
                modifiers: mods,
                pid: geo.pid,
                windowId: geo.windowId,
                bounds: geo.bounds,
                directed: directedMode
            )
        case "commitText":
            if let text = msg["text"] as? String, !text.isEmpty {
                HumanActivityTracker.noteHumanInput()
                let geo = capture.refreshLiveGeometry()
                inputTracker.commitText(
                    text,
                    pid: geo.pid,
                    windowId: geo.windowId,
                    bounds: geo.bounds,
                    directed: directedMode
                )
            }
        case "clipboardWrite":
            HumanActivityTracker.noteHumanInput()
            let geo = capture.refreshLiveGeometry()
            let text = msg["text"] as? String
            let pngBase64 = msg["pngBase64"] as? String
            let filePaths = msg["filePaths"] as? [String]
            let paste = (msg["triggerPaste"] as? Bool) ?? false
            _ = SurfaceInputBridge.writeClipboardAndOptionalPaste(
                text: text,
                pngBase64: pngBase64,
                filePaths: filePaths,
                triggerPaste: paste,
                pid: geo.pid,
                windowId: geo.windowId,
                bounds: geo.bounds,
                directed: directedMode
            )
        case "clipboardRead":
            let text = SurfaceInputBridge.readClipboardText() ?? ""
            if let reply = try? JSONSerialization.data(withJSONObject: ["type": "clipboardContent", "text": text]) {
                sendFrame(opcode: 0x01, payload: reply)
            }
        default:
            break
        }
    }
}

final class SurfaceHostHttpServer: @unchecked Sendable {
    private let token: String
    private let listener: NWListener
    private var activeClients: [UUID: LoopbackWsClient] = [:]
    private var activeRtcSessions: [String: WebRtcSurfaceSession] = [:]
    private let lock = NSLock()
    var onActiveCountChanged: ((Int) -> Void)?

    private func registerRtcSession(_ session: WebRtcSurfaceSession, id: String) {
        let count = lock.withLock { () -> Int in
            activeRtcSessions[id] = session
            return activeClients.count + activeRtcSessions.count
        }
        DispatchQueue.main.async { [weak self] in
            self?.onActiveCountChanged?(count)
        }
    }

    private func unregisterRtcSession(id: String) -> WebRtcSurfaceSession? {
        let (removed, count) = lock.withLock { () -> (WebRtcSurfaceSession?, Int) in
            let old = activeRtcSessions.removeValue(forKey: id)
            return (old, activeClients.count + activeRtcSessions.count)
        }
        DispatchQueue.main.async { [weak self] in
            self?.onActiveCountChanged?(count)
        }
        return removed
    }

    private func snapshotAllRtcSessions() -> [[String: Any]] {
        let sessions = lock.withLock { Array(activeRtcSessions.values) }
        return sessions.map { $0.snapshotStats() }
    }

    private func lookupRtcSession(id: String) -> WebRtcSurfaceSession? {
        lock.withLock { activeRtcSessions[id] }
    }

    init(port: UInt16, token: String) throws {
        self.token = token
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcp)
        let endpointPort = port == 0 ? NWEndpoint.Port.any : (NWEndpoint.Port(rawValue: port) ?? .any)
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: endpointPort)
        params.acceptLocalOnly = true
        self.listener = try NWListener(using: params)
    }

    func start(onReady: @escaping (UInt16) -> Void) {
        listener.newConnectionHandler = { [weak self] conn in
            self?.acceptConnection(conn)
        }
        listener.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            if case .ready = state, let actualPort = self.listener.port?.rawValue {
                onReady(actualPort)
            }
        }
        listener.start(queue: .main)
    }

    func stopAllStreams() {
        lock.lock()
        let clients = Array(activeClients.values)
        let rtcSessions = Array(activeRtcSessions.values)
        activeClients.removeAll()
        activeRtcSessions.removeAll()
        lock.unlock()
        for client in clients {
            client.close()
        }
        for rtcSession in rtcSessions {
            rtcSession.close()
        }
        onActiveCountChanged?(0)
    }

    private func acceptConnection(_ conn: NWConnection) {
        conn.start(queue: .global(qos: .userInitiated))
        readHttpRequest(conn: conn, accumulated: Data())
    }

    private func readHttpRequest(conn: NWConnection, accumulated: Data) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] chunk, _, isComplete, err in
            guard let self else { conn.cancel(); return }
            if err != nil { conn.cancel(); return }
            var buf = accumulated
            if let chunk { buf.append(chunk) }
            let sep = Data("\r\n\r\n".utf8)
            guard let headerEnd = buf.range(of: sep) else {
                if isComplete || buf.count > 1_048_576 {
                    conn.cancel()
                    return
                }
                self.readHttpRequest(conn: conn, accumulated: buf)
                return
            }
            let headerData = buf[..<headerEnd.lowerBound]
            guard let headerStr = String(data: headerData, encoding: .utf8) else {
                conn.cancel()
                return
            }
            let lines = headerStr.components(separatedBy: "\r\n")
            guard let requestLine = lines.first else { conn.cancel(); return }
            let parts = requestLine.split(separator: " ")
            guard parts.count >= 2 else { conn.cancel(); return }
            let method = String(parts[0])
            let rawPath = String(parts[1])

            var headers: [String: String] = [:]
            for line in lines.dropFirst() {
                if let idx = line.firstIndex(of: ":") {
                    let k = line[..<idx].trimmingCharacters(in: .whitespaces).lowercased()
                    let v = line[line.index(after: idx)...].trimmingCharacters(in: .whitespaces)
                    headers[k] = v
                }
            }

            let contentLength = Int(headers["content-length"] ?? "0") ?? 0
            let bodyStart = headerEnd.upperBound
            let currentBodyLen = buf.count - bodyStart
            if currentBodyLen < contentLength {
                if isComplete || contentLength > 8_388_608 {
                    conn.cancel()
                    return
                }
                self.readHttpRequest(conn: conn, accumulated: buf)
                return
            }

            let body = contentLength > 0 ? Data(buf[bodyStart..<(bodyStart + contentLength)]) : Data()
            self.routeHttp(conn: conn, method: method, rawPath: rawPath, headers: headers, body: body)
        }
    }

    private func authorized(headers: [String: String], urlComponents: URLComponents?) -> Bool {
        if let auth = headers["authorization"], auth == "Bearer \(token)" {
            return true
        }
        if let qToken = urlComponents?.queryItems?.first(where: { $0.name == "token" })?.value, qToken == token {
            return true
        }
        return false
    }

    private func routeHttp(
        conn: NWConnection,
        method: String,
        rawPath: String,
        headers: [String: String],
        body: Data
    ) {
        let comps = URLComponents(string: "http://127.0.0.1" + rawPath)
        let path = comps?.path ?? rawPath

        guard authorized(headers: headers, urlComponents: comps) else {
            sendHttpJson(conn: conn, status: "401 Unauthorized", object: ["error": "unauthorized"])
            return
        }

        if headers["upgrade"]?.lowercased() == "websocket", path == "/stream" {
            guard let wsKey = headers["sec-websocket-key"] else {
                sendHttpJson(conn: conn, status: "400 Bad Request", object: ["error": "missing_ws_key"])
                return
            }
            let targetKind = comps?.queryItems?.first(where: { $0.name == "kind" })?.value ?? "app"
            let targetId = comps?.queryItems?.first(where: { $0.name == "id" })?.value ?? ""
            let codec = comps?.queryItems?.first(where: { $0.name == "codec" })?.value ?? "avc"
            let inputMode = comps?.queryItems?.first(where: { $0.name == "inputMode" })?.value ?? "hid"

            let magic = wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            let accept = Data(Insecure.SHA1.hash(data: Data(magic.utf8))).base64EncodedString()
            let handshake = [
                "HTTP/1.1 101 Switching Protocols",
                "Upgrade: websocket",
                "Connection: Upgrade",
                "Sec-WebSocket-Accept: \(accept)",
                "\r\n"
            ].joined(separator: "\r\n")

            conn.send(content: Data(handshake.utf8), completion: .contentProcessed { [weak self] err in
                guard let self, err == nil else { conn.cancel(); return }
                let capture = SurfaceCaptureSession(
                    targetKind: targetKind,
                    targetId: targetId,
                    preferJpeg: codec == "jpeg"
                )
                let clientId = UUID()
                let wsClient = LoopbackWsClient(connection: conn, capture: capture, initialInputMode: inputMode)
                wsClient.onClose = { [weak self] in
                    guard let self else { return }
                    self.lock.lock()
                    self.activeClients.removeValue(forKey: clientId)
                    let count = self.activeClients.count + self.activeRtcSessions.count
                    self.lock.unlock()
                    DispatchQueue.main.async { self.onActiveCountChanged?(count) }
                }
                self.lock.lock()
                self.activeClients[clientId] = wsClient
                let count = self.activeClients.count + self.activeRtcSessions.count
                self.lock.unlock()
                DispatchQueue.main.async { self.onActiveCountChanged?(count) }
                wsClient.start()
            })
            return
        }

        Task {
            await handleRestRoute(conn: conn, method: method, path: path, comps: comps, body: body)
        }
    }

    private func handleRestRoute(
        conn: NWConnection,
        method: String,
        path: String,
        comps: URLComponents?,
        body: Data
    ) async {
        switch (method, path) {
        case ("GET", "/health"):
            let perms = SurfaceCatalogService.permissions()
            sendCodable(conn: conn, value: perms)

        case ("GET", "/catalog"):
            let q = comps?.queryItems?.first(where: { $0.name == "query" })?.value
            let installed = comps?.queryItems?.first(where: { $0.name == "includeInstalled" })?.value == "1"
            let icons = comps?.queryItems?.first(where: { $0.name == "includeIcons" })?.value != "0"
            let catalog = await SurfaceCatalogService.collectCatalog(
                query: q,
                includeInstalled: installed,
                includeIcons: icons
            )
            sendCodable(conn: conn, value: catalog)

        case ("POST", "/permissions/request"):
            let obj = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            let kind = (obj?["permission"] as? String) ?? "screen-recording"
            sendHttpJson(conn: conn, status: "200 OK", object: ["ok": true])
            DispatchQueue.main.async {
                SurfaceCatalogService.requestPermission(kind: kind)
            }

        case ("POST", "/apps/launch"):
            let obj = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            let appId = (obj?["appId"] as? String) ?? ""
            if let launched = await SurfaceCatalogService.launchOrActivateApp(appIdOrName: appId) {
                sendHttpJson(conn: conn, status: "200 OK", object: [
                    "ok": true,
                    "appId": launched.appId,
                    "name": launched.name,
                    "pid": launched.pid
                ])
            } else {
                sendHttpJson(conn: conn, status: "404 Not Found", object: ["error": "app_not_found"])
            }

        case ("GET", "/snapshot"):
            let kind = comps?.queryItems?.first(where: { $0.name == "kind" })?.value ?? "app"
            let id = comps?.queryItems?.first(where: { $0.name == "id" })?.value ?? ""
            let includeImage = comps?.queryItems?.first(where: { $0.name == "includeImage" })?.value != "0"
            let includeAx = comps?.queryItems?.first(where: { $0.name == "includeAx" })?.value == "1"
            if let snap = await SurfaceCatalogService.captureSnapshot(
                targetKind: kind,
                targetId: id,
                includeImage: includeImage,
                includeAx: includeAx
            ) {
                sendCodable(conn: conn, value: snap)
            } else {
                sendHttpJson(conn: conn, status: "404 Not Found", object: ["error": "snapshot_unavailable"])
            }

        case ("POST", "/act"):
            if HumanActivityTracker.hasRecentHumanInput(withinMs: 6_000) {
                sendHttpJson(conn: conn, status: "409 Conflict", object: [
                    "ok": false,
                    "conflict": "human_active",
                    "error": "A human user is actively controlling a remote surface."
                ])
                return
            }
            guard let obj = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
                  let actionKind = obj["kind"] as? String else {
                sendHttpJson(conn: conn, status: "400 Bad Request", object: ["error": "invalid_action"])
                return
            }
            let targetKind = (obj["targetKind"] as? String) ?? "app"
            let targetId = (obj["targetId"] as? String) ?? ""
            let directed = ((obj["inputMode"] as? String) == "directed")
            let applied = await executeOneShotAction(
                actionKind: actionKind,
                payload: obj,
                targetKind: targetKind,
                targetId: targetId,
                directed: directed
            )
            sendHttpJson(conn: conn, status: "200 OK", object: ["ok": applied != nil, "appliedMode": applied ?? "none"])

        case ("POST", "/clipboard"):
            guard let obj = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else {
                sendHttpJson(conn: conn, status: "400 Bad Request", object: ["error": "invalid_payload"])
                return
            }
            let text = obj["text"] as? String
            let pngBase64 = obj["pngBase64"] as? String
            let filePaths = obj["filePaths"] as? [String]
            let paste = (obj["triggerPaste"] as? Bool) ?? false
            let targetId = (obj["targetId"] as? String) ?? ""
            let directed = ((obj["inputMode"] as? String) == "directed")
            let target = await resolveTargetWindowGeometry(targetKind: (obj["targetKind"] as? String) ?? "app", targetId: targetId)
            let ok = SurfaceInputBridge.writeClipboardAndOptionalPaste(
                text: text,
                pngBase64: pngBase64,
                filePaths: filePaths,
                triggerPaste: paste,
                pid: target.pid,
                windowId: target.windowId,
                bounds: target.bounds,
                directed: directed
            )
            sendHttpJson(conn: conn, status: "200 OK", object: ["ok": ok])

        case ("GET", "/rtc/capabilities"):
            let addrs = SurfaceHostNetwork.discoverAddresses(includeLoopback: true)
            sendHttpJson(conn: conn, status: "200 OK", object: [
                "supported": true,
                "codecs": SurfaceHostNetwork.supportedVideoCodecs,
                "tailscaleIps": addrs.tailscaleIps,
                "lanIps": addrs.lanIps,
                "candidateIps": addrs.candidateIps,
                "supportedFrameRates": [30, 60, 90, 120]
            ])

        case ("POST", "/rtc/offer"):
            guard let obj = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
                  let offerSdp = obj["sdp"] as? String, !offerSdp.isEmpty else {
                sendHttpJson(conn: conn, status: "400 Bad Request", object: ["error": "missing_sdp"])
                return
            }
            let targetKind = (obj["targetKind"] as? String) ?? "app"
            let targetId = (obj["targetId"] as? String) ?? ""
            let fps = (obj["fps"] as? Int) ?? 60
            let maxBitrateMbps = (obj["maxBitrateMbps"] as? Int) ?? 25
            let preferredCodec = obj["preferredCodec"] as? String
            let inputMode = (obj["inputMode"] as? String) ?? "hid"
            let overrideHostIps = obj["hostIps"] as? [String]
            let includeLoopback = (obj["includeLoopback"] as? Bool) ?? true

            do {
                let rtcSession = try WebRtcSurfaceSession(
                    targetKind: targetKind,
                    targetId: targetId,
                    fps: fps,
                    maxBitrateMbps: maxBitrateMbps,
                    initialInputMode: inputMode
                )
                let sid = rtcSession.sessionId
                rtcSession.onClose = { [weak self] closedId in
                    _ = self?.unregisterRtcSession(id: closedId)
                }
                let accepted = try await rtcSession.acceptOffer(
                    offerSdp: offerSdp,
                    preferredCodec: preferredCodec,
                    overrideHostIps: overrideHostIps,
                    includeLoopback: includeLoopback
                )
                registerRtcSession(rtcSession, id: sid)

                sendHttpJson(conn: conn, status: "200 OK", object: [
                    "rtcSessionId": sid,
                    "answerSdp": accepted.answerSdp,
                    "codec": accepted.negotiatedCodec,
                    "fps": rtcSession.requestedFps,
                    "candidateIps": accepted.candidateIps,
                    "udpPort": Int(accepted.udpPort),
                    "pointWidth": Int(rtcSession.liveBounds.width.rounded()),
                    "pointHeight": Int(rtcSession.liveBounds.height.rounded()),
                    "scaleFactor": rtcSession.scaleFactor,
                    "geometryRevision": Int(rtcSession.geometryRevision)
                ])
            } catch {
                sendHttpJson(conn: conn, status: "503 Service Unavailable", object: [
                    "error": error.localizedDescription
                ])
            }

        case ("GET", "/rtc/sessions"):
            sendHttpJson(conn: conn, status: "200 OK", object: ["sessions": snapshotAllRtcSessions()])

        case ("GET", let p) where p.hasPrefix("/rtc/sessions/"):
            let sid = String(p.dropFirst("/rtc/sessions/".count))
            guard let session = lookupRtcSession(id: sid) else {
                sendHttpJson(conn: conn, status: "404 Not Found", object: ["error": "rtc_session_not_found"])
                return
            }
            sendHttpJson(conn: conn, status: "200 OK", object: session.snapshotStats())

        case ("DELETE", let p) where p.hasPrefix("/rtc/sessions/"):
            let sid = String(p.dropFirst("/rtc/sessions/".count))
            let session = unregisterRtcSession(id: sid)
            session?.close()
            sendHttpJson(conn: conn, status: "200 OK", object: ["ok": true])

        case ("POST", "/stop-all"):
            stopAllStreams()
            sendHttpJson(conn: conn, status: "200 OK", object: ["ok": true])

        default:
            sendHttpJson(conn: conn, status: "404 Not Found", object: ["error": "not_found"])
        }
    }

    private func resolveTargetWindowGeometry(targetKind: String, targetId: String) async -> (bounds: CGRect, pid: pid_t?, windowId: UInt32?) {
        if let resolved = try? await SurfaceCatalogService.resolveCaptureTarget(targetKind: targetKind, targetId: targetId) {
            return (resolved.globalBounds, resolved.pid, resolved.primaryWindowId)
        }
        if targetKind == "display" {
            let catalog = await SurfaceCatalogService.collectCatalog(query: nil, includeInstalled: false, includeIcons: false)
            if let d = catalog.displays.first(where: { $0.displayId == targetId }) ?? catalog.displays.first {
                return (CGRect(x: 0, y: 0, width: d.width, height: d.height), nil, nil)
            }
            return (CGRect(x: 0, y: 0, width: 1440, height: 900), nil, nil)
        }
        let rawWindows = (CGWindowListCopyWindowInfo([.excludeDesktopElements], kCGNullWindowID) as? [[CFString: Any]]) ?? []
        for info in rawWindows {
            guard let pid = info[kCGWindowOwnerPID] as? pid_t,
                  let wid = info[kCGWindowNumber] as? UInt32,
                  let dict = info[kCGWindowBounds] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: dict),
                  rect.width >= 100, rect.height >= 80 else { continue }
            if targetKind == "window", String(wid) == targetId {
                return (rect, pid, wid)
            }
            if targetKind == "app",
               let app = NSRunningApplication(processIdentifier: pid),
               app.bundleIdentifier == targetId {
                return (rect, pid, wid)
            }
        }
        return (CGRect(x: 0, y: 0, width: 1280, height: 800), nil, nil)
    }

    private func executeOneShotAction(
        actionKind: String,
        payload: [String: Any],
        targetKind: String,
        targetId: String,
        directed: Bool
    ) async -> String? {
        if (actionKind == "press" || actionKind == "focus"),
           let elId = payload["elementId"] as? String {
            if SurfaceInputBridge.performAxAction(elementId: elId, action: actionKind) {
                return "ax"
            }
            return nil
        }

        let target = await resolveTargetWindowGeometry(targetKind: targetKind, targetId: targetId)
        let tracker = SurfaceInputTracker()
        let modeName = directed ? "directed" : "hid"

        switch actionKind {
        case "click":
            let u = (payload["u"] as? Double) ?? 0.5
            let v = (payload["v"] as? Double) ?? 0.5
            let btn = (payload["button"] as? String) ?? "left"
            let count = (payload["clickCount"] as? Int) ?? 1
            tracker.handlePointer(phase: "down", u: u, v: v, buttonName: btn, clickCount: count, modifiers: [], bounds: target.bounds, pid: target.pid, windowId: target.windowId, directed: directed)
            tracker.handlePointer(phase: "up", u: u, v: v, buttonName: btn, clickCount: count, modifiers: [], bounds: target.bounds, pid: target.pid, windowId: target.windowId, directed: directed)
            return modeName
        case "scroll":
            let u = (payload["u"] as? Double) ?? 0.5
            let v = (payload["v"] as? Double) ?? 0.5
            let dx = (payload["deltaX"] as? Double) ?? 0
            let dy = (payload["deltaY"] as? Double) ?? 0
            tracker.handleWheel(u: u, v: v, deltaX: dx, deltaY: dy, bounds: target.bounds, pid: target.pid, directed: directed)
            return modeName
        case "type":
            guard let text = payload["text"] as? String, !text.isEmpty else { return nil }
            tracker.commitText(text, pid: target.pid, windowId: target.windowId, bounds: target.bounds, directed: directed)
            return modeName
        case "key":
            guard let key = payload["key"] as? String, !key.isEmpty else { return nil }
            let mods = (payload["modifiers"] as? [String]) ?? []
            tracker.handleKey(phase: "tap", key: key, modifiers: mods, pid: target.pid, windowId: target.windowId, bounds: target.bounds, directed: directed)
            return modeName
        default:
            return nil
        }
    }

    private func sendCodable<T: Encodable>(conn: NWConnection, value: T) {
        guard let json = try? JSONEncoder().encode(value) else {
            sendHttpJson(conn: conn, status: "500 Internal Server Error", object: ["error": "encode_failed"])
            return
        }
        sendHttpBytes(conn: conn, status: "200 OK", contentType: "application/json", body: json)
    }

    private func sendHttpJson(conn: NWConnection, status: String, object: [String: Any]) {
        let data = (try? JSONSerialization.data(withJSONObject: object)) ?? Data("{}".utf8)
        sendHttpBytes(conn: conn, status: status, contentType: "application/json", body: data)
    }

    private func sendHttpBytes(conn: NWConnection, status: String, contentType: String, body: Data) {
        let header = [
            "HTTP/1.1 \(status)",
            "Content-Type: \(contentType)",
            "Content-Length: \(body.count)",
            "Cache-Control: no-store",
            "Connection: close",
            "\r\n"
        ].joined(separator: "\r\n")
        var payload = Data(header.utf8)
        payload.append(body)
        conn.send(content: payload, completion: .contentProcessed { _ in
            conn.cancel()
        })
    }
}

import AppKit
import CoreGraphics
import CoreMedia
import CoreVideo
import Darwin
import Foundation
import ScreenCaptureKit
import VideoToolbox

enum SurfaceHostNetwork {
    struct DiscoveredAddresses: Codable {
        let tailscaleIps: [String]
        let lanIps: [String]
        let candidateIps: [String]
    }

    static func discoverAddresses(includeLoopback: Bool = true) -> DiscoveredAddresses {
        var ifaddrPtr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddrPtr) == 0, let firstAddr = ifaddrPtr else {
            let fallback = includeLoopback ? ["127.0.0.1"] : []
            return DiscoveredAddresses(tailscaleIps: [], lanIps: [], candidateIps: fallback)
        }
        defer { freeifaddrs(firstAddr) }

        var tailscaleV4: [String] = []
        var tailscaleV6: [String] = []
        var lanV4: [String] = []
        var lanV6: [String] = []

        var cursor: UnsafeMutablePointer<ifaddrs>? = firstAddr
        while let current = cursor {
            defer { cursor = current.pointee.ifa_next }
            let flags = Int32(current.pointee.ifa_flags)
            guard (flags & IFF_UP) != 0, (flags & IFF_LOOPBACK) == 0,
                  let sa = current.pointee.ifa_addr else {
                continue
            }

            let family = Int32(sa.pointee.sa_family)
            if family == AF_INET {
                let sin = sa.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee }
                let addrHost = UInt32(bigEndian: sin.sin_addr.s_addr)
                let b0 = (addrHost >> 24) & 0xFF
                let b1 = (addrHost >> 16) & 0xFF
                // Skip loopback (127/8), link-local (169.254/16), unspecified (0/8), and benchmark/proxy Fake-IP TUNs (198.18.0.0/15)
                if b0 == 127 || (b0 == 169 && b1 == 254) || b0 == 0 || (b0 == 198 && (b1 == 18 || b1 == 19)) {
                    continue
                }
                var buf = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
                var rawAddr = sin.sin_addr
                guard inet_ntop(AF_INET, &rawAddr, &buf, socklen_t(INET_ADDRSTRLEN)) != nil else {
                    continue
                }
                let ip = String(cString: buf)
                // Tailscale CGNAT range: 100.64.0.0/10
                if b0 == 100 && (b1 & 0xC0) == 64 {
                    if !tailscaleV4.contains(ip) { tailscaleV4.append(ip) }
                } else {
                    if !lanV4.contains(ip) { lanV4.append(ip) }
                }
            } else if family == AF_INET6 {
                let sin6 = sa.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { $0.pointee }
                let bytes = withUnsafeBytes(of: sin6.sin6_addr) { Array($0) }
                guard bytes.count == 16 else { continue }
                // Skip loopback (::1) and link-local (fe80::/10)
                if bytes.dropLast().allSatisfy({ $0 == 0 }) && bytes[15] == 1 { continue }
                if bytes[0] == 0xFE && (bytes[1] & 0xC0) == 0x80 { continue }

                var buf = [CChar](repeating: 0, count: Int(INET6_ADDRSTRLEN))
                var rawAddr = sin6.sin6_addr
                guard inet_ntop(AF_INET6, &rawAddr, &buf, socklen_t(INET6_ADDRSTRLEN)) != nil else {
                    continue
                }
                let ip = String(cString: buf)
                // Tailscale ULA range: fd7a:115c:a1e0::/48
                if bytes[0] == 0xFD && bytes[1] == 0x7A && bytes[2] == 0x11 &&
                    bytes[3] == 0x5C && bytes[4] == 0xA1 && bytes[5] == 0xE0 {
                    if !tailscaleV6.contains(ip) { tailscaleV6.append(ip) }
                } else {
                    if !lanV6.contains(ip) { lanV6.append(ip) }
                }
            }
        }

        let tailscaleIps = tailscaleV4 + tailscaleV6
        let lanIps = lanV4 + Array(lanV6.prefix(2))
        var candidates: [String] = []
        for ip in tailscaleIps + lanIps {
            if !candidates.contains(ip) { candidates.append(ip) }
        }
        if includeLoopback && !candidates.contains("127.0.0.1") {
            candidates.append("127.0.0.1")
        }
        return DiscoveredAddresses(
            tailscaleIps: tailscaleIps,
            lanIps: lanIps,
            candidateIps: candidates
        )
    }

    static var supportedVideoCodecs: [String] {
        if VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC) {
            return ["H265", "H264"]
        }
        return ["H264"]
    }
}

enum HumanActivityTracker {
    private static let lock = NSLock()
    private static var lastHumanInputUptimeNs: UInt64 = 0

    static func noteHumanInput() {
        let now = DispatchTime.now().uptimeNanoseconds
        lock.lock()
        lastHumanInputUptimeNs = now
        lock.unlock()
    }

    static func hasRecentHumanInput(withinMs: UInt64 = 6_000) -> Bool {
        let now = DispatchTime.now().uptimeNanoseconds
        lock.lock()
        let last = lastHumanInputUptimeNs
        lock.unlock()
        guard last > 0, now >= last else { return false }
        return (now - last) < (withinMs * 1_000_000)
    }
}

private final class WebRtcCallbackBox: @unchecked Sendable {
    private let lock = NSLock()
    private weak var _session: WebRtcSurfaceSession?

    init(session: WebRtcSurfaceSession) {
        self._session = session
    }

    var session: WebRtcSurfaceSession? {
        lock.lock()
        defer { lock.unlock() }
        return _session
    }

    func detach() {
        lock.lock()
        _session = nil
        lock.unlock()
    }
}

private func bottegaWebRtcVTCallback(
    outputCallbackRefCon: UnsafeMutableRawPointer?,
    sourceFrameRefCon: UnsafeMutableRawPointer?,
    status: OSStatus,
    infoFlags: VTEncodeInfoFlags,
    sampleBuffer: CMSampleBuffer?
) {
    guard let outputCallbackRefCon else { return }
    let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(outputCallbackRefCon).takeUnretainedValue()
    guard let session = box.session else { return }
    let refBits = UInt64(UInt(bitPattern: sourceFrameRefCon))
    let wasForcedKey = (refBits & 1) != 0
    let rtpTs90k = UInt32(truncatingIfNeeded: refBits >> 32)
    if status != noErr || infoFlags.contains(.frameDropped) || sampleBuffer == nil {
        if wasForcedKey || status != noErr {
            session.requestKeyframe()
        }
        return
    }
    session.handleEncodedSampleBuffer(sampleBuffer!, rtpTs90k: rtpTs90k)
}

final class WebRtcSurfaceSession: NSObject, SCStreamDelegate, SCStreamOutput {
    private static let settleIntervalsMs: [Int] = [28, 35, 45, 55, 65, 80, 95, 110, 120]

    let sessionId: String
    let targetKind: String
    let targetId: String
    let requestedFps: Int
    var onClose: ((String) -> Void)?

    private let workQueue = DispatchQueue(label: "com.bottega.surface-host.webrtc", qos: .userInteractive)
    private let encodeLock = NSLock()
    private let packetizeLock = NSLock()
    private let stateLock = NSLock()

    private var rtc: OpaquePointer?
    private var callbackBox: WebRtcCallbackBox?
    private var callbackBoxRef: Unmanaged<WebRtcCallbackBox>?

    private var vtSession: VTCompressionSession?
    private var vtBox: WebRtcCallbackBox?
    private var vtBoxRef: Unmanaged<WebRtcCallbackBox>?
    private var vtWidth: Int32 = 0
    private var vtHeight: Int32 = 0
    private var vtLowLatency = false
    private var isHEVC = false

    private var scStream: SCStream?
    private var inputTracker = SurfaceInputTracker()
    private var directedMode: Bool
    private var closed = false
    private var connected = false

    private(set) var targetPid: pid_t?
    private(set) var activeWindowId: UInt32?
    private(set) var activeDisplay: SCDisplay?
    private(set) var activeScApp: SCRunningApplication?
    private(set) var liveBounds: CGRect = CGRect(x: 0, y: 0, width: 1280, height: 800)
    private(set) var scaleFactor: Double = 2.0
    private(set) var codedWidth: Int = 1280
    private(set) var codedHeight: Int = 800
    private(set) var geometryRevision: UInt32 = 1

    private var forceNextKeyframe = true
    private var targetBitrateBps: Int = 12_000_000
    private var maxBitrateCapBps: Int
    private var pendingBitrateBps: Int?
    private var isSettleFrame = false
    private var latestPixelBuffer: CVPixelBuffer?
    private var settleStageIndex = 0
    private var settleWorkItem: DispatchWorkItem?
    private var viewportMonitorTimer: DispatchSourceTimer?
    private var livenessTimer: DispatchSourceTimer?
    private var createdUptimeNs: UInt64 = DispatchTime.now().uptimeNanoseconds
    private var contiguousScratch: [UInt8] = []
    private var lastPtsNs: Int64 = 0

    init(
        sessionId: String = UUID().uuidString.lowercased(),
        targetKind: String,
        targetId: String,
        fps: Int,
        maxBitrateMbps: Int,
        initialInputMode: String
    ) throws {
        self.sessionId = sessionId
        self.targetKind = targetKind
        self.targetId = targetId
        self.requestedFps = [30, 60, 90, 120].contains(fps) ? fps : 60
        self.maxBitrateCapBps = max(2_000_000, min(60_000_000, maxBitrateMbps * 1_000_000))
        self.targetBitrateBps = min(self.maxBitrateCapBps, 12_000_000)
        self.directedMode = (initialInputMode == "directed")
        super.init()

        let box = WebRtcCallbackBox(session: self)
        let boxRef = Unmanaged.passRetained(box)
        self.callbackBox = box
        self.callbackBoxRef = boxRef

        var cfg = tailrtc_config_t()
        cfg.user_data = boxRef.toOpaque()
        cfg.on_connected = { userData in
            guard let userData else { return }
            let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(userData).takeUnretainedValue()
            box.session?.handleRtcConnected()
        }
        cfg.on_disconnected = { userData in
            guard let userData else { return }
            let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(userData).takeUnretainedValue()
            box.session?.close()
        }
        cfg.on_request_keyframe = { userData in
            guard let userData else { return }
            let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(userData).takeUnretainedValue()
            box.session?.requestKeyframe()
        }
        cfg.on_target_bitrate = { userData, bps in
            guard let userData else { return }
            let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(userData).takeUnretainedValue()
            box.session?.handleTargetBitrate(Int(bps))
        }
        cfg.on_datachannel_open = { userData, _ in
            guard let userData else { return }
            let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(userData).takeUnretainedValue()
            box.session?.handleDataChannelOpened()
        }
        cfg.on_datachannel_message = { userData, ptr, len in
            guard let userData, let ptr, len > 0, len <= 1_048_576 else { return }
            let box = Unmanaged<WebRtcCallbackBox>.fromOpaque(userData).takeUnretainedValue()
            let payload = Data(bytes: ptr, count: len)
            box.session?.handleDataChannelMessage(payload)
        }
        cfg.max_bitrate_bps = UInt32(self.maxBitrateCapBps)
        cfg.min_bitrate_bps = 400_000
        cfg.mtu = 1200
        cfg.tailscale_only = 0

        guard let created = tailrtc_create(&cfg) else {
            box.detach()
            boxRef.release()
            self.callbackBox = nil
            self.callbackBoxRef = nil
            throw NSError(
                domain: "SurfaceHostWebRtc",
                code: 500,
                userInfo: [NSLocalizedDescriptionKey: "Failed to initialize TailRTC engine"]
            )
        }
        self.rtc = created
    }

    deinit {
        close()
    }

    func acceptOffer(
        offerSdp: String,
        preferredCodec: String?,
        overrideHostIps: [String]?,
        includeLoopback: Bool = true
    ) async throws -> (answerSdp: String, negotiatedCodec: String, candidateIps: [String], udpPort: UInt16) {
        guard let activeRtc = rtc else {
            throw NSError(domain: "SurfaceHostWebRtc", code: 500, userInfo: [NSLocalizedDescriptionKey: "Session closed"])
        }

        let wantHevc: Bool = {
            let pref = (preferredCodec ?? "H265").uppercased()
            let supportsHw = VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC)
            return supportsHw && (pref == "H265" || pref == "HEVC")
        }()
        let codecPref = wantHevc ? "H265" : "H264"
        codecPref.withCString { cStr in
            tailrtc_set_preferred_codec(activeRtc, cStr)
        }
        tailrtc_set_prefer_h265_main10(activeRtc, 0)
        tailrtc_set_tailscale_only(activeRtc, 0)

        let discovered = SurfaceHostNetwork.discoverAddresses(includeLoopback: includeLoopback)
        let candidateIps = (overrideHostIps?.isEmpty == false) ? overrideHostIps! : discovered.candidateIps
        guard !candidateIps.isEmpty else {
            throw NSError(domain: "SurfaceHostWebRtc", code: 503, userInfo: [NSLocalizedDescriptionKey: "No network interfaces available for WebRTC ICE"])
        }

        var answerBuf = [CChar](repeating: 0, count: 16384)
        let rc: Int32 = offerSdp.withCString { offerCStr in
            let cStrings: [UnsafeMutablePointer<CChar>?] = candidateIps.map { strdup($0) }
            defer {
                for ptr in cStrings {
                    if let ptr { free(ptr) }
                }
            }
            return cStrings.withUnsafeBufferPointer { buf in
                buf.baseAddress!.withMemoryRebound(to: UnsafePointer<CChar>?.self, capacity: candidateIps.count) { hostPtrs in
                    tailrtc_handle_offer(
                        activeRtc,
                        offerCStr,
                        hostPtrs,
                        candidateIps.count,
                        &answerBuf,
                        answerBuf.count
                    )
                }
            }
        }

        guard rc == 0 else {
            throw NSError(
                domain: "SurfaceHostWebRtc",
                code: 400,
                userInfo: [NSLocalizedDescriptionKey: "TailRTC rejected SDP offer (code \(rc))"]
            )
        }

        var stats = tailrtc_stats_t()
        tailrtc_get_stats(activeRtc, &stats)
        self.isHEVC = (stats.negotiated_codec == TAILRTC_CODEC_H265)
        let negotiatedName = self.isHEVC ? "H265" : "H264"
        let udpPort = tailrtc_local_port(activeRtc)
        let answerSdp = String(cString: answerBuf)

        try await startCapture()
        startLivenessMonitor()

        return (answerSdp, negotiatedName, candidateIps, udpPort)
    }

    func snapshotStats() -> [String: Any] {
        packetizeLock.lock()
        guard let activeRtc = rtc else {
            packetizeLock.unlock()
            return ["connected": false, "sessionId": sessionId]
        }
        var st = tailrtc_stats_t()
        tailrtc_get_stats(activeRtc, &st)
        let port = tailrtc_local_port(activeRtc)
        packetizeLock.unlock()

        return [
            "sessionId": sessionId,
            "connected": st.connected != 0,
            "iceConnected": st.ice_connected != 0,
            "dtlsConnected": st.dtls_connected != 0,
            "dataChannelOpen": st.datachannel_open != 0,
            "codec": st.negotiated_codec == TAILRTC_CODEC_H265 ? "H265" : "H264",
            "fps": requestedFps,
            "width": codedWidth,
            "height": codedHeight,
            "pointWidth": Int(liveBounds.width.rounded()),
            "pointHeight": Int(liveBounds.height.rounded()),
            "rttMs": st.rtt_ms,
            "targetBitrateBps": st.target_bitrate_bps,
            "framesSent": st.frames_sent,
            "keyframesSent": st.keyframes_sent,
            "bytesSent": st.bytes_sent,
            "nackCount": st.nack_count,
            "retransmittedPackets": st.retransmitted_packets_sent,
            "udpPort": port
        ]
    }

    func close() {
        stateLock.lock()
        if closed {
            stateLock.unlock()
            return
        }
        closed = true
        stateLock.unlock()

        viewportMonitorTimer?.cancel()
        viewportMonitorTimer = nil
        livenessTimer?.cancel()
        livenessTimer = nil

        workQueue.async { [weak self] in
            self?.settleWorkItem?.cancel()
            self?.settleWorkItem = nil
            self?.latestPixelBuffer = nil
        }

        inputTracker.releaseAll()

        let activeStream = scStream
        scStream = nil
        activeStream?.stopCapture(completionHandler: nil)

        encodeLock.lock()
        let oldVt = vtSession
        let oldVtBox = vtBox
        let oldVtBoxRef = vtBoxRef
        vtSession = nil
        vtBox = nil
        vtBoxRef = nil
        encodeLock.unlock()

        oldVtBox?.detach()
        if let oldVt { VTCompressionSessionInvalidate(oldVt) }
        oldVtBoxRef?.release()

        packetizeLock.lock()
        let oldRtc = rtc
        rtc = nil
        packetizeLock.unlock()

        callbackBox?.detach()
        if let oldRtc { tailrtc_destroy(oldRtc) }
        callbackBoxRef?.release()
        callbackBox = nil
        callbackBoxRef = nil

        onClose?(sessionId)
    }

    func requestKeyframe() {
        stateLock.lock()
        forceNextKeyframe = true
        stateLock.unlock()

        workQueue.async { [weak self] in
            guard let self, !self.isClosed, let pb = self.latestPixelBuffer else { return }
            self.encodePixelBuffer(pb, forceKey: true, settle: false)
        }
    }

    private var isClosed: Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return closed
    }

    private func handleRtcConnected() {
        stateLock.lock()
        connected = true
        forceNextKeyframe = true
        stateLock.unlock()
        requestKeyframe()
    }

    private func handleDataChannelOpened() {
        sendControlJson([
            "type": "geometryChanged",
            "pointWidth": Int(liveBounds.width.rounded()),
            "pointHeight": Int(liveBounds.height.rounded()),
            "scaleFactor": scaleFactor,
            "geometryRevision": geometryRevision,
            "codec": isHEVC ? "H265" : "H264",
            "fps": requestedFps
        ])
        requestKeyframe()
    }

    private func handleTargetBitrate(_ bps: Int) {
        guard bps > 0 else { return }
        stateLock.lock()
        let clamped = max(400_000, min(maxBitrateCapBps, bps))
        targetBitrateBps = clamped
        pendingBitrateBps = clamped
        stateLock.unlock()
    }

    private func sendControlJson(_ obj: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: obj),
              let str = String(data: data, encoding: .utf8) else { return }
        packetizeLock.lock()
        defer { packetizeLock.unlock() }
        guard let activeRtc = rtc else { return }
        _ = str.withCString { cStr in
            tailrtc_send_datachannel(activeRtc, cStr, str.utf8.count)
        }
    }

    private func startLivenessMonitor() {
        let timer = DispatchSource.makeTimerSource(queue: workQueue)
        timer.schedule(deadline: .now() + .seconds(3), repeating: .seconds(3))
        timer.setEventHandler { [weak self] in
            guard let self, !self.isClosed else { return }
            self.packetizeLock.lock()
            guard let activeRtc = self.rtc else {
                self.packetizeLock.unlock()
                return
            }
            var st = tailrtc_stats_t()
            tailrtc_get_stats(activeRtc, &st)
            self.packetizeLock.unlock()

            let elapsedNs = DispatchTime.now().uptimeNanoseconds - self.createdUptimeNs
            if st.connected == 0 && elapsedNs > 18_000_000_000 {
                self.close()
            }
        }
        livenessTimer = timer
        timer.resume()
    }

    private func startCapture() async throws {
        if targetKind == "synthetic",
           ProcessInfo.processInfo.environment["BOTTEGA_SURFACE_SYNTHETIC_TEST"] == "1" {
            liveBounds = CGRect(x: 0, y: 0, width: 640, height: 400)
            scaleFactor = 2.0
            codedWidth = 640
            codedHeight = 400
            startSyntheticFrames()
            return
        }

        let resolved = try await SurfaceCatalogService.resolveCaptureTarget(
            targetKind: targetKind,
            targetId: targetId
        )
        self.targetPid = resolved.pid
        self.activeWindowId = resolved.primaryWindowId
        self.activeDisplay = resolved.display
        self.activeScApp = resolved.scApp
        self.liveBounds = resolved.globalBounds
        self.scaleFactor = resolved.scaleFactor

        let dims = Self.computeCodedDimensions(points: liveBounds.size, scale: scaleFactor)
        self.codedWidth = dims.width
        self.codedHeight = dims.height

        let cfg = SCStreamConfiguration()
        cfg.width = codedWidth
        cfg.height = codedHeight
        if let sourceRect = resolved.displayLocalSourceRect {
            cfg.sourceRect = sourceRect
        }
        cfg.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        cfg.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(requestedFps))
        cfg.queueDepth = requestedFps >= 90 ? 5 : 3
        cfg.capturesAudio = false
        cfg.showsCursor = (targetKind == "display")
        if #available(macOS 14.0, *) {
            cfg.captureResolution = .best
        }

        let stream = SCStream(filter: resolved.filter, configuration: cfg, delegate: self)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: workQueue)
        self.scStream = stream
        try await stream.startCapture()

        if targetKind == "app", resolved.scApp != nil, resolved.display != nil {
            startAppViewportMonitor()
        }
    }

    private func startAppViewportMonitor() {
        let timer = DispatchSource.makeTimerSource(queue: workQueue)
        timer.schedule(deadline: .now() + .milliseconds(220), repeating: .milliseconds(220))
        timer.setEventHandler { [weak self] in
            guard let self, !self.isClosed,
                  let pid = self.targetPid,
                  let display = self.activeDisplay,
                  let stream = self.scStream else { return }
            guard let next = SurfaceCatalogService.computeAppUnionBoundsOnDisplay(
                pid: pid,
                displayFrame: display.frame
            ) else { return }

            let moved = abs(next.globalBounds.minX - self.liveBounds.minX) > 2
                || abs(next.globalBounds.minY - self.liveBounds.minY) > 2
            let resized = abs(next.globalBounds.width - self.liveBounds.width) > 3
                || abs(next.globalBounds.height - self.liveBounds.height) > 3
            guard moved || resized else { return }

            self.liveBounds = next.globalBounds
            if let wid = next.primaryWindowId {
                self.activeWindowId = wid
            }
            self.geometryRevision &+= 1
            let dims = Self.computeCodedDimensions(points: next.globalBounds.size, scale: self.scaleFactor)
            self.codedWidth = dims.width
            self.codedHeight = dims.height

            let cfg = SCStreamConfiguration()
            cfg.width = dims.width
            cfg.height = dims.height
            cfg.sourceRect = next.displayLocalRect
            cfg.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
            cfg.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(self.requestedFps))
            cfg.queueDepth = self.requestedFps >= 90 ? 5 : 3
            cfg.capturesAudio = false
            cfg.showsCursor = false
            if #available(macOS 14.0, *) {
                cfg.captureResolution = .best
            }
            stream.updateConfiguration(cfg) { [weak self] err in
                guard let self, err == nil else { return }
                self.requestKeyframe()
            }
            self.sendControlJson([
                "type": "geometryChanged",
                "pointWidth": Int(self.liveBounds.width.rounded()),
                "pointHeight": Int(self.liveBounds.height.rounded()),
                "scaleFactor": self.scaleFactor,
                "geometryRevision": self.geometryRevision,
                "codec": self.isHEVC ? "H265" : "H264",
                "fps": self.requestedFps
            ])
        }
        viewportMonitorTimer = timer
        timer.resume()
    }

    private func startSyntheticFrames() {
        for idx in 0..<24 {
            workQueue.asyncAfter(deadline: .now() + .milliseconds(idx * 25)) { [weak self] in
                guard let self, !self.isClosed else { return }
                var pb: CVPixelBuffer?
                let attrs: [CFString: Any] = [
                    kCVPixelBufferCGImageCompatibilityKey: true,
                    kCVPixelBufferCGBitmapContextCompatibilityKey: true,
                    kCVPixelBufferIOSurfacePropertiesKey: [:]
                ]
                guard CVPixelBufferCreate(
                    kCFAllocatorDefault,
                    self.codedWidth,
                    self.codedHeight,
                    kCVPixelFormatType_32BGRA,
                    attrs as CFDictionary,
                    &pb
                ) == kCVReturnSuccess, let pixelBuffer = pb else { return }
                CVPixelBufferLockBaseAddress(pixelBuffer, [])
                if let base = CVPixelBufferGetBaseAddress(pixelBuffer) {
                    let bpr = CVPixelBufferGetBytesPerRow(pixelBuffer)
                    let ptr = base.assumingMemoryBound(to: UInt8.self)
                    for y in 0..<self.codedHeight {
                        for x in 0..<self.codedWidth {
                            let off = y * bpr + x * 4
                            ptr[off + 0] = UInt8((x + idx * 13) & 0xFF)
                            ptr[off + 1] = UInt8((y + idx * 7) & 0xFF)
                            ptr[off + 2] = 200
                            ptr[off + 3] = 255
                        }
                    }
                }
                CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
                self.latestPixelBuffer = pixelBuffer
                self.encodePixelBuffer(pixelBuffer, forceKey: idx == 0, settle: false)
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        sendControlJson(["type": "streamError", "message": error.localizedDescription])
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of outputType: SCStreamOutputType) {
        guard !isClosed, outputType == .screen, CMSampleBufferIsValid(sampleBuffer) else { return }
        guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let info = attachments.first else { return }

        if let rawStatus = info[.status] as? Int,
           let status = SCFrameStatus(rawValue: rawStatus),
           status != .complete && status != .started {
            return
        }

        if targetKind == "window",
           let contentRectDict = info[.contentRect] as? NSDictionary,
           let contentRect = CGRect(dictionaryRepresentation: contentRectDict),
           contentRect.width >= 32, contentRect.height >= 32 {
            if abs(contentRect.width - liveBounds.size.width) > 2 || abs(contentRect.height - liveBounds.size.height) > 2 {
                liveBounds.size = contentRect.size
                geometryRevision &+= 1
                sendControlJson([
                    "type": "geometryChanged",
                    "pointWidth": Int(liveBounds.width.rounded()),
                    "pointHeight": Int(liveBounds.height.rounded()),
                    "scaleFactor": scaleFactor,
                    "geometryRevision": geometryRevision
                ])
            }
        }

        stateLock.lock()
        let forceKey = forceNextKeyframe
        forceNextKeyframe = false
        stateLock.unlock()

        if let dirty = info[.dirtyRects] as? [NSDictionary], dirty.isEmpty, !forceKey {
            return
        }

        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        latestPixelBuffer = pixelBuffer
        encodePixelBuffer(pixelBuffer, forceKey: forceKey, settle: false)
        armPostMotionSettle()
    }

    private func armPostMotionSettle() {
        settleWorkItem?.cancel()
        settleStageIndex = 0
        scheduleNextSettleStage()
    }

    private func scheduleNextSettleStage() {
        guard settleStageIndex < Self.settleIntervalsMs.count else { return }
        let delayMs = Self.settleIntervalsMs[settleStageIndex]
        settleStageIndex += 1
        let item = DispatchWorkItem { [weak self] in
            guard let self, !self.isClosed, let pb = self.latestPixelBuffer else { return }
            self.encodePixelBuffer(pb, forceKey: false, settle: true)
            self.scheduleNextSettleStage()
        }
        settleWorkItem = item
        workQueue.asyncAfter(deadline: .now() + .milliseconds(delayMs), execute: item)
    }

    private func ensureEncoderLocked(width: Int32, height: Int32) -> VTCompressionSession? {
        let evenW = max(64, width & ~1)
        let evenH = max(64, height & ~1)
        if let vtSession, vtWidth == evenW && vtHeight == evenH {
            return vtSession
        }

        let oldVt = vtSession
        let oldBox = vtBox
        let oldRef = vtBoxRef
        vtSession = nil
        vtBox = nil
        vtBoxRef = nil
        oldBox?.detach()
        if let oldVt { VTCompressionSessionInvalidate(oldVt) }
        oldRef?.release()

        let codecType: CMVideoCodecType = isHEVC ? kCMVideoCodecType_HEVC : kCMVideoCodecType_H264
        let useLowLatency = !isHEVC
        let box = WebRtcCallbackBox(session: self)
        let boxRef = Unmanaged.passRetained(box)

        var created: VTCompressionSession?
        var appliedLowLatency = useLowLatency

        if useLowLatency {
            let llSpec: [CFString: Any] = [
                kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: true,
                kVTVideoEncoderSpecification_EnableLowLatencyRateControl: true
            ]
            let st = VTCompressionSessionCreate(
                allocator: nil,
                width: evenW,
                height: evenH,
                codecType: codecType,
                encoderSpecification: llSpec as CFDictionary,
                imageBufferAttributes: nil,
                compressedDataAllocator: nil,
                outputCallback: bottegaWebRtcVTCallback,
                refcon: boxRef.toOpaque(),
                compressionSessionOut: &created
            )
            if st != noErr || created == nil {
                appliedLowLatency = false
                created = nil
            }
        }

        if created == nil {
            let hwSpec: [CFString: Any] = [
                kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: true
            ]
            let st = VTCompressionSessionCreate(
                allocator: nil,
                width: evenW,
                height: evenH,
                codecType: codecType,
                encoderSpecification: hwSpec as CFDictionary,
                imageBufferAttributes: nil,
                compressedDataAllocator: nil,
                outputCallback: bottegaWebRtcVTCallback,
                refcon: boxRef.toOpaque(),
                compressionSessionOut: &created
            )
            if st != noErr || created == nil {
                created = nil
                _ = VTCompressionSessionCreate(
                    allocator: nil,
                    width: evenW,
                    height: evenH,
                    codecType: codecType,
                    encoderSpecification: nil,
                    imageBufferAttributes: nil,
                    compressedDataAllocator: nil,
                    outputCallback: bottegaWebRtcVTCallback,
                    refcon: boxRef.toOpaque(),
                    compressionSessionOut: &created
                )
            }
        }

        guard let encoder = created else {
            box.detach()
            boxRef.release()
            return nil
        }

        let profile: CFString = isHEVC ? kVTProfileLevel_HEVC_Main_AutoLevel : kVTProfileLevel_H264_High_AutoLevel
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_ProfileLevel, value: profile)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_MaxFrameDelayCount, value: 0 as CFNumber)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_PrioritizeEncodingSpeedOverQuality, value: kCFBooleanTrue)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_ExpectedFrameRate, value: requestedFps as CFNumber)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: (requestedFps * 60) as CFNumber)
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, value: 60 as CFNumber)
        applyBitrateToSession(encoder, bps: targetBitrateBps, settle: false, pixels: Int(evenW) * Int(evenH), lowLatency: appliedLowLatency)
        VTCompressionSessionPrepareToEncodeFrames(encoder)

        vtSession = encoder
        vtBox = box
        vtBoxRef = boxRef
        vtWidth = evenW
        vtHeight = evenH
        vtLowLatency = appliedLowLatency
        codedWidth = Int(evenW)
        codedHeight = Int(evenH)
        return encoder
    }

    private func applyBitrateToSession(
        _ encoder: VTCompressionSession,
        bps: Int,
        settle: Bool,
        pixels: Int,
        lowLatency: Bool
    ) {
        let floorBps: Int
        if settle {
            floorBps = pixels > 2560 * 1440 ? 5_500_000 : (pixels > 1920 * 1080 ? 3_800_000 : 2_600_000)
        } else {
            floorBps = 400_000
        }
        let effective = min(maxBitrateCapBps, max(floorBps, settle ? bps : Int(Double(bps) * 0.85)))
        VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_AverageBitRate, value: effective as CFNumber)
        if !lowLatency {
            let windowSec = 0.5
            let mult = settle ? 2.0 : 1.5
            let byteLimit = max(32_000, Int(Double(effective) / 8.0 * mult * windowSec))
            let limits: [NSNumber] = [NSNumber(value: byteLimit), NSNumber(value: windowSec)]
            VTSessionSetProperty(encoder, key: kVTCompressionPropertyKey_DataRateLimits, value: limits as CFArray)
        }
    }

    private func encodePixelBuffer(_ pixelBuffer: CVPixelBuffer, forceKey: Bool, settle: Bool) {
        let rawW = Int32(CVPixelBufferGetWidth(pixelBuffer))
        let rawH = Int32(CVPixelBufferGetHeight(pixelBuffer))
        guard rawW >= 32, rawH >= 32 else { return }

        encodeLock.lock()
        guard !isClosed, let encoder = ensureEncoderLocked(width: rawW, height: rawH) else {
            encodeLock.unlock()
            return
        }

        stateLock.lock()
        let pendingBps = pendingBitrateBps
        pendingBitrateBps = nil
        let currentBps = targetBitrateBps
        stateLock.unlock()

        if pendingBps != nil || settle != isSettleFrame {
            isSettleFrame = settle
            applyBitrateToSession(
                encoder,
                bps: pendingBps ?? currentBps,
                settle: settle,
                pixels: Int(vtWidth) * Int(vtHeight),
                lowLatency: vtLowLatency
            )
        }

        let nowNs = Int64(bitPattern: DispatchTime.now().uptimeNanoseconds)
        let minStepNs = Int64(1_000_000_000 / max(1, requestedFps))
        let ptsNs: Int64
        if lastPtsNs > 0 {
            let delta = max(1_000_000, min(500_000_000, nowNs > lastPtsNs ? (nowNs - lastPtsNs) : minStepNs))
            ptsNs = lastPtsNs + delta
        } else {
            ptsNs = max(1_000_000, nowNs)
        }
        lastPtsNs = ptsNs
        let lowLatency = vtLowLatency
        encodeLock.unlock()

        _ = lowLatency
        let pts = CMTime(value: ptsNs, timescale: 1_000_000_000)
        let dur = CMTime(value: minStepNs, timescale: 1_000_000_000)
        let rtpTs90k = UInt32(truncatingIfNeeded: (UInt64(bitPattern: ptsNs) &* 90) / 1_000_000)
        let refBits = (UInt64(rtpTs90k) << 32) | (forceKey ? 1 : 0)
        let frameProps: CFDictionary? = forceKey
            ? ([kVTEncodeFrameOptionKey_ForceKeyFrame: kCFBooleanTrue!] as CFDictionary)
            : nil

        let st = VTCompressionSessionEncodeFrame(
            encoder,
            imageBuffer: pixelBuffer,
            presentationTimeStamp: pts,
            duration: dur,
            frameProperties: frameProps,
            sourceFrameRefcon: UnsafeMutableRawPointer(bitPattern: UInt(truncatingIfNeeded: refBits)),
            infoFlagsOut: nil
        )
        if st != noErr && forceKey {
            stateLock.lock()
            forceNextKeyframe = true
            stateLock.unlock()
        }
    }

    fileprivate func handleEncodedSampleBuffer(_ sample: CMSampleBuffer, rtpTs90k: UInt32) {
        guard let block = CMSampleBufferGetDataBuffer(sample),
              let format = CMSampleBufferGetFormatDescription(sample) else { return }

        var isKeyframe = true
        if let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]],
           let first = attachments.first,
           let notSync = first[kCMSampleAttachmentKey_NotSync] as? Bool {
            isKeyframe = !notSync
        }

        let sampleIsHEVC = CMFormatDescriptionGetMediaSubType(format) == kCMVideoCodecType_HEVC

        var vpsPtr: UnsafePointer<UInt8>?
        var vpsLen = 0
        var spsPtr: UnsafePointer<UInt8>?
        var spsLen = 0
        var ppsPtr: UnsafePointer<UInt8>?
        var ppsLen = 0

        if isKeyframe {
            if sampleIsHEVC {
                var paramCount = 0
                _ = CMVideoFormatDescriptionGetHEVCParameterSetAtIndex(
                    format,
                    parameterSetIndex: 0,
                    parameterSetPointerOut: nil,
                    parameterSetSizeOut: nil,
                    parameterSetCountOut: &paramCount,
                    nalUnitHeaderLengthOut: nil
                )
                for idx in 0..<min(paramCount, 8) {
                    var p: UnsafePointer<UInt8>?
                    var l = 0
                    if CMVideoFormatDescriptionGetHEVCParameterSetAtIndex(
                        format,
                        parameterSetIndex: idx,
                        parameterSetPointerOut: &p,
                        parameterSetSizeOut: &l,
                        parameterSetCountOut: nil,
                        nalUnitHeaderLengthOut: nil
                    ) == noErr, let p, l >= 2 {
                        let nalType = (p[0] >> 1) & 0x3F
                        if nalType == 32 && vpsPtr == nil { vpsPtr = p; vpsLen = l }
                        else if nalType == 33 && spsPtr == nil { spsPtr = p; spsLen = l }
                        else if nalType == 34 && ppsPtr == nil { ppsPtr = p; ppsLen = l }
                    }
                }
            } else {
                _ = CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
                    format,
                    parameterSetIndex: 0,
                    parameterSetPointerOut: &spsPtr,
                    parameterSetSizeOut: &spsLen,
                    parameterSetCountOut: nil,
                    nalUnitHeaderLengthOut: nil
                )
                _ = CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
                    format,
                    parameterSetIndex: 1,
                    parameterSetPointerOut: &ppsPtr,
                    parameterSetSizeOut: &ppsLen,
                    parameterSetCountOut: nil,
                    nalUnitHeaderLengthOut: nil
                )
            }
        }

        var lenAtOffset = 0
        var totalLen = 0
        var dataPtr: UnsafeMutablePointer<CChar>?
        let ptrStatus = CMBlockBufferGetDataPointer(
            block,
            atOffset: 0,
            lengthAtOffsetOut: &lenAtOffset,
            totalLengthOut: &totalLen,
            dataPointerOut: &dataPtr
        )
        let isContiguous = (ptrStatus == kCMBlockBufferNoErr && dataPtr != nil && lenAtOffset == totalLen && totalLen > 0)
        if !isContiguous {
            totalLen = CMBlockBufferGetDataLength(block)
            guard totalLen > 0 else { return }
        }

        packetizeLock.lock()
        defer { packetizeLock.unlock() }
        guard let activeRtc = rtc else { return }

        var frame = tailrtc_video_frame_t()
        frame.codec = sampleIsHEVC ? TAILRTC_CODEC_H265 : TAILRTC_CODEC_H264
        frame.len = totalLen
        frame.is_avcc = 1
        frame.rtp_timestamp_90khz = rtpTs90k
        frame.is_keyframe = isKeyframe ? 1 : 0
        frame.vps = vpsPtr
        frame.vps_len = vpsLen
        frame.sps = spsPtr
        frame.sps_len = spsLen
        frame.pps = ppsPtr
        frame.pps_len = ppsLen

        let sendRc: Int32
        if isContiguous, let dataPtr {
            sendRc = dataPtr.withMemoryRebound(to: UInt8.self, capacity: totalLen) { u8Ptr in
                frame.data = UnsafePointer(u8Ptr)
                return tailrtc_send_video_frame_ex(activeRtc, &frame)
            }
        } else {
            if contiguousScratch.count < totalLen {
                contiguousScratch = [UInt8](repeating: 0, count: totalLen)
            }
            let copied = contiguousScratch.withUnsafeMutableBytes { dst in
                CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: totalLen, destination: dst.baseAddress!)
            }
            guard copied == kCMBlockBufferNoErr else { return }
            sendRc = contiguousScratch.withUnsafeBufferPointer { buf in
                frame.data = buf.baseAddress
                return tailrtc_send_video_frame_ex(activeRtc, &frame)
            }
        }

        if sendRc == 0 {
            stateLock.lock()
            forceNextKeyframe = true
            stateLock.unlock()
        }
    }

    private func currentLiveGeometry() -> (bounds: CGRect, pid: pid_t?, windowId: UInt32?, revision: UInt32) {
        if targetKind == "window", let wid = activeWindowId {
            let raw = (CGWindowListCopyWindowInfo([.optionIncludingWindow], wid) as? [[CFString: Any]])?.first
            if let dict = raw?[kCGWindowBounds] as? NSDictionary,
               let rect = CGRect(dictionaryRepresentation: dict),
               rect.width > 10, rect.height > 10 {
                if abs(rect.width - liveBounds.width) > 1 || abs(rect.height - liveBounds.height) > 1 {
                    liveBounds = rect
                    geometryRevision &+= 1
                } else {
                    liveBounds = rect
                }
            }
        } else if targetKind == "app", let pid = targetPid, let display = activeDisplay {
            if let union = SurfaceCatalogService.computeAppUnionBoundsOnDisplay(pid: pid, displayFrame: display.frame) {
                liveBounds = union.globalBounds
                if let wid = union.primaryWindowId {
                    activeWindowId = wid
                }
            }
        }
        return (liveBounds, targetPid, activeWindowId, geometryRevision)
    }

    private func handleDataChannelMessage(_ data: Data) {
        guard let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = msg["type"] as? String else { return }

        switch type {
        case "requestKeyframe":
            requestKeyframe()
        case "ping":
            var reply: [String: Any] = ["type": "pong"]
            if let ts = msg["ts"] { reply["ts"] = ts }
            sendControlJson(reply)
        case "setInputMode":
            if let mode = msg["inputMode"] as? String {
                directedMode = (mode == "directed")
            }
        case "releaseAll":
            inputTracker.releaseAll()
        case "pointer":
            HumanActivityTracker.noteHumanInput()
            let geo = currentLiveGeometry()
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
            let geo = currentLiveGeometry()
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
            let geo = currentLiveGeometry()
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
                let geo = currentLiveGeometry()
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
            let geo = currentLiveGeometry()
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
            sendControlJson(["type": "clipboardContent", "text": text])
        default:
            break
        }
    }

    static func computeCodedDimensions(points: CGSize, scale: Double) -> (width: Int, height: Int) {
        let s = max(1.0, min(2.0, scale))
        var w = points.width * s
        var h = points.height * s
        let maxSide = 3840.0
        if max(w, h) > maxSide {
            let factor = maxSide / max(w, h)
            w *= factor
            h *= factor
        }
        if w * h > 8_294_400 {
            let factor = sqrt(8_294_400 / (w * h))
            w *= factor
            h *= factor
        }
        return (max(64, Int(w.rounded()) & ~1), max(64, Int(h.rounded()) & ~1))
    }
}

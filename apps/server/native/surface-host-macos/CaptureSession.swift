import AppKit
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation
import ScreenCaptureKit

final class SurfaceCaptureSession: NSObject, SCStreamDelegate, SCStreamOutput {
    let targetKind: String
    let targetId: String
    let preferJpeg: Bool

    private let workQueue = DispatchQueue(label: "com.bottega.surface-host.capture", qos: .userInteractive)
    private var stream: SCStream?
    private var avcEncoder: HardwareAvcEncoder?
    private var closed = false

    private(set) var targetPid: pid_t?
    private(set) var activeWindowId: UInt32?
    private(set) var activeDisplay: SCDisplay?
    private(set) var liveBounds: CGRect = CGRect(x: 0, y: 0, width: 1280, height: 800)
    private(set) var scaleFactor: Double = 2.0
    private(set) var codedWidth: Int = 1280
    private(set) var codedHeight: Int = 800
    private(set) var streamEpoch: UInt32 = 1
    private(set) var geometryRevision: UInt32 = 1

    private var sequence: UInt32 = 0
    private var forceNextKeyframe = true
    private var sentConfigForEpoch: UInt32 = 0
    private var lastAckedSequence: UInt32 = 0
    private var maxInFlightWindow: UInt32 = 8
    private var latestPixelBuffer: CVPixelBuffer?
    private var idlePolishTimer: DispatchWorkItem?
    private var appViewportTimer: DispatchSourceTimer?
    private var idlePolishedForSeq: UInt32 = 0

    var sendBinaryFrame: ((Data) -> Void)?
    var sendJsonControl: (([String: Any]) -> Void)?

    init(targetKind: String, targetId: String, preferJpeg: Bool) {
        self.targetKind = targetKind
        self.targetId = targetId
        self.preferJpeg = preferJpeg
        super.init()
    }

    func start() async throws {
        if targetKind == "synthetic",
           ProcessInfo.processInfo.environment["BOTTEGA_SURFACE_SYNTHETIC_TEST"] == "1" {
            startSyntheticTestFrames()
            return
        }

        let resolved = try await SurfaceCatalogService.resolveCaptureTarget(
            targetKind: targetKind,
            targetId: targetId
        )
        let filter = resolved.filter
        targetPid = resolved.pid
        activeWindowId = resolved.primaryWindowId
        activeDisplay = resolved.display
        liveBounds = resolved.globalBounds
        scaleFactor = resolved.scaleFactor

        let dims = Self.computeCodedDimensions(points: liveBounds.size, scale: scaleFactor)
        codedWidth = dims.width
        codedHeight = dims.height

        if !preferJpeg {
            let encoder = HardwareAvcEncoder(width: codedWidth, height: codedHeight)
            encoder?.onEncodedFrame = { [weak self] avcc, isKey, codec, avcC in
                self?.emitAvcFrame(avcc: avcc, isKey: isKey, codec: codec, avcC: avcC)
            }
            avcEncoder = encoder
        }

        let cfg = SCStreamConfiguration()
        cfg.width = codedWidth
        cfg.height = codedHeight
        if let sourceRect = resolved.displayLocalSourceRect {
            cfg.sourceRect = sourceRect
        }
        cfg.pixelFormat = kCVPixelFormatType_32BGRA
        cfg.minimumFrameInterval = CMTime(value: 1, timescale: 60)
        cfg.queueDepth = 3
        cfg.capturesAudio = false
        cfg.showsCursor = targetKind == "display"
        if #available(macOS 14.0, *) {
            cfg.captureResolution = .best
        }

        let scStream = SCStream(filter: filter, configuration: cfg, delegate: self)
        try scStream.addStreamOutput(self, type: .screen, sampleHandlerQueue: workQueue)
        stream = scStream
        try await scStream.startCapture()

        if targetKind == "app", resolved.scApp != nil, resolved.display != nil {
            startAppViewportMonitor()
        }

        if preferJpeg {
            emitStreamConfig(codec: "jpeg", avcC: nil)
        }
    }

    private func startSyntheticTestFrames() {
        liveBounds = CGRect(x: 0, y: 0, width: 640, height: 400)
        scaleFactor = 2.0
        codedWidth = 640
        codedHeight = 400
        if !preferJpeg {
            let encoder = HardwareAvcEncoder(width: codedWidth, height: codedHeight)
            encoder?.onEncodedFrame = { [weak self] avcc, isKey, codec, avcC in
                self?.emitAvcFrame(avcc: avcc, isKey: isKey, codec: codec, avcC: avcC)
            }
            avcEncoder = encoder
        }
        for frameIdx in 0..<12 {
            workQueue.asyncAfter(deadline: .now() + .milliseconds(frameIdx * 35)) { [weak self] in
                guard let self, !self.closed else { return }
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
                            ptr[off + 0] = UInt8((x + frameIdx * 17) & 0xFF)
                            ptr[off + 1] = UInt8((y + frameIdx * 9) & 0xFF)
                            ptr[off + 2] = 220
                            ptr[off + 3] = 255
                        }
                    }
                }
                CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
                self.latestPixelBuffer = pixelBuffer
                let inFlight = self.sequence >= self.lastAckedSequence ? (self.sequence - self.lastAckedSequence) : 0
                if inFlight >= self.maxInFlightWindow && frameIdx > 0 { return }
                if self.preferJpeg || self.avcEncoder == nil {
                    self.emitJpegFrame(pixelBuffer)
                } else {
                    self.avcEncoder?.encode(pixelBuffer, forceKeyframe: frameIdx == 0)
                }
                self.scheduleIdleLosslessPolish()
            }
        }
    }

    private func startAppViewportMonitor() {
        let timer = DispatchSource.makeTimerSource(queue: workQueue)
        timer.schedule(deadline: .now() + .milliseconds(250), repeating: .milliseconds(250))
        timer.setEventHandler { [weak self] in
            guard let self, !self.closed,
                  let pid = self.targetPid,
                  let display = self.activeDisplay,
                  let scStream = self.stream else { return }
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
            let cfg = SCStreamConfiguration()
            cfg.width = dims.width
            cfg.height = dims.height
            cfg.sourceRect = next.displayLocalRect
            cfg.pixelFormat = kCVPixelFormatType_32BGRA
            cfg.minimumFrameInterval = CMTime(value: 1, timescale: 60)
            cfg.queueDepth = 3
            cfg.capturesAudio = false
            cfg.showsCursor = false
            if #available(macOS 14.0, *) {
                cfg.captureResolution = .best
            }
            scStream.updateConfiguration(cfg) { [weak self] err in
                if err == nil {
                    self?.forceNextKeyframe = true
                }
            }
            self.sendJsonControl?([
                "type": "geometryChanged",
                "pointWidth": Int(self.liveBounds.width.rounded()),
                "pointHeight": Int(self.liveBounds.height.rounded()),
                "scaleFactor": self.scaleFactor,
                "geometryRevision": self.geometryRevision
            ])
        }
        appViewportTimer = timer
        timer.resume()
    }

    func stop() {
        workQueue.sync {
            closed = true
            appViewportTimer?.cancel()
            appViewportTimer = nil
            idlePolishTimer?.cancel()
            idlePolishTimer = nil
            latestPixelBuffer = nil
            avcEncoder?.invalidate()
            avcEncoder = nil
        }
        let active = stream
        stream = nil
        active?.stopCapture(completionHandler: nil)
    }

    func requestKeyframe() {
        workQueue.async { [weak self] in
            guard let self, !self.closed else { return }
            self.forceNextKeyframe = true
            if let buf = self.latestPixelBuffer {
                if self.preferJpeg || self.avcEncoder == nil {
                    self.emitJpegFrame(buf)
                } else {
                    self.avcEncoder?.encode(buf, forceKeyframe: true)
                }
            }
        }
    }

    func acknowledge(sequence ackSeq: UInt32, decodeQueueSize: Int) {
        workQueue.async { [weak self] in
            guard let self else { return }
            if ackSeq > self.lastAckedSequence {
                self.lastAckedSequence = ackSeq
            }
            self.maxInFlightWindow = decodeQueueSize > 3 ? 3 : 10
        }
    }

    func refreshLiveGeometry() -> (bounds: CGRect, pid: pid_t?, windowId: UInt32?, revision: UInt32) {
        if targetKind == "app", let pid = targetPid, let display = activeDisplay {
            if let union = SurfaceCatalogService.computeAppUnionBoundsOnDisplay(pid: pid, displayFrame: display.frame) {
                liveBounds = union.globalBounds
                if let wid = union.primaryWindowId {
                    activeWindowId = wid
                }
            }
        } else if let wid = activeWindowId {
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
        }
        return (liveBounds, targetPid, activeWindowId, geometryRevision)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        sendJsonControl?([
            "type": "streamError",
            "message": error.localizedDescription
        ])
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of outputType: SCStreamOutputType) {
        guard !closed, outputType == .screen, CMSampleBufferIsValid(sampleBuffer) else { return }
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
                sendJsonControl?([
                    "type": "geometryChanged",
                    "pointWidth": Int(liveBounds.width.rounded()),
                    "pointHeight": Int(liveBounds.height.rounded()),
                    "scaleFactor": scaleFactor,
                    "geometryRevision": geometryRevision
                ])
            }
        }

        if let dirty = info[.dirtyRects] as? [NSDictionary], dirty.isEmpty, sequence > 0, !forceNextKeyframe {
            return
        }

        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        latestPixelBuffer = pixelBuffer

        let inFlight = sequence >= lastAckedSequence ? (sequence - lastAckedSequence) : 0
        if inFlight >= maxInFlightWindow && !forceNextKeyframe {
            return
        }

        let forceKey = forceNextKeyframe
        forceNextKeyframe = false

        if preferJpeg || avcEncoder == nil {
            emitJpegFrame(pixelBuffer)
        } else {
            let bufW = CVPixelBufferGetWidth(pixelBuffer)
            let bufH = CVPixelBufferGetHeight(pixelBuffer)
            if let enc = avcEncoder, (abs(enc.width - bufW) > 2 || abs(enc.height - bufH) > 2) {
                enc.invalidate()
                codedWidth = bufW & ~1
                codedHeight = bufH & ~1
                streamEpoch &+= 1
                let replacement = HardwareAvcEncoder(width: codedWidth, height: codedHeight)
                replacement?.onEncodedFrame = { [weak self] avcc, isKey, codec, avcC in
                    self?.emitAvcFrame(avcc: avcc, isKey: isKey, codec: codec, avcC: avcC)
                }
                avcEncoder = replacement
                avcEncoder?.encode(pixelBuffer, forceKeyframe: true)
            } else {
                avcEncoder?.encode(pixelBuffer, forceKeyframe: forceKey)
            }
        }

        scheduleIdleLosslessPolish()
    }

    private func scheduleIdleLosslessPolish() {
        idlePolishTimer?.cancel()
        let targetSeq = sequence
        let task = DispatchWorkItem { [weak self] in
            guard let self, !self.closed,
                  let buf = self.latestPixelBuffer,
                  self.idlePolishedForSeq != self.sequence,
                  targetSeq <= self.sequence else { return }
            let baseSeq = self.sequence
            let w = CVPixelBufferGetWidth(buf)
            let h = CVPixelBufferGetHeight(buf)
            guard let png = StillImageEncoder.pngData(from: buf), png.count <= 6_000_000 else { return }
            self.idlePolishedForSeq = self.sequence
            let nowUs = UInt64(ProcessInfo.processInfo.systemUptime * 1_000_000)
            let packet = BinaryFrameHeader.pack(
                kind: .stillFrame,
                sequence: baseSeq,
                timestampUs: nowUs,
                geometryRevision: self.geometryRevision,
                width: w,
                height: h,
                scaleFactor: self.scaleFactor,
                payload: png
            )
            self.sendBinaryFrame?(packet)
        }
        idlePolishTimer = task
        workQueue.asyncAfter(deadline: .now() + .milliseconds(340), execute: task)
    }

    private func emitStreamConfig(codec _: String, avcC: Data?) {
        let nowUs = UInt64(ProcessInfo.processInfo.systemUptime * 1_000_000)
        let packet = BinaryFrameHeader.pack(
            kind: .config,
            sequence: sequence,
            timestampUs: nowUs,
            geometryRevision: geometryRevision,
            width: codedWidth,
            height: codedHeight,
            scaleFactor: scaleFactor,
            payload: avcC ?? Data()
        )
        sentConfigForEpoch = streamEpoch
        sendBinaryFrame?(packet)
    }

    private func emitAvcFrame(avcc: Data, isKey: Bool, codec: String, avcC: Data?) {
        workQueue.async { [weak self] in
            guard let self, !self.closed else { return }
            if isKey && (self.sentConfigForEpoch != self.streamEpoch || avcC != nil) {
                self.emitStreamConfig(codec: codec, avcC: avcC)
            }
            self.sequence &+= 1
            let nowUs = UInt64(ProcessInfo.processInfo.systemUptime * 1_000_000)
            let packet = BinaryFrameHeader.pack(
                kind: isKey ? .videoKey : .videoDelta,
                sequence: self.sequence,
                timestampUs: nowUs,
                geometryRevision: self.geometryRevision,
                width: self.codedWidth,
                height: self.codedHeight,
                scaleFactor: self.scaleFactor,
                flags: isKey ? 1 : 0,
                payload: avcc
            )
            self.sendBinaryFrame?(packet)
        }
    }

    private func emitJpegFrame(_ pixelBuffer: CVPixelBuffer) {
        let w = CVPixelBufferGetWidth(pixelBuffer)
        let h = CVPixelBufferGetHeight(pixelBuffer)
        guard let jpeg = StillImageEncoder.jpegData(from: pixelBuffer) else { return }
        if sentConfigForEpoch != streamEpoch {
            emitStreamConfig(codec: "jpeg", avcC: nil)
        }
        sequence &+= 1
        let nowUs = UInt64(ProcessInfo.processInfo.systemUptime * 1_000_000)
        let packet = BinaryFrameHeader.pack(
            kind: .jpegFrame,
            sequence: sequence,
            timestampUs: nowUs,
            geometryRevision: geometryRevision,
            width: w,
            height: h,
            scaleFactor: scaleFactor,
            flags: 1,
            payload: jpeg
        )
        sendBinaryFrame?(packet)
    }

    private static func computeCodedDimensions(points: CGSize, scale: Double) -> (width: Int, height: Int) {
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

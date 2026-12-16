import Foundation
import CoreGraphics
import CoreImage
import CoreMedia
import CoreVideo
import ImageIO
import UniformTypeIdentifiers
import VideoToolbox

enum StillImageEncoder {
    private static let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    private static let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

    static func pngData(from pixelBuffer: CVPixelBuffer) -> Data? {
        let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
        guard let cgImage = ciContext.createCGImage(ciImage, from: ciImage.extent, format: .RGBA8, colorSpace: colorSpace) else {
            return nil
        }
        return pngData(from: cgImage)
    }

    static func pngData(from cgImage: CGImage) -> Data? {
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, UTType.png.identifier as CFString, 1, nil) else {
            return nil
        }
        CGImageDestinationAddImage(dest, cgImage, nil)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return out as Data
    }

    static func jpegData(from pixelBuffer: CVPixelBuffer, quality: Double = 0.78) -> Data? {
        let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
        return ciContext.jpegRepresentation(
            of: ciImage,
            colorSpace: colorSpace,
            options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: quality]
        )
    }
}

final class HardwareAvcEncoder {
    let width: Int
    let height: Int
    private var session: VTCompressionSession?
    private var serial: Int64 = 0
    private let lock = NSLock()
    var onEncodedFrame: ((Data, Bool, String, Data?) -> Void)?

    init?(width: Int, height: Int, bitrateBps: Int = 8_000_000) {
        let evenW = max(64, width & ~1)
        let evenH = max(64, height & ~1)
        self.width = evenW
        self.height = evenH

        let spec: [CFString: Any] = [
            kVTVideoEncoderSpecification_EnableLowLatencyRateControl: true
        ]
        var created: VTCompressionSession?
        let status = VTCompressionSessionCreate(
            allocator: nil,
            width: Int32(evenW),
            height: Int32(evenH),
            codecType: kCMVideoCodecType_H264,
            encoderSpecification: spec as CFDictionary,
            imageBufferAttributes: nil,
            compressedDataAllocator: nil,
            outputCallback: nil,
            refcon: nil,
            compressionSessionOut: &created
        )
        guard status == noErr, let codec = created else { return nil }
        self.session = codec

        VTSessionSetProperty(codec, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        VTSessionSetProperty(codec, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTSessionSetProperty(codec, key: kVTCompressionPropertyKey_ProfileLevel, value: kVTProfileLevel_H264_High_AutoLevel)
        VTSessionSetProperty(codec, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: 90 as CFNumber)
        VTSessionSetProperty(codec, key: kVTCompressionPropertyKey_ExpectedFrameRate, value: 30 as CFNumber)
        VTSessionSetProperty(codec, key: kVTCompressionPropertyKey_AverageBitRate, value: bitrateBps as CFNumber)
        VTCompressionSessionPrepareToEncodeFrames(codec)
    }

    deinit {
        invalidate()
    }

    func invalidate() {
        lock.lock()
        let active = session
        session = nil
        lock.unlock()
        if let active {
            VTCompressionSessionInvalidate(active)
        }
    }

    func encode(_ pixelBuffer: CVPixelBuffer, forceKeyframe: Bool) {
        lock.lock()
        guard let codec = session else {
            lock.unlock()
            return
        }
        let pts = CMTime(value: serial, timescale: 60)
        serial += 1
        lock.unlock()

        var frameProps: [CFString: Any] = [:]
        if forceKeyframe {
            frameProps[kVTEncodeFrameOptionKey_ForceKeyFrame] = true
        }
        VTCompressionSessionEncodeFrame(
            codec,
            imageBuffer: pixelBuffer,
            presentationTimeStamp: pts,
            duration: CMTime(value: 1, timescale: 60),
            frameProperties: frameProps.isEmpty ? nil : (frameProps as CFDictionary),
            infoFlagsOut: nil
        ) { [weak self] status, _, sampleBuffer in
            guard status == noErr, let self, let sampleBuffer else { return }
            self.handleSample(sampleBuffer)
        }
    }

    private func handleSample(_ sampleBuffer: CMSampleBuffer) {
        guard let dataBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }
        let length = CMBlockBufferGetDataLength(dataBuffer)
        guard length > 0 else { return }
        var avcc = Data(count: length)
        let copied = avcc.withUnsafeMutableBytes { ptr -> OSStatus in
            guard let base = ptr.baseAddress else { return -1 }
            return CMBlockBufferCopyDataBytes(dataBuffer, atOffset: 0, dataLength: length, destination: base)
        }
        guard copied == noErr else { return }

        var isKeyframe = true
        if let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[CFString: Any]],
           let first = attachments.first,
           let notSync = first[kCMSampleAttachmentKey_NotSync] as? Bool {
            isKeyframe = !notSync
        }

        var codecString = "avc1.640028"
        var avcC: Data? = nil
        if isKeyframe, let format = CMSampleBufferGetFormatDescription(sampleBuffer) {
            var spsPtr: UnsafePointer<UInt8>?
            var spsLen = 0
            var count = 0
            var nalHeaderLen: Int32 = 4
            if CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
                format,
                parameterSetIndex: 0,
                parameterSetPointerOut: &spsPtr,
                parameterSetSizeOut: &spsLen,
                parameterSetCountOut: &count,
                nalUnitHeaderLengthOut: &nalHeaderLen
            ) == noErr, let spsPtr, spsLen >= 4 {
                codecString = String(format: "avc1.%02X%02X%02X", spsPtr[1], spsPtr[2], spsPtr[3])
            }
            if let atoms = CMFormatDescriptionGetExtension(
                format,
                extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms
            ) as? [String: Any],
               let rawAvcC = atoms["avcC"] as? Data {
                avcC = rawAvcC
            }
        }
        onEncodedFrame?(avcc, isKeyframe, codecString, avcC)
    }
}

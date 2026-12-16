import Foundation
import CoreGraphics

enum BinaryFrameKind: UInt8 {
    case config = 0x01
    case videoKey = 0x02
    case videoDelta = 0x03
    case stillFrame = 0x04
    case jpegFrame = 0x06
    case streamReset = 0x08
    case streamEnd = 0x09
}

enum BinaryFrameHeader {
    static let magic: UInt16 = 0x4253 // "BS"
    static let version: UInt8 = 1
    static let byteLength = 40

    static func pack(
        kind: BinaryFrameKind,
        sequence: UInt32,
        timestampUs: UInt64,
        geometryRevision: UInt32,
        width: Int,
        height: Int,
        scaleFactor: Double,
        flags: UInt16 = 0,
        dirtyX: UInt16 = 0,
        dirtyY: UInt16 = 0,
        dirtyWidth: UInt16 = 0,
        dirtyHeight: UInt16 = 0,
        payload: Data
    ) -> Data {
        var out = Data(capacity: byteLength + payload.count)
        func appendU16(_ v: UInt16) {
            var be = v.bigEndian
            withUnsafeBytes(of: &be) { out.append(contentsOf: $0) }
        }
        func appendU32(_ v: UInt32) {
            var be = v.bigEndian
            withUnsafeBytes(of: &be) { out.append(contentsOf: $0) }
        }
        func appendU64(_ v: UInt64) {
            var be = v.bigEndian
            withUnsafeBytes(of: &be) { out.append(contentsOf: $0) }
        }
        let clampedW = UInt16(clamping: max(0, width))
        let clampedH = UInt16(clamping: max(0, height))
        let scaleMilli = UInt16(clamping: max(500, Int((scaleFactor * 1000.0).rounded())))

        appendU16(magic)
        out.append(version)
        out.append(kind.rawValue)
        appendU32(sequence)
        appendU64(timestampUs)
        appendU32(geometryRevision)
        appendU16(clampedW)
        appendU16(clampedH)
        appendU16(scaleMilli)
        appendU16(flags)
        appendU16(dirtyX)
        appendU16(dirtyY)
        appendU16(dirtyWidth)
        appendU16(dirtyHeight)
        appendU32(UInt32(payload.count))
        out.append(payload)
        return out
    }
}

struct HostBounds: Codable, Equatable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    init(_ rect: CGRect) {
        x = rect.origin.x
        y = rect.origin.y
        width = rect.size.width
        height = rect.size.height
    }
}

struct HostPermissions: Codable {
    let screenRecording: String
    let accessibility: String
    let guiSessionAvailable: Bool
    let screenLocked: Bool
}

struct HostAppSummary: Codable {
    let appId: String
    let name: String
    let bundlePath: String?
    let running: Bool
    let active: Bool
    let windowCount: Int
    let iconDataUrl: String?
}

struct HostWindowSummary: Codable, Equatable {
    let windowId: String
    let appId: String
    let appName: String
    let title: String
    let role: String
    let modal: Bool
    let onScreen: Bool
    let bounds: HostBounds
    let scaleFactor: Double
}

struct HostDisplaySummary: Codable {
    let displayId: String
    let name: String
    let width: Int
    let height: Int
    let scaleFactor: Double
    let isMain: Bool
}

struct HostCatalogResponse: Codable {
    let permissions: HostPermissions
    let apps: [HostAppSummary]
    let windows: [HostWindowSummary]
    let displays: [HostDisplaySummary]
}

struct HostAxNode: Codable {
    let id: String
    let parentId: String?
    let role: String
    let title: String?
    let value: String?
    let description: String?
    let enabled: Bool
    let focused: Bool
    let editable: Bool
    let bounds: HostBounds?
}

struct HostSnapshotResponse: Codable {
    let width: Int
    let height: Int
    let pngBase64: String?
    let windowTitle: String
    let truncated: Bool
    let nodes: [HostAxNode]
}

struct StreamConfigPayload: Codable {
    let codec: String
    let avcDescriptionBase64: String?
    let codedWidth: Int
    let codedHeight: Int
    let pointWidth: Int
    let pointHeight: Int
    let scaleFactor: Double
    let geometryRevision: UInt32
}

import { describe, expect, it } from "vite-plus/test";

import {
  classifyCandidateIpAddress,
  deriveAvcCodecString,
  extractDomModifiers,
  parseSurfaceBinaryFrame,
  SURFACE_FRAME_HEADER_BYTES,
  SURFACE_FRAME_MAGIC,
  SURFACE_FRAME_VERSION,
  SurfaceFrameKind,
} from "./protocol.ts";

function buildFrame(options: {
  readonly magic?: number;
  readonly version?: number;
  readonly kind: number;
  readonly seq: number;
  readonly timestampUs: bigint;
  readonly geometryRevision: number;
  readonly width: number;
  readonly height: number;
  readonly scaleMilli: number;
  readonly flags?: number;
  readonly dirtyRect?: { x: number; y: number; width: number; height: number };
  readonly payload: Uint8Array;
  readonly declaredPayloadLength?: number;
}): Uint8Array {
  const bytes = new Uint8Array(SURFACE_FRAME_HEADER_BYTES + options.payload.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, options.magic ?? SURFACE_FRAME_MAGIC, false);
  view.setUint8(2, options.version ?? SURFACE_FRAME_VERSION);
  view.setUint8(3, options.kind);
  view.setUint32(4, options.seq, false);
  view.setBigUint64(8, options.timestampUs, false);
  view.setUint32(16, options.geometryRevision, false);
  view.setUint16(20, options.width, false);
  view.setUint16(22, options.height, false);
  view.setUint16(24, options.scaleMilli, false);
  view.setUint16(26, options.flags ?? 0, false);
  view.setUint16(28, options.dirtyRect?.x ?? 0, false);
  view.setUint16(30, options.dirtyRect?.y ?? 0, false);
  view.setUint16(32, options.dirtyRect?.width ?? options.width, false);
  view.setUint16(34, options.dirtyRect?.height ?? options.height, false);
  view.setUint32(36, options.declaredPayloadLength ?? options.payload.byteLength, false);
  bytes.set(options.payload, SURFACE_FRAME_HEADER_BYTES);
  return bytes;
}

describe("surface binary wire protocol", () => {
  it("parses big-endian 40-byte surface frame headers and rejects malformed envelopes", () => {
    const payload = new Uint8Array([0x01, 0x64, 0x00, 0x33, 0xff]);
    const raw = buildFrame({
      kind: SurfaceFrameKind.CONFIG,
      seq: 42,
      timestampUs: 1_250_000n,
      geometryRevision: 3,
      width: 2880,
      height: 1800,
      scaleMilli: 2000,
      flags: 1,
      dirtyRect: { x: 10, y: 20, width: 640, height: 480 },
      payload,
    });

    const parsed = parseSurfaceBinaryFrame(raw.buffer);
    expect(parsed).toEqual({
      kind: SurfaceFrameKind.CONFIG,
      seq: 42,
      timestampUs: 1_250_000,
      geometryRevision: 3,
      width: 2880,
      height: 1800,
      scaleFactor: 2,
      flags: 1,
      dirtyRect: { x: 10, y: 20, width: 640, height: 480 },
      payload,
    });

    expect(parseSurfaceBinaryFrame(new Uint8Array(12))).toBeNull();
    expect(
      parseSurfaceBinaryFrame(
        buildFrame({
          magic: 0x1234,
          kind: SurfaceFrameKind.VIDEO_KEY,
          seq: 1,
          timestampUs: 0n,
          geometryRevision: 1,
          width: 800,
          height: 600,
          scaleMilli: 1000,
          payload,
        }),
      ),
    ).toBeNull();
    expect(
      parseSurfaceBinaryFrame(
        buildFrame({
          kind: SurfaceFrameKind.STILL_FRAME,
          seq: 2,
          timestampUs: 100n,
          geometryRevision: 1,
          width: 800,
          height: 600,
          scaleMilli: 1000,
          payload,
          declaredPayloadLength: payload.byteLength + 16,
        }),
      ),
    ).toBeNull();
  });

  it("derives RFC 6381 avc1 codec strings from avcC decoder records and translates cross-OS modifiers", () => {
    expect(deriveAvcCodecString(new Uint8Array([0x01, 0x64, 0x00, 0x33, 0xff]))).toBe(
      "avc1.640033",
    );
    expect(deriveAvcCodecString(new Uint8Array([0x01, 0x42, 0xe0, 0x1f]))).toBe("avc1.42e01f");
    expect(deriveAvcCodecString(new Uint8Array([0x01]))).toBe("avc1.640033");

    expect(
      extractDomModifiers(
        { metaKey: false, ctrlKey: true, altKey: false, shiftKey: true },
        { mapCtrlToMeta: true },
      ),
    ).toEqual(["meta", "shift"]);
    expect(
      extractDomModifiers(
        { metaKey: false, ctrlKey: true, altKey: true, shiftKey: false },
        { mapCtrlToMeta: false },
      ),
    ).toEqual(["ctrl", "alt"]);

    expect(classifyCandidateIpAddress("100.121.143.40")).toBe("tailscale");
    expect(classifyCandidateIpAddress("fd7a:115c:a1e0::d936:8f29")).toBe("tailscale");
    expect(classifyCandidateIpAddress("192.168.50.175")).toBe("lan");
    expect(classifyCandidateIpAddress("127.0.0.1")).toBe("loopback");
    expect(classifyCandidateIpAddress("::1")).toBe("loopback");
  });
});

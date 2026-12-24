import type {
  RemoteSurfaceInputMode,
  RemoteSurfaceKeyModifier,
  RemoteSurfacePointerButton,
} from "@renaissancemind/contracts";

export const SURFACE_FRAME_MAGIC = 0x4253;
export const SURFACE_FRAME_VERSION = 1;
export const SURFACE_FRAME_HEADER_BYTES = 40;

export const SurfaceFrameKind = {
  CONFIG: 0x01,
  VIDEO_KEY: 0x02,
  VIDEO_DELTA: 0x03,
  STILL_FRAME: 0x04,
  JPEG_FRAME: 0x06,
  STREAM_RESET: 0x08,
  STREAM_END: 0x09,
} as const;

export type SurfaceFrameKindCode = (typeof SurfaceFrameKind)[keyof typeof SurfaceFrameKind];

export interface ParsedSurfaceBinaryFrame {
  readonly kind: SurfaceFrameKindCode;
  readonly seq: number;
  readonly timestampUs: number;
  readonly geometryRevision: number;
  readonly width: number;
  readonly height: number;
  readonly scaleFactor: number;
  readonly flags: number;
  readonly dirtyRect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly payload: Uint8Array;
}

export function parseSurfaceBinaryFrame(
  raw: ArrayBufferLike | Uint8Array,
): ParsedSurfaceBinaryFrame | null {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < SURFACE_FRAME_HEADER_BYTES) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(0, false);
  const version = view.getUint8(2);
  if (magic !== SURFACE_FRAME_MAGIC || version !== SURFACE_FRAME_VERSION) {
    return null;
  }

  const kind = view.getUint8(3) as SurfaceFrameKindCode;
  const seq = view.getUint32(4, false);
  const timestampUs = Number(view.getBigUint64(8, false));
  const geometryRevision = view.getUint32(16, false);
  const width = view.getUint16(20, false);
  const height = view.getUint16(22, false);
  const scaleMilli = view.getUint16(24, false);
  const flags = view.getUint16(26, false);
  const dirtyX = view.getUint16(28, false);
  const dirtyY = view.getUint16(30, false);
  const dirtyWidth = view.getUint16(32, false);
  const dirtyHeight = view.getUint16(34, false);
  const payloadLength = view.getUint32(36, false);

  if (bytes.byteLength < SURFACE_FRAME_HEADER_BYTES + payloadLength) {
    return null;
  }

  return {
    kind,
    seq,
    timestampUs,
    geometryRevision,
    width,
    height,
    scaleFactor: scaleMilli > 0 ? scaleMilli / 1000 : 1,
    flags,
    dirtyRect: {
      x: dirtyX,
      y: dirtyY,
      width: dirtyWidth,
      height: dirtyHeight,
    },
    payload: bytes.subarray(SURFACE_FRAME_HEADER_BYTES, SURFACE_FRAME_HEADER_BYTES + payloadLength),
  };
}

export function deriveAvcCodecString(avcC: Uint8Array): string {
  if (avcC.byteLength < 4) return "avc1.640033";
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return `avc1.${hex(avcC[1]!)}${hex(avcC[2]!)}${hex(avcC[3]!)}`;
}

export type SurfaceClientControlEvent =
  | {
      readonly type: "ack";
      readonly seq: number;
      readonly decodeQueueSize: number;
    }
  | {
      readonly type: "requestKeyframe";
    }
  | {
      readonly type: "ping";
    }
  | {
      readonly type: "pointer";
      readonly action: "move" | "down" | "up";
      readonly u: number;
      readonly v: number;
      readonly button?: RemoteSurfacePointerButton;
      readonly clickCount?: number;
      readonly modifiers?: ReadonlyArray<RemoteSurfaceKeyModifier>;
      readonly geometryRevision?: number;
    }
  | {
      readonly type: "wheel";
      readonly u: number;
      readonly v: number;
      readonly deltaX: number;
      readonly deltaY: number;
      readonly modifiers?: ReadonlyArray<RemoteSurfaceKeyModifier>;
      readonly geometryRevision?: number;
    }
  | {
      readonly type: "key";
      readonly action: "down" | "up";
      readonly key: string;
      readonly modifiers?: ReadonlyArray<RemoteSurfaceKeyModifier>;
    }
  | {
      readonly type: "commitText";
      readonly text: string;
    }
  | {
      readonly type: "clipboardWrite";
      readonly text?: string;
      readonly pngBase64?: string;
      readonly triggerPaste?: boolean;
    }
  | {
      readonly type: "setInputMode";
      readonly inputMode: RemoteSurfaceInputMode;
    }
  | {
      readonly type: "releaseAll";
    };

export function encodeSurfaceClientEvent(event: SurfaceClientControlEvent): string {
  return JSON.stringify(event);
}

export type SurfaceNetworkPathKind = "tailscale" | "lan" | "loopback" | "relay";

export function classifyCandidateIpAddress(
  rawAddress: string | null | undefined,
): Exclude<SurfaceNetworkPathKind, "relay"> | null {
  if (!rawAddress) return null;
  const trimmed = rawAddress
    .trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  if (!trimmed) return null;
  if (trimmed === "127.0.0.1" || trimmed === "::1" || trimmed === "localhost") {
    return "loopback";
  }
  if (trimmed.startsWith("fd7a:115c:a1e0:")) {
    return "tailscale";
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(trimmed);
  if (ipv4Match) {
    const b0 = Number(ipv4Match[1]);
    const b1 = Number(ipv4Match[2]);
    if (b0 === 127) return "loopback";
    if (b0 === 100 && b1 >= 64 && b1 <= 127) return "tailscale";
  }
  return "lan";
}

export function extractDomModifiers(
  event: {
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly shiftKey: boolean;
  },
  options?: {
    readonly mapCtrlToMeta?: boolean;
  },
): ReadonlyArray<RemoteSurfaceKeyModifier> {
  const result: RemoteSurfaceKeyModifier[] = [];
  if (options?.mapCtrlToMeta) {
    if (event.ctrlKey || event.metaKey) result.push("meta");
  } else {
    if (event.metaKey) result.push("meta");
    if (event.ctrlKey) result.push("ctrl");
  }
  if (event.altKey) result.push("alt");
  if (event.shiftKey) result.push("shift");
  return result;
}

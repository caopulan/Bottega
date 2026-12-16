// @effect-diagnostics globalTimers:off globalFetch:off - Browser and WebView canvas media client runs outside an Effect runtime.
import { type DeviceHubAccess, withDeviceHubQuery } from "../device/hubAccess.ts";
import {
  deriveAvcCodecString,
  encodeSurfaceClientEvent,
  parseSurfaceBinaryFrame,
  type SurfaceClientControlEvent,
  SurfaceFrameKind,
} from "./protocol.ts";

const SURFACE_GONE_CLOSE_CODE = 4404;
const SURFACE_FORBIDDEN_CLOSE_CODE = 4403;
const KEEPALIVE_INTERVAL_MS = 10_000;

export type SurfaceStreamRenderMode = "connecting" | "avc" | "still-png" | "jpeg" | "closed";

export interface RemoteSurfaceStreamStats {
  readonly connected: boolean;
  readonly renderMode: SurfaceStreamRenderMode;
  readonly width: number;
  readonly height: number;
  readonly scaleFactor: number;
  readonly geometryRevision: number;
  readonly framesReceived: number;
  readonly closeReason: string | null;
}

export interface RemoteSurfaceStagedFileResult {
  readonly fileName: string;
  readonly stagedPath: string;
  readonly sizeBytes: number;
  readonly pasted: boolean;
}

export interface CreateRemoteSurfaceStreamClientOptions {
  readonly canvas: HTMLCanvasElement;
  readonly sessionId: string;
  readonly viewerId: string;
  readonly access: DeviceHubAccess;
  readonly interactive?: boolean;
  readonly forceJpeg?: boolean;
  readonly renewAccess?: () => Promise<DeviceHubAccess | null>;
  readonly onStats?: (stats: RemoteSurfaceStreamStats) => void;
}

export interface RemoteSurfaceStreamClient {
  readonly send: (event: SurfaceClientControlEvent) => void;
  readonly requestKeyframe: () => void;
  readonly dispose: () => void;
}

function supportsWebCodecsAvc(): boolean {
  return typeof globalThis.VideoDecoder === "function";
}

export async function uploadRemoteSurfaceFile(options: {
  readonly access: DeviceHubAccess;
  readonly sessionId: string;
  readonly viewerId: string;
  readonly file: Blob & { readonly name?: string };
  readonly triggerPaste: boolean;
}): Promise<RemoteSurfaceStagedFileResult> {
  const params = new URLSearchParams({
    sessionId: options.sessionId,
    viewerId: options.viewerId,
    fileName: options.file.name || "transfer.bin",
    paste: options.triggerPaste ? "1" : "0",
  });
  const url = withDeviceHubQuery(
    `${options.access.httpBase}/files?${params.toString()}`,
    options.access,
  );
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: options.file,
    credentials: options.access.credentials ? "include" : "omit",
  });
  const payload = (await response.json().catch(() => null)) as
    | (RemoteSurfaceStagedFileResult & { readonly reason?: string; readonly error?: string })
    | null;
  if (!response.ok || !payload) {
    throw new Error(
      payload?.reason || payload?.error || `File transfer failed (${response.status}).`,
    );
  }
  return payload;
}

export function createRemoteSurfaceStreamClient(
  options: CreateRemoteSurfaceStreamClientOptions,
): RemoteSurfaceStreamClient {
  const ctx = options.canvas.getContext("2d", { alpha: false, desynchronized: true });
  const codec = !options.forceJpeg && supportsWebCodecsAvc() ? "avc" : "jpeg";

  let currentAccess = options.access;
  let socket: WebSocket | null = null;
  let decoder: VideoDecoder | null = null;
  let disposed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectAttempts = 0;
  let bitmapQueue = Promise.resolve();

  let stats: RemoteSurfaceStreamStats = {
    connected: false,
    renderMode: "connecting",
    width: options.canvas.width || 1280,
    height: options.canvas.height || 800,
    scaleFactor: 2,
    geometryRevision: 0,
    framesReceived: 0,
    closeReason: null,
  };

  const emitStats = (patch: Partial<RemoteSurfaceStreamStats>) => {
    stats = { ...stats, ...patch };
    options.onStats?.(stats);
  };

  const ensureCanvasSize = (width: number, height: number) => {
    if (
      width > 0 &&
      height > 0 &&
      (options.canvas.width !== width || options.canvas.height !== height)
    ) {
      options.canvas.width = width;
      options.canvas.height = height;
    }
  };

  const closeDecoder = () => {
    const existing = decoder;
    decoder = null;
    if (existing && existing.state !== "closed") {
      try {
        existing.close();
      } catch {}
    }
  };

  const sendRaw = (event: SurfaceClientControlEvent) => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(encodeSurfaceClientEvent(event));
    }
  };

  const drawRasterBlob = (
    payload: Uint8Array,
    mimeType: "image/png" | "image/jpeg",
    mode: "still-png" | "jpeg",
    seq: number,
    width: number,
    height: number,
    scaleFactor: number,
    geometryRevision: number,
  ) => {
    const copy = new Uint8Array(payload.byteLength);
    copy.set(payload);
    bitmapQueue = bitmapQueue
      .then(async () => {
        if (disposed || !ctx) return;
        const bitmap = await createImageBitmap(new Blob([copy], { type: mimeType }));
        try {
          if (disposed) return;
          ensureCanvasSize(width || bitmap.width, height || bitmap.height);
          ctx.drawImage(bitmap, 0, 0, options.canvas.width, options.canvas.height);
          emitStats({
            renderMode: mode,
            width: options.canvas.width,
            height: options.canvas.height,
            scaleFactor,
            geometryRevision,
            framesReceived: stats.framesReceived + 1,
          });
        } finally {
          bitmap.close();
        }
        sendRaw({ type: "ack", seq, decodeQueueSize: 0 });
      })
      .catch(() => undefined);
  };

  const configureAvcDecoder = (avcC: Uint8Array) => {
    if (!supportsWebCodecsAvc() || !ctx) return;
    closeDecoder();
    const copy = new Uint8Array(avcC.byteLength);
    copy.set(avcC);
    try {
      const next = new VideoDecoder({
        output: (videoFrame) => {
          try {
            if (!disposed && ctx) {
              ensureCanvasSize(videoFrame.displayWidth, videoFrame.displayHeight);
              ctx.drawImage(videoFrame, 0, 0, options.canvas.width, options.canvas.height);
              emitStats({
                renderMode: "avc",
                width: options.canvas.width,
                height: options.canvas.height,
                framesReceived: stats.framesReceived + 1,
              });
            }
          } finally {
            videoFrame.close();
          }
        },
        error: () => {
          closeDecoder();
          sendRaw({ type: "requestKeyframe" });
        },
      });
      next.configure({
        codec: deriveAvcCodecString(copy),
        description: copy,
        optimizeForLatency: true,
      });
      decoder = next;
    } catch {
      closeDecoder();
    }
  };

  const connect = () => {
    if (disposed) return;
    const params = new URLSearchParams({
      sessionId: options.sessionId,
      viewerId: options.viewerId,
      codec,
      ...(options.interactive === false ? { interactive: "false" } : {}),
    });
    const url = withDeviceHubQuery(
      `${currentAccess.wsBase}/stream?${params.toString()}`,
      currentAccess,
    );
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    socket = ws;

    ws.addEventListener("open", () => {
      if (disposed || socket !== ws) return;
      reconnectAttempts = 0;
      emitStats({ connected: true, closeReason: null });
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      keepaliveTimer = setInterval(() => {
        sendRaw({ type: "ping" });
      }, KEEPALIVE_INTERVAL_MS);
    });

    ws.addEventListener("message", (event) => {
      if (disposed || socket !== ws) return;
      if (!(event.data instanceof ArrayBuffer)) return;
      const frame = parseSurfaceBinaryFrame(event.data);
      if (!frame) return;

      switch (frame.kind) {
        case SurfaceFrameKind.CONFIG: {
          ensureCanvasSize(frame.width, frame.height);
          emitStats({
            width: frame.width || stats.width,
            height: frame.height || stats.height,
            scaleFactor: frame.scaleFactor,
            geometryRevision: frame.geometryRevision,
          });
          if (frame.payload.byteLength > 0) {
            configureAvcDecoder(frame.payload);
          }
          break;
        }
        case SurfaceFrameKind.VIDEO_KEY:
        case SurfaceFrameKind.VIDEO_DELTA: {
          if (decoder && decoder.state === "configured") {
            try {
              const chunk = new EncodedVideoChunk({
                type: frame.kind === SurfaceFrameKind.VIDEO_KEY ? "key" : "delta",
                timestamp: frame.timestampUs,
                data: frame.payload,
              });
              decoder.decode(chunk);
              emitStats({
                scaleFactor: frame.scaleFactor,
                geometryRevision: frame.geometryRevision,
              });
            } catch {
              sendRaw({ type: "requestKeyframe" });
            }
          } else if (frame.kind === SurfaceFrameKind.VIDEO_DELTA) {
            sendRaw({ type: "requestKeyframe" });
          }
          sendRaw({
            type: "ack",
            seq: frame.seq,
            decodeQueueSize: decoder?.decodeQueueSize ?? 0,
          });
          break;
        }
        case SurfaceFrameKind.STILL_FRAME: {
          drawRasterBlob(
            frame.payload,
            "image/png",
            "still-png",
            frame.seq,
            frame.width,
            frame.height,
            frame.scaleFactor,
            frame.geometryRevision,
          );
          break;
        }
        case SurfaceFrameKind.JPEG_FRAME: {
          drawRasterBlob(
            frame.payload,
            "image/jpeg",
            "jpeg",
            frame.seq,
            frame.width,
            frame.height,
            frame.scaleFactor,
            frame.geometryRevision,
          );
          break;
        }
        case SurfaceFrameKind.STREAM_RESET: {
          closeDecoder();
          sendRaw({ type: "requestKeyframe" });
          break;
        }
        case SurfaceFrameKind.STREAM_END: {
          emitStats({ connected: false, renderMode: "closed", closeReason: null });
          break;
        }
      }
    });

    ws.addEventListener("close", (event) => {
      if (socket !== ws) return;
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      closeDecoder();
      if (disposed) return;

      if (event.code === SURFACE_GONE_CLOSE_CODE || event.code === SURFACE_FORBIDDEN_CLOSE_CODE) {
        emitStats({
          connected: false,
          renderMode: "closed",
          closeReason: event.reason || null,
        });
        return;
      }

      emitStats({
        connected: false,
        renderMode: "connecting",
        closeReason: event.reason || null,
      });

      const delayMs = Math.min(8_000, 500 * 2 ** Math.min(4, reconnectAttempts));
      reconnectAttempts += 1;
      reconnectTimer = setTimeout(() => {
        if (disposed) return;
        if (options.renewAccess) {
          void options.renewAccess().then((fresh) => {
            if (disposed) return;
            if (fresh) currentAccess = fresh;
            connect();
          });
        } else {
          connect();
        }
      }, delayMs);
    });

    ws.addEventListener("error", () => undefined);
  };

  connect();

  return {
    send: sendRaw,
    requestKeyframe: () => sendRaw({ type: "requestKeyframe" }),
    dispose: () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(encodeSurfaceClientEvent({ type: "releaseAll" }));
        } catch {}
      }
      try {
        socket?.close();
      } catch {}
      socket = null;
      closeDecoder();
    },
  };
}

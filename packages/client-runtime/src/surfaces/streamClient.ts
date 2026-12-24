// @effect-diagnostics globalTimers:off globalFetch:off - Browser and WebView media client runs outside an Effect runtime.
import type {
  RemoteSurfaceWebRtcAnswerResult,
  RemoteSurfaceWebRtcCodec,
} from "@renaissancemind/contracts";

import { type DeviceHubAccess, withDeviceHubQuery } from "../device/hubAccess.ts";
import {
  classifyCandidateIpAddress,
  deriveAvcCodecString,
  encodeSurfaceClientEvent,
  parseSurfaceBinaryFrame,
  type SurfaceClientControlEvent,
  SurfaceFrameKind,
  type SurfaceNetworkPathKind,
} from "./protocol.ts";

const SURFACE_GONE_CLOSE_CODE = 4404;
const SURFACE_FORBIDDEN_CLOSE_CODE = 4403;
const KEEPALIVE_INTERVAL_MS = 10_000;
const WEBRTC_HANDSHAKE_TIMEOUT_MS = 3_800;
const WEBRTC_STATS_POLL_MS = 2_000;

export type SurfaceStreamRenderMode =
  | "connecting"
  | "webrtc-hevc"
  | "webrtc-avc"
  | "avc"
  | "still-png"
  | "jpeg"
  | "closed";

export type SurfaceStreamTransportMode = "connecting" | "webrtc" | "ws";

export interface RemoteSurfaceStreamStats {
  readonly connected: boolean;
  readonly transport: SurfaceStreamTransportMode;
  readonly networkPath: SurfaceNetworkPathKind | null;
  readonly renderMode: SurfaceStreamRenderMode;
  readonly fps: number;
  readonly rttMs: number | null;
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
  readonly video?: HTMLVideoElement | null;
  readonly sessionId: string;
  readonly viewerId: string;
  readonly access: DeviceHubAccess;
  readonly interactive?: boolean;
  readonly forceJpeg?: boolean;
  readonly preferWebRtc?: boolean;
  readonly preferredFps?: 30 | 60 | 90 | 120;
  readonly preferredCodec?: RemoteSurfaceWebRtcCodec;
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

function supportsWebRtc(): boolean {
  return typeof globalThis.RTCPeerConnection === "function";
}

function browserSupportsHevcReceive(): boolean {
  try {
    const caps = globalThis.RTCRtpReceiver?.getCapabilities?.("video");
    if (!caps?.codecs) return false;
    return caps.codecs.some((c) => {
      const mime = c.mimeType.toLowerCase();
      return mime === "video/h265" || mime === "video/hevc";
    });
  } catch {
    return false;
  }
}

function prioritizeReceiverCodecs(
  transceiver: RTCRtpTransceiver,
  preferredCodec: RemoteSurfaceWebRtcCodec,
): void {
  if (typeof transceiver.setCodecPreferences !== "function") return;
  const caps = globalThis.RTCRtpReceiver?.getCapabilities?.("video");
  if (!caps?.codecs || caps.codecs.length === 0) return;

  const wantHevc = preferredCodec === "H265";
  const primary: RTCRtpCodec[] = [];
  const secondary: RTCRtpCodec[] = [];
  const aux: RTCRtpCodec[] = [];
  const rest: RTCRtpCodec[] = [];

  for (const codec of caps.codecs) {
    const mime = codec.mimeType.toLowerCase();
    const isHevc = mime === "video/h265" || mime === "video/hevc";
    const isH264 = mime === "video/h264";
    const isAux = mime === "video/rtx" || mime === "video/red" || mime === "video/ulpfec";
    if ((wantHevc && isHevc) || (!wantHevc && isH264)) {
      primary.push(codec);
    } else if ((wantHevc && isH264) || (!wantHevc && isHevc)) {
      secondary.push(codec);
    } else if (isAux) {
      aux.push(codec);
    } else {
      rest.push(codec);
    }
  }

  const ordered = [...primary, ...secondary, ...aux, ...rest];
  if (ordered.length > 0) {
    try {
      transceiver.setCodecPreferences(ordered);
    } catch {}
  }
}

function isLocalHttpBase(httpBase: string): boolean {
  try {
    const host = new URL(httpBase).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
  } catch {
    return false;
  }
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
  const wsCodec = !options.forceJpeg && supportsWebCodecsAvc() ? "avc" : "jpeg";
  const targetFps = options.preferredFps ?? 60;

  let currentAccess = options.access;
  let socket: WebSocket | null = null;
  let decoder: VideoDecoder | null = null;
  let peerConnection: RTCPeerConnection | null = null;
  let dataChannel: RTCDataChannel | null = null;
  let webrtcHandshakeTimer: ReturnType<typeof setTimeout> | null = null;
  let webrtcHevcWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let webrtcStatsTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectAttempts = 0;
  let hevcFallbackForced = false;
  let webrtcBlockedForSession = false;
  let bitmapQueue = Promise.resolve();

  let stats: RemoteSurfaceStreamStats = {
    connected: false,
    transport: "connecting",
    networkPath: null,
    renderMode: "connecting",
    fps: targetFps,
    rttMs: null,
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

  const cleanupWebRtc = () => {
    if (webrtcHandshakeTimer) {
      clearTimeout(webrtcHandshakeTimer);
      webrtcHandshakeTimer = null;
    }
    if (webrtcHevcWatchdogTimer) {
      clearTimeout(webrtcHevcWatchdogTimer);
      webrtcHevcWatchdogTimer = null;
    }
    if (webrtcStatsTimer) {
      clearInterval(webrtcStatsTimer);
      webrtcStatsTimer = null;
    }
    const dc = dataChannel;
    dataChannel = null;
    if (dc) {
      try {
        dc.close();
      } catch {}
    }
    const pc = peerConnection;
    peerConnection = null;
    if (pc) {
      try {
        pc.close();
      } catch {}
    }
    if (options.video) {
      options.video.srcObject = null;
    }
  };

  const sendRaw = (event: SurfaceClientControlEvent) => {
    if (dataChannel && dataChannel.readyState === "open") {
      if (
        options.interactive === false &&
        event.type !== "ping" &&
        event.type !== "requestKeyframe"
      ) {
        return;
      }
      try {
        dataChannel.send(encodeSurfaceClientEvent(event));
        return;
      } catch {}
    }
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(encodeSurfaceClientEvent(event));
    }
  };

  const handleServerControlMessage = (rawText: string) => {
    try {
      const msg = JSON.parse(rawText) as Record<string, unknown> | null;
      if (!msg || typeof msg.type !== "string") return;
      if (msg.type === "geometryChanged") {
        const pointW = Number(msg.pointWidth ?? 0);
        const pointH = Number(msg.pointHeight ?? 0);
        const scale = Number(msg.scaleFactor ?? stats.scaleFactor);
        const rev = Number(msg.geometryRevision ?? stats.geometryRevision);
        emitStats({
          ...(pointW > 0 ? { width: Math.round(pointW * Math.max(1, scale)) } : {}),
          ...(pointH > 0 ? { height: Math.round(pointH * Math.max(1, scale)) } : {}),
          ...(scale > 0 ? { scaleFactor: scale } : {}),
          ...(rev >= 0 ? { geometryRevision: rev } : {}),
        });
      } else if (msg.type === "streamError" && typeof msg.message === "string") {
        emitStats({ closeReason: msg.message });
      }
    } catch {}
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
            transport: "ws",
            networkPath: "relay",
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
                transport: "ws",
                networkPath: "relay",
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

  const scheduleReconnect = () => {
    if (disposed) return;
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
  };

  const connectWebSocketFallback = () => {
    if (disposed) return;
    cleanupWebRtc();

    const params = new URLSearchParams({
      sessionId: options.sessionId,
      viewerId: options.viewerId,
      codec: wsCodec,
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
      emitStats({
        connected: true,
        transport: "ws",
        networkPath: "relay",
        fps: 60,
        closeReason: null,
      });
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      keepaliveTimer = setInterval(() => {
        sendRaw({ type: "ping" });
      }, KEEPALIVE_INTERVAL_MS);
    });

    ws.addEventListener("message", (event) => {
      if (disposed || socket !== ws) return;
      if (typeof event.data === "string") {
        handleServerControlMessage(event.data);
        return;
      }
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
        transport: "connecting",
        renderMode: "connecting",
        closeReason: event.reason || null,
      });
      scheduleReconnect();
    });

    ws.addEventListener("error", () => undefined);
  };

  const tryConnectWebRtc = async (): Promise<boolean> => {
    const videoEl = options.video;
    if (
      disposed ||
      !videoEl ||
      options.forceJpeg ||
      options.preferWebRtc === false ||
      webrtcBlockedForSession ||
      !supportsWebRtc()
    ) {
      return false;
    }

    cleanupWebRtc();
    const pc = new RTCPeerConnection({ iceServers: [] });
    peerConnection = pc;

    const wantHevc =
      !hevcFallbackForced &&
      (options.preferredCodec ? options.preferredCodec === "H265" : browserSupportsHevcReceive());
    const preferredCodec: RemoteSurfaceWebRtcCodec = wantHevc ? "H265" : "H264";

    const transceiver = pc.addTransceiver("video", { direction: "recvonly" });
    prioritizeReceiverCodecs(transceiver, preferredCodec);

    const dc = pc.createDataChannel("control", { ordered: true });
    dataChannel = dc;

    dc.addEventListener("open", () => {
      if (disposed || peerConnection !== pc) return;
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      keepaliveTimer = setInterval(() => {
        sendRaw({ type: "ping" });
      }, KEEPALIVE_INTERVAL_MS);
    });

    dc.addEventListener("message", (evt) => {
      if (disposed || peerConnection !== pc) return;
      if (typeof evt.data === "string") {
        handleServerControlMessage(evt.data);
      }
    });

    pc.addEventListener("track", (event) => {
      if (disposed || peerConnection !== pc || event.track.kind !== "video") return;
      const receiver = event.receiver as RTCRtpReceiver & {
        jitterBufferTarget?: number;
        playoutDelayHint?: number;
      };
      try {
        if ("jitterBufferTarget" in receiver) receiver.jitterBufferTarget = 0;
        if ("playoutDelayHint" in receiver) receiver.playoutDelayHint = 0;
      } catch {}

      const stream = event.streams[0] ?? new MediaStream([event.track]);
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      void videoEl.play().catch(() => undefined);
    });

    let negotiated: RemoteSurfaceWebRtcAnswerResult;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const offerSdp = pc.localDescription?.sdp ?? offer.sdp;
      if (!offerSdp) {
        cleanupWebRtc();
        return false;
      }

      const signalUrl = withDeviceHubQuery(`${currentAccess.httpBase}/webrtc`, currentAccess);
      const response = await fetch(signalUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: currentAccess.credentials ? "include" : "omit",
        body: JSON.stringify({
          sessionId: options.sessionId,
          offerSdp,
          fps: targetFps,
          preferredCodec,
          maxBitrateMbps: targetFps >= 90 ? 35 : 25,
          allowLoopback: isLocalHttpBase(currentAccess.httpBase),
        }),
      });

      if (response.status === 404 || response.status === 403) {
        const errBody = (await response.json().catch(() => null)) as {
          readonly _tag?: string;
          readonly reason?: string;
        } | null;
        if (
          errBody?._tag === "RemoteSurfaceNotFoundError" ||
          errBody?._tag === "RemoteSurfacePermissionDeniedError"
        ) {
          cleanupWebRtc();
          emitStats({
            connected: false,
            renderMode: "closed",
            closeReason: errBody.reason ?? null,
          });
          return true;
        }
      }

      if (!response.ok) {
        cleanupWebRtc();
        return false;
      }

      negotiated = (await response.json()) as RemoteSurfaceWebRtcAnswerResult;
      if (disposed || peerConnection !== pc) return true;
      await pc.setRemoteDescription({ type: "answer", sdp: negotiated.answerSdp });
    } catch {
      cleanupWebRtc();
      return false;
    }

    const renderMode: SurfaceStreamRenderMode =
      negotiated.codec === "H265" ? "webrtc-hevc" : "webrtc-avc";
    const defaultPath: SurfaceNetworkPathKind =
      negotiated.tailscaleIps.length > 0 ? "tailscale" : "lan";

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (webrtcHandshakeTimer) {
          clearTimeout(webrtcHandshakeTimer);
          webrtcHandshakeTimer = null;
        }
        resolve(ok);
      };

      const markConnected = () => {
        if (disposed || peerConnection !== pc) {
          finish(true);
          return;
        }
        reconnectAttempts = 0;
        emitStats({
          connected: true,
          transport: "webrtc",
          networkPath: stats.networkPath ?? defaultPath,
          renderMode,
          fps: negotiated.fps || targetFps,
          width: videoEl.videoWidth || stats.width,
          height: videoEl.videoHeight || stats.height,
          closeReason: null,
        });
        finish(true);
      };

      const onLoadedMetadata = () => {
        if (disposed || peerConnection !== pc) return;
        if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          emitStats({
            width: videoEl.videoWidth,
            height: videoEl.videoHeight,
            framesReceived: Math.max(1, stats.framesReceived),
          });
        }
      };
      videoEl.addEventListener("loadedmetadata", onLoadedMetadata);
      videoEl.addEventListener("resize", onLoadedMetadata);

      pc.addEventListener("connectionstatechange", () => {
        if (disposed || peerConnection !== pc) return;
        const st = pc.connectionState;
        if (st === "connected") {
          markConnected();
        } else if (st === "failed" || st === "closed") {
          if (!settled) {
            cleanupWebRtc();
            finish(false);
          } else if (!disposed) {
            cleanupWebRtc();
            emitStats({
              connected: false,
              transport: "connecting",
              renderMode: "connecting",
            });
            scheduleReconnect();
          }
        } else if (st === "disconnected" && settled && !disposed) {
          // Allow brief ICE mobility recovery before reconnecting
          setTimeout(() => {
            if (!disposed && peerConnection === pc && pc.connectionState === "disconnected") {
              cleanupWebRtc();
              emitStats({
                connected: false,
                transport: "connecting",
                renderMode: "connecting",
              });
              scheduleReconnect();
            }
          }, 3_500);
        }
      });

      pc.addEventListener("iceconnectionstatechange", () => {
        if (disposed || peerConnection !== pc) return;
        const ice = pc.iceConnectionState;
        if (ice === "connected" || ice === "completed") {
          markConnected();
        } else if (ice === "failed" && !settled) {
          cleanupWebRtc();
          finish(false);
        }
      });

      webrtcHandshakeTimer = setTimeout(() => {
        if (settled || disposed || peerConnection !== pc) return;
        webrtcBlockedForSession = true;
        cleanupWebRtc();
        finish(false);
      }, WEBRTC_HANDSHAKE_TIMEOUT_MS);

      if (negotiated.codec === "H265") {
        webrtcHevcWatchdogTimer = setTimeout(() => {
          if (disposed || peerConnection !== pc) return;
          void pc
            .getStats()
            .then((report) => {
              if (disposed || peerConnection !== pc) return;
              let packets = 0;
              let decoded = 0;
              for (const entry of report.values()) {
                if (entry.type === "inbound-rtp" && entry.kind === "video") {
                  packets = Number(entry.packetsReceived ?? 0);
                  decoded = Number(entry.framesDecoded ?? 0);
                }
              }
              if (packets > 25 && decoded === 0 && videoEl.videoWidth === 0) {
                hevcFallbackForced = true;
                cleanupWebRtc();
                connect();
              }
            })
            .catch(() => undefined);
        }, 2_000);
      }

      webrtcStatsTimer = setInterval(() => {
        if (disposed || peerConnection !== pc) return;
        void pc
          .getStats()
          .then((report) => {
            if (disposed || peerConnection !== pc) return;
            let decoded = stats.framesReceived;
            let rttMs = stats.rttMs;
            let selectedPairId: string | null = null;
            for (const entry of report.values()) {
              if (entry.type === "inbound-rtp" && entry.kind === "video") {
                decoded = Number(entry.framesDecoded ?? decoded);
              } else if (entry.type === "transport" && entry.selectedCandidatePairId) {
                selectedPairId = String(entry.selectedCandidatePairId);
              }
            }
            let path = stats.networkPath;
            if (selectedPairId) {
              const pair = report.get(selectedPairId) as
                | {
                    readonly currentRoundTripTime?: number;
                    readonly remoteCandidateId?: string;
                  }
                | undefined;
              if (pair && typeof pair.currentRoundTripTime === "number") {
                rttMs = Math.round(pair.currentRoundTripTime * 1000);
              }
              if (pair?.remoteCandidateId) {
                const remote = report.get(pair.remoteCandidateId) as
                  | { readonly address?: string; readonly ip?: string }
                  | undefined;
                const classified = classifyCandidateIpAddress(remote?.address ?? remote?.ip);
                if (classified) path = classified;
              }
            }
            emitStats({
              framesReceived: decoded,
              rttMs,
              networkPath: path,
              ...(videoEl.videoWidth > 0 ? { width: videoEl.videoWidth } : {}),
              ...(videoEl.videoHeight > 0 ? { height: videoEl.videoHeight } : {}),
            });
          })
          .catch(() => undefined);
      }, WEBRTC_STATS_POLL_MS);
    });
  };

  const connect = () => {
    if (disposed) return;
    void tryConnectWebRtc().then((handledByWebRtc) => {
      if (disposed || handledByWebRtc) return;
      connectWebSocketFallback();
    });
  };

  connect();

  return {
    send: sendRaw,
    requestKeyframe: () => sendRaw({ type: "requestKeyframe" }),
    dispose: () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      if (dataChannel && dataChannel.readyState === "open") {
        try {
          dataChannel.send(encodeSurfaceClientEvent({ type: "releaseAll" }));
        } catch {}
      }
      cleanupWebRtc();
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

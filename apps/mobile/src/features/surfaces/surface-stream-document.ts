import type { DeviceHubAccess } from "@renaissancemind/client-runtime/device/hub-access";
import type { RemoteSurfaceKeyModifier } from "@renaissancemind/contracts";
import type { PlatformOSType } from "react-native";

export type RemoteSurfaceStreamStatus = "connecting" | "streaming" | "error";

export interface RemoteSurfaceStreamConfiguration {
  readonly access: DeviceHubAccess;
  readonly sessionId: string;
  readonly viewerId: string;
  readonly interactive: boolean;
  readonly colors: {
    readonly background: string;
    readonly foreground: string;
  };
}

export function surfaceStreamBaseUrl(viewerPlatform: PlatformOSType, httpBase: string): string {
  if (viewerPlatform !== "android") return "file:///";
  try {
    return `${new URL(httpBase).origin}/`;
  } catch {
    return "https://localhost/";
  }
}

const SURFACE_STREAM_SCRIPT = String.raw`
(function () {
  var MAGIC = 0x4253;
  var VERSION = 1;
  var HEADER_BYTES = 40;
  var KIND_CONFIG = 1;
  var KIND_VIDEO_KEY = 2;
  var KIND_VIDEO_DELTA = 3;
  var KIND_STILL_FRAME = 4;
  var KIND_JPEG_FRAME = 6;
  var KIND_STREAM_RESET = 8;
  var KIND_STREAM_END = 9;

  var state = null;

  function post(msg) {
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(msg));
      }
    } catch (_) {}
  }

  function withHubQuery(url, access) {
    var parsed = new URL(url);
    if (access && access.query) {
      var keys = Object.keys(access.query);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = access.query[k];
        if (typeof v === "string" && v.length > 0) {
          parsed.searchParams.set(k, v);
        }
      }
    }
    return parsed.toString();
  }

  function deriveCodec(avcC) {
    if (!avcC || avcC.byteLength < 4) return "avc1.640033";
    function hex(n) {
      var s = n.toString(16);
      return s.length < 2 ? "0" + s : s;
    }
    return "avc1." + hex(avcC[1]) + hex(avcC[2]) + hex(avcC[3]);
  }

  function parseFrame(buffer) {
    var bytes = new Uint8Array(buffer);
    if (bytes.byteLength < HEADER_BYTES) return null;
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint16(0, false) !== MAGIC || view.getUint8(2) !== VERSION) return null;
    var kind = view.getUint8(3);
    var seq = view.getUint32(4, false);
    var timestampUs = Number(view.getBigUint64(8, false));
    var geometryRevision = view.getUint32(16, false);
    var width = view.getUint16(20, false);
    var height = view.getUint16(22, false);
    var payloadLength = view.getUint32(36, false);
    if (bytes.byteLength < HEADER_BYTES + payloadLength) return null;
    return {
      kind: kind,
      seq: seq,
      timestampUs: timestampUs,
      geometryRevision: geometryRevision,
      width: width,
      height: height,
      payload: bytes.subarray(HEADER_BYTES, HEADER_BYTES + payloadLength)
    };
  }

  function stopCurrent() {
    if (!state) return;
    state.disposed = true;
    if (state.pingTimer) clearInterval(state.pingTimer);
    if (state.longPressTimer) clearTimeout(state.longPressTimer);
    if (state.rtcTimer) clearTimeout(state.rtcTimer);
    if (state.dc) {
      try {
        state.dc.close();
      } catch (_) {}
    }
    if (state.pc) {
      try {
        state.pc.close();
      } catch (_) {}
    }
    if (state.decoder) {
      try {
        if (state.decoder.state !== "closed") state.decoder.close();
      } catch (_) {}
    }
    if (state.ws) {
      try {
        state.ws.close(1000, "viewer_stopped");
      } catch (_) {}
    }
    var oldVideo = document.getElementById("rtcVideo");
    if (oldVideo) oldVideo.srcObject = null;
    state = null;
  }

  function start(config) {
    stopCurrent();
    document.body.style.background = config.colors.background;

    var stage = document.getElementById("stage");
    var canvas = document.getElementById("surface");
    var video = document.getElementById("rtcVideo");
    var ctx = canvas.getContext("2d");

    var current = {
      disposed: false,
      config: config,
      ws: null,
      pc: null,
      dc: null,
      rtcTimer: null,
      usingWebRtc: false,
      decoder: null,
      pingTimer: null,
      longPressTimer: null,
      codec: typeof window.VideoDecoder === "function" ? "avc" : "jpeg",
      hasRenderedFrame: false,
      geometryRevision: 0,
      bitmapChain: Promise.resolve(),
      zoom: 1,
      panX: 0,
      panY: 0
    };
    state = current;

    function applyTransform() {
      var transformValue;
      if (current.zoom <= 1.01) {
        current.zoom = 1;
        current.panX = 0;
        current.panY = 0;
        transformValue = "translate(0px, 0px) scale(1)";
      } else {
        transformValue =
          "translate(" + current.panX.toFixed(1) + "px, " + current.panY.toFixed(1) + "px) scale(" + current.zoom.toFixed(3) + ")";
      }
      canvas.style.transform = transformValue;
      if (video) video.style.transform = transformValue;
    }
    current.applyTransform = applyTransform;

    function send(evt) {
      if (current.dc && current.dc.readyState === "open") {
        try {
          current.dc.send(JSON.stringify(evt));
          return;
        } catch (_) {}
      }
      if (!current.ws || current.ws.readyState !== 1) return;
      try {
        current.ws.send(JSON.stringify(evt));
      } catch (_) {}
    }
    current.send = send;

    function markFrameRendered() {
      if (!current.hasRenderedFrame) {
        current.hasRenderedFrame = true;
        post({ type: "status", status: "streaming" });
      }
    }

    function ensureCanvasSize(w, h) {
      if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    function drawBitmap(payload, mime, frame) {
      var copy = new Uint8Array(payload.byteLength);
      copy.set(payload);
      current.bitmapChain = current.bitmapChain
        .then(function () {
          if (current.disposed) return;
          var blob = new Blob([copy], { type: mime });
          if (typeof window.createImageBitmap === "function") {
            return createImageBitmap(blob).then(function (bmp) {
              try {
                if (current.disposed) return;
                ensureCanvasSize(frame.width || bmp.width, frame.height || bmp.height);
                ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
                current.geometryRevision = frame.geometryRevision;
                markFrameRendered();
              } finally {
                bmp.close();
              }
              send({ type: "ack", seq: frame.seq, decodeQueueSize: 0 });
            });
          }
          return new Promise(function (resolve) {
            var url = URL.createObjectURL(blob);
            var img = new Image();
            img.onload = function () {
              URL.revokeObjectURL(url);
              if (!current.disposed) {
                ensureCanvasSize(frame.width || img.naturalWidth, frame.height || img.naturalHeight);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                current.geometryRevision = frame.geometryRevision;
                markFrameRendered();
                send({ type: "ack", seq: frame.seq, decodeQueueSize: 0 });
              }
              resolve();
            };
            img.onerror = function () {
              URL.revokeObjectURL(url);
              resolve();
            };
            img.src = url;
          });
        })
        .catch(function () {});
    }

    function fallbackToJpeg() {
      if (current.disposed || current.codec === "jpeg") return;
      current.codec = "jpeg";
      if (current.decoder) {
        try {
          if (current.decoder.state !== "closed") current.decoder.close();
        } catch (_) {}
        current.decoder = null;
      }
      if (current.ws) {
        try {
          current.ws.close(1000, "switch_jpeg");
        } catch (_) {}
      }
      connectSocket();
    }

    function configureAvc(avcC) {
      if (typeof window.VideoDecoder !== "function") {
        fallbackToJpeg();
        return;
      }
      if (current.decoder) {
        try {
          if (current.decoder.state !== "closed") current.decoder.close();
        } catch (_) {}
        current.decoder = null;
      }
      var copy = new Uint8Array(avcC.byteLength);
      copy.set(avcC);
      try {
        var decoder = new VideoDecoder({
          output: function (vf) {
            try {
              if (!current.disposed) {
                ensureCanvasSize(vf.displayWidth, vf.displayHeight);
                ctx.drawImage(vf, 0, 0, canvas.width, canvas.height);
                markFrameRendered();
              }
            } finally {
              vf.close();
            }
          },
          error: function () {
            fallbackToJpeg();
          }
        });
        decoder.configure({
          codec: deriveCodec(copy),
          description: copy,
          optimizeForLatency: true
        });
        current.decoder = decoder;
      } catch (_) {
        fallbackToJpeg();
      }
    }

    function connectSocket() {
      if (current.disposed) return;
      var params = new URLSearchParams({
        sessionId: config.sessionId,
        viewerId: config.viewerId,
        codec: current.codec,
        interactive: config.interactive ? "true" : "false"
      });
      var wsUrl = withHubQuery(config.access.wsBase + "/stream?" + params.toString(), config.access);
      var ws = new WebSocket(wsUrl);
      ws.binaryType = "arraybuffer";
      current.ws = ws;

      ws.onopen = function () {
        if (current.disposed || current.ws !== ws) return;
        post({ type: "input", connected: Boolean(config.interactive) });
        if (current.pingTimer) clearInterval(current.pingTimer);
        current.pingTimer = setInterval(function () {
          send({ type: "ping" });
        }, 10000);
      };

      ws.onmessage = function (ev) {
        if (current.disposed || current.ws !== ws) return;
        if (typeof ev.data === "string") return;
        var frame = parseFrame(ev.data);
        if (!frame) return;
        current.geometryRevision = frame.geometryRevision;

        if (frame.kind === KIND_CONFIG) {
          configureAvc(frame.payload);
          return;
        }
        if (frame.kind === KIND_VIDEO_KEY || frame.kind === KIND_VIDEO_DELTA) {
          if (!current.decoder || current.decoder.state !== "configured") {
            send({ type: "requestKeyframe" });
            return;
          }
          try {
            var chunkData = new Uint8Array(frame.payload.byteLength);
            chunkData.set(frame.payload);
            current.decoder.decode(
              new EncodedVideoChunk({
                type: frame.kind === KIND_VIDEO_KEY ? "key" : "delta",
                timestamp: frame.timestampUs,
                data: chunkData
              })
            );
            send({
              type: "ack",
              seq: frame.seq,
              decodeQueueSize: current.decoder.decodeQueueSize || 0
            });
          } catch (_) {
            fallbackToJpeg();
          }
          return;
        }
        if (frame.kind === KIND_STILL_FRAME) {
          drawBitmap(frame.payload, "image/png", frame);
          return;
        }
        if (frame.kind === KIND_JPEG_FRAME) {
          drawBitmap(frame.payload, "image/jpeg", frame);
          return;
        }
        if (frame.kind === KIND_STREAM_RESET) {
          send({ type: "requestKeyframe" });
          return;
        }
        if (frame.kind === KIND_STREAM_END) {
          post({ type: "status", status: "error", detail: "Remote session ended." });
        }
      };

      ws.onclose = function (ev) {
        if (current.disposed || current.ws !== ws) return;
        post({ type: "input", connected: false });
        if (ev.code === 4404) {
          post({ type: "status", status: "error", detail: "Remote session was closed." });
          return;
        }
        if (ev.code === 4403 || ev.code === 1008 || !current.hasRenderedFrame) {
          post({ type: "unauthorized" });
          return;
        }
        post({ type: "disconnected", detail: ev.reason || "Stream disconnected." });
      };

      ws.onerror = function () {};
    }

    function normalizedPoint(clientX, clientY) {
      var activeEl = current.usingWebRtc && video ? video : canvas;
      var naturalW = current.usingWebRtc && video ? video.videoWidth : canvas.width;
      var naturalH = current.usingWebRtc && video ? video.videoHeight : canvas.height;
      var rect = activeEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || naturalW <= 0 || naturalH <= 0) {
        return null;
      }
      var mediaAspect = naturalW / naturalH;
      var boxAspect = rect.width / rect.height;
      var drawW = rect.width;
      var drawH = rect.height;
      var offX = 0;
      var offY = 0;
      if (mediaAspect > boxAspect) {
        drawH = rect.width / mediaAspect;
        offY = (rect.height - drawH) / 2;
      } else {
        drawW = rect.height * mediaAspect;
        offX = (rect.width - drawW) / 2;
      }
      var localX = clientX - rect.left - offX;
      var localY = clientY - rect.top - offY;
      var u = Math.max(0, Math.min(1, localX / drawW));
      var v = Math.max(0, Math.min(1, localY / drawH));
      return { u: u, v: v };
    }

    var touchMode = "none";
    var startX = 0;
    var startY = 0;
    var moved = false;
    var dragging = false;
    var lastTapAt = 0;
    var lastTwoMidX = 0;
    var lastTwoMidY = 0;
    var lastPinchDist = 0;

    function clearLongPress() {
      if (current.longPressTimer) {
        clearTimeout(current.longPressTimer);
        current.longPressTimer = null;
      }
    }

    stage.ontouchstart = function (ev) {
      if (!config.interactive) return;
      ev.preventDefault();
      clearLongPress();

      if (ev.touches.length === 1) {
        var t = ev.touches[0];
        touchMode = "single";
        startX = t.clientX;
        startY = t.clientY;
        moved = false;
        dragging = false;

        current.longPressTimer = setTimeout(function () {
          if (touchMode === "single" && !moved) {
            touchMode = "rightclicked";
            var pt = normalizedPoint(startX, startY);
            if (pt) {
              post({ type: "haptic" });
              send({ type: "pointer", action: "move", u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
              send({ type: "pointer", action: "down", button: "right", clickCount: 1, u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
              send({ type: "pointer", action: "up", button: "right", clickCount: 1, u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
            }
          }
        }, 460);
      } else if (ev.touches.length === 2) {
        touchMode = "two";
        var a = ev.touches[0];
        var b = ev.touches[1];
        lastTwoMidX = (a.clientX + b.clientX) / 2;
        lastTwoMidY = (a.clientY + b.clientY) / 2;
        lastPinchDist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      }
    };

    stage.ontouchmove = function (ev) {
      if (!config.interactive) return;
      ev.preventDefault();

      if (touchMode === "single" && ev.touches.length === 1) {
        var t = ev.touches[0];
        var dx = t.clientX - startX;
        var dy = t.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > 8) {
          moved = true;
          clearLongPress();
          if (current.zoom <= 1.01) {
            var downPt = normalizedPoint(startX, startY);
            if (downPt) {
              dragging = true;
              send({ type: "pointer", action: "move", u: downPt.u, v: downPt.v, geometryRevision: current.geometryRevision });
              send({ type: "pointer", action: "down", button: "left", clickCount: 1, u: downPt.u, v: downPt.v, geometryRevision: current.geometryRevision });
            }
          }
        }
        if (moved) {
          if (current.zoom > 1.01) {
            current.panX += t.clientX - startX;
            current.panY += t.clientY - startY;
            startX = t.clientX;
            startY = t.clientY;
            applyTransform();
          } else if (dragging) {
            var movePt = normalizedPoint(t.clientX, t.clientY);
            if (movePt) {
              send({ type: "pointer", action: "move", u: movePt.u, v: movePt.v, geometryRevision: current.geometryRevision });
            }
          }
        }
      } else if (ev.touches.length === 2) {
        clearLongPress();
        touchMode = "two";
        var a = ev.touches[0];
        var b = ev.touches[1];
        var midX = (a.clientX + b.clientX) / 2;
        var midY = (a.clientY + b.clientY) / 2;
        var dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

        if (lastPinchDist > 12 && Math.abs(dist - lastPinchDist) > 6) {
          var nextZoom = Math.max(1, Math.min(4, current.zoom * (dist / lastPinchDist)));
          current.zoom = nextZoom;
          applyTransform();
        } else {
          var scrollPt = normalizedPoint(midX, midY);
          if (scrollPt) {
            send({
              type: "wheel",
              u: scrollPt.u,
              v: scrollPt.v,
              deltaX: (lastTwoMidX - midX) * 1.5,
              deltaY: (lastTwoMidY - midY) * 1.5,
              geometryRevision: current.geometryRevision
            });
          }
        }
        lastTwoMidX = midX;
        lastTwoMidY = midY;
        lastPinchDist = dist;
      }
    };

    stage.ontouchend = function (ev) {
      if (!config.interactive) return;
      ev.preventDefault();
      clearLongPress();

      if (touchMode === "single") {
        var changed = ev.changedTouches[0];
        var pt = changed ? normalizedPoint(changed.clientX, changed.clientY) : normalizedPoint(startX, startY);
        if (dragging && pt) {
          send({ type: "pointer", action: "up", button: "left", clickCount: 1, u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
        } else if (!moved && pt) {
          var now = Date.now();
          var clickCount = now - lastTapAt < 320 ? 2 : 1;
          lastTapAt = clickCount === 2 ? 0 : now;
          send({ type: "pointer", action: "move", u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
          send({ type: "pointer", action: "down", button: "left", clickCount: clickCount, u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
          send({ type: "pointer", action: "up", button: "left", clickCount: clickCount, u: pt.u, v: pt.v, geometryRevision: current.geometryRevision });
        }
      }
      if (ev.touches.length === 0) {
        touchMode = "none";
        dragging = false;
      }
    };

    function connectWebRtcOrFallback() {
      if (typeof window.RTCPeerConnection !== "function" || !video) {
        connectSocket();
        return;
      }
      var pc = new RTCPeerConnection({ iceServers: [] });
      current.pc = pc;
      var wantHevc = false;
      try {
        var caps = window.RTCRtpReceiver && RTCRtpReceiver.getCapabilities ? RTCRtpReceiver.getCapabilities("video") : null;
        if (caps && caps.codecs) {
          for (var ci = 0; ci < caps.codecs.length; ci++) {
            var mime = String(caps.codecs[ci].mimeType || "").toLowerCase();
            if (mime === "video/h265" || mime === "video/hevc") {
              wantHevc = true;
              break;
            }
          }
        }
      } catch (_) {}

      var tr = pc.addTransceiver("video", { direction: "recvonly" });
      if (wantHevc && tr && typeof tr.setCodecPreferences === "function") {
        try {
          var vCaps = RTCRtpReceiver.getCapabilities("video").codecs || [];
          var hevcList = [];
          var otherList = [];
          for (var k = 0; k < vCaps.length; k++) {
            var m = String(vCaps[k].mimeType || "").toLowerCase();
            if (m === "video/h265" || m === "video/hevc") hevcList.push(vCaps[k]);
            else otherList.push(vCaps[k]);
          }
          tr.setCodecPreferences(hevcList.concat(otherList));
        } catch (_) {}
      }

      var dc = pc.createDataChannel("control", { ordered: true });
      current.dc = dc;
      dc.onopen = function () {
        if (current.disposed || current.pc !== pc) return;
        post({ type: "input", connected: Boolean(config.interactive) });
        if (current.pingTimer) clearInterval(current.pingTimer);
        current.pingTimer = setInterval(function () {
          send({ type: "ping" });
        }, 10000);
      };
      dc.onmessage = function (ev) {
        if (current.disposed || typeof ev.data !== "string") return;
        try {
          var msg = JSON.parse(ev.data);
          if (msg && msg.type === "geometryChanged" && typeof msg.geometryRevision === "number") {
            current.geometryRevision = msg.geometryRevision;
          }
        } catch (_) {}
      };

      pc.ontrack = function (ev) {
        if (current.disposed || current.pc !== pc) return;
        try {
          if (ev.receiver && "jitterBufferTarget" in ev.receiver) ev.receiver.jitterBufferTarget = 0;
          if (ev.receiver && "playoutDelayHint" in ev.receiver) ev.receiver.playoutDelayHint = 0;
        } catch (_) {}
        var stream = (ev.streams && ev.streams[0]) ? ev.streams[0] : new MediaStream([ev.track]);
        video.srcObject = stream;
        video.style.display = "block";
        canvas.style.display = "none";
        current.usingWebRtc = true;
        var p = video.play();
        if (p && p.catch) p.catch(function () {});
      };

      video.onloadeddata = function () {
        if (!current.disposed && current.usingWebRtc) {
          markFrameRendered();
        }
      };

      var fallbackDone = false;
      function fallbackToWs() {
        if (fallbackDone || current.disposed) return;
        fallbackDone = true;
        if (current.rtcTimer) {
          clearTimeout(current.rtcTimer);
          current.rtcTimer = null;
        }
        current.usingWebRtc = false;
        video.style.display = "none";
        video.srcObject = null;
        canvas.style.display = "block";
        try { dc.close(); } catch (_) {}
        try { pc.close(); } catch (_) {}
        current.dc = null;
        current.pc = null;
        connectSocket();
      }

      pc.oniceconnectionstatechange = function () {
        if (current.disposed || current.pc !== pc) return;
        var st = pc.iceConnectionState;
        if (st === "connected" || st === "completed") {
          if (current.rtcTimer) {
            clearTimeout(current.rtcTimer);
            current.rtcTimer = null;
          }
          markFrameRendered();
        } else if (st === "failed" && !current.hasRenderedFrame) {
          fallbackToWs();
        } else if ((st === "failed" || st === "disconnected") && current.hasRenderedFrame) {
          post({ type: "disconnected", detail: "WebRTC stream disconnected." });
        }
      };

      current.rtcTimer = setTimeout(function () {
        if (!current.hasRenderedFrame) fallbackToWs();
      }, 3800);

      pc.createOffer()
        .then(function (offer) {
          return pc.setLocalDescription(offer).then(function () {
            var offerSdp = (pc.localDescription && pc.localDescription.sdp) || offer.sdp;
            var rtcUrl = withHubQuery(config.access.httpBase + "/webrtc", config.access);
            return fetch(rtcUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: config.access.credentials ? "include" : "omit",
              body: JSON.stringify({
                sessionId: config.sessionId,
                offerSdp: offerSdp,
                fps: 60,
                preferredCodec: wantHevc ? "H265" : "H264",
                maxBitrateMbps: 20
              })
            });
          });
        })
        .then(function (res) {
          if (!res || !res.ok) {
            throw new Error("webrtc_unavailable");
          }
          return res.json();
        })
        .then(function (ans) {
          if (current.disposed || current.pc !== pc) return;
          return pc.setRemoteDescription({ type: "answer", sdp: ans.answerSdp });
        })
        .catch(function () {
          fallbackToWs();
        });
    }

    connectWebRtcOrFallback();
  }

  window.T3SurfaceStream = {
    start: start,
    stop: stopCurrent,
    commitText: function (text) {
      if (state && typeof text === "string" && text.length > 0) {
        state.send({ type: "commitText", text: text });
      }
    },
    sendKey: function (key, modifiers) {
      if (!state || typeof key !== "string") return;
      var mods = Array.isArray(modifiers) ? modifiers : [];
      state.send({ type: "key", action: "down", key: key, modifiers: mods });
      state.send({ type: "key", action: "up", key: key, modifiers: mods });
    },
    clipboardPaste: function (text) {
      if (state && typeof text === "string") {
        state.send({ type: "clipboardWrite", text: text, triggerPaste: true });
      }
    },
    resetZoom: function () {
      if (state && state.applyTransform) {
        state.zoom = 1;
        state.panX = 0;
        state.panY = 0;
        state.applyTransform();
      }
    }
  };
})();
`;

export function surfaceStreamDocument(
  configuration: string,
  stoppedDetail = "Remote surface viewer stopped unexpectedly.",
): string {
  const safeConfiguration = configuration.replace(/</g, "\\u003c");
  const safeScript = SURFACE_STREAM_SCRIPT.replace(/<\/script/gi, "<\\/script");
  const safeStoppedDetail = JSON.stringify(stoppedDetail).replace(/</g, "\\u003c");
  const failure = `window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:"status",status:"error",detail:${safeStoppedDetail}}));`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;}#stage{width:100%;height:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;}#surface,#rtcVideo{width:100%;height:100%;object-fit:contain;transform-origin:center center;}#rtcVideo{display:none;}</style></head><body><div id="stage"><video id="rtcVideo" playsinline muted autoplay></video><canvas id="surface"></canvas></div><script>window.addEventListener("error",function(){${failure}});window.addEventListener("unhandledrejection",function(){${failure}});\n${safeScript}\ntry{window.T3SurfaceStream.start(${safeConfiguration});}catch(_){${failure}}</script></body></html>`;
}

export function surfaceStreamMessage(data: string) {
  try {
    const message: unknown = JSON.parse(data);
    if (typeof message !== "object" || message === null || !("type" in message)) return null;
    if (message.type === "unauthorized" || message.type === "retry" || message.type === "haptic") {
      return { type: message.type } as const;
    }
    if (
      message.type === "input" &&
      "connected" in message &&
      typeof message.connected === "boolean"
    ) {
      return { type: message.type, connected: message.connected } as const;
    }
    if (
      message.type === "disconnected" &&
      (!("detail" in message) || typeof message.detail === "string")
    ) {
      return {
        type: message.type,
        detail:
          "detail" in message && typeof message.detail === "string" ? message.detail : undefined,
      } as const;
    }
    if (
      message.type === "status" &&
      "status" in message &&
      (message.status === "connecting" ||
        message.status === "streaming" ||
        message.status === "error") &&
      (!("detail" in message) || typeof message.detail === "string")
    ) {
      return {
        type: message.type,
        status: message.status,
        detail:
          "detail" in message && typeof message.detail === "string" ? message.detail : undefined,
      } as const;
    }
  } catch {}
  return null;
}

export interface SurfaceStreamRef {
  commitText: (text: string) => void;
  sendKey: (key: string, modifiers?: ReadonlyArray<RemoteSurfaceKeyModifier>) => void;
  clipboardPaste: (text: string) => void;
  resetZoom: () => void;
}

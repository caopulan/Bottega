import type { DeviceHubAccess } from "@renaissancemind/client-runtime/device/hub-access";
import {
  extractDomModifiers,
  type SurfaceClientControlEvent,
} from "@renaissancemind/client-runtime/surfaces/protocol";
import {
  createRemoteSurfaceStreamClient,
  type RemoteSurfaceStreamClient,
  type RemoteSurfaceStreamStats,
  uploadRemoteSurfaceFile,
} from "@renaissancemind/client-runtime/surfaces/stream";
import type { EnvironmentId, RemoteSurfacePointerButton } from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import { UploadIcon } from "lucide-react";
import {
  type ClipboardEvent,
  type CompositionEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type WheelEvent,
} from "react";

import { cn, isMacPlatform } from "../../lib/utils";
import { renewRemoteSurfaceStreamAccess } from "../../state/remoteSurfaces";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";

function makeViewerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `web-${hex}`;
  }
  return `web-${Math.random().toString(36).slice(2, 10)}`;
}

function domButtonToSurfaceButton(button: number): RemoteSurfacePointerButton {
  if (button === 2) return "right";
  if (button === 1) return "middle";
  return "left";
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

async function readBlobAsBase64(blob: Blob): Promise<string | null> {
  try {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  } catch {
    return null;
  }
}

async function transferDroppedFiles(options: {
  readonly access: DeviceHubAccess;
  readonly sessionId: string;
  readonly viewerId: string;
  readonly files: ReadonlyArray<File>;
}): Promise<{ readonly okCount: number; readonly errorMessage: string | null }> {
  let okCount = 0;
  let lastError: string | null = null;
  for (let index = 0; index < options.files.length; index += 1) {
    const file = options.files[index]!;
    try {
      await uploadRemoteSurfaceFile({
        access: options.access,
        sessionId: options.sessionId,
        viewerId: options.viewerId,
        file,
        triggerPaste: index === options.files.length - 1,
      });
      okCount += 1;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  return { okCount, errorMessage: lastError };
}

const NON_TEXT_KEYS = new Set([
  "Enter",
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
]);

export function SurfaceViewport(props: {
  readonly environmentId: EnvironmentId;
  readonly sessionId: string;
  readonly access: DeviceHubAccess | null;
  readonly viewOnly: boolean;
  readonly scaleMode: "fit" | "actual";
  readonly preferredFps?: 60 | 120;
  readonly geometryWidth: number;
  readonly geometryHeight: number;
  readonly geometryScaleFactor: number;
  readonly onStatsChange?: (stats: RemoteSurfaceStreamStats) => void;
}) {
  const gt = useGT();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imeInputRef = useRef<HTMLTextAreaElement | null>(null);
  const streamRef = useRef<RemoteSurfaceStreamClient | null>(null);
  const [viewerId] = useState(makeViewerId);
  const composingRef = useRef(false);
  const pointerDownRef = useRef(false);

  const [stats, setStats] = useState<RemoteSurfaceStreamStats>({
    connected: false,
    transport: "connecting",
    networkPath: null,
    renderMode: "connecting",
    fps: props.preferredFps ?? 60,
    rttMs: null,
    width: props.geometryWidth,
    height: props.geometryHeight,
    scaleFactor: props.geometryScaleFactor,
    geometryRevision: 0,
    framesReceived: 0,
    closeReason: null,
  });
  const [imeAnchor, setImeAnchor] = useState<{ readonly x: number; readonly y: number }>({
    x: 24,
    y: 24,
  });
  const [dragActive, setDragActive] = useState(false);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);

  const clientIsMac = typeof navigator !== "undefined" && isMacPlatform(navigator.platform);
  const mapCtrlToMeta = !clientIsMac;

  const notifyStatsChange = useEffectEvent((next: RemoteSurfaceStreamStats) => {
    props.onStatsChange?.(next);
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- connects the P2P WebRTC video / WS fallback canvas stream to the DOM elements
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    const access = props.access;
    if (!canvas || !access) return;

    const client = createRemoteSurfaceStreamClient({
      canvas,
      video,
      sessionId: props.sessionId,
      viewerId,
      access,
      interactive: !props.viewOnly,
      preferredFps: props.preferredFps ?? 60,
      renewAccess: () => renewRemoteSurfaceStreamAccess(props.environmentId),
      onStats: (next) => {
        setStats(next);
        notifyStatsChange(next);
      },
    });
    streamRef.current = client;
    return () => {
      if (streamRef.current === client) {
        streamRef.current = null;
      }
      client.dispose();
    };
  }, [
    props.access,
    props.environmentId,
    props.preferredFps,
    props.sessionId,
    props.viewOnly,
    viewerId,
  ]);

  const sendEvent = (event: SurfaceClientControlEvent) => {
    if (props.viewOnly && event.type !== "ack" && event.type !== "ping") return;
    streamRef.current?.send(event);
  };

  const computeNormalizedCoords = (clientX: number, clientY: number) => {
    const activeSurface = stats.transport === "webrtc" ? videoRef.current : canvasRef.current;
    const target = activeSurface ?? stageRef.current;
    if (!target) return null;
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      u: clamp01((clientX - rect.left) / rect.width),
      v: clamp01((clientY - rect.top) / rect.height),
      localX: Math.max(8, Math.round(clientX - rect.left)),
      localY: Math.max(8, Math.round(clientY - rect.top)),
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (props.viewOnly) return;
    const coords = computeNormalizedCoords(event.clientX, event.clientY);
    if (!coords) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerDownRef.current = true;
    setImeAnchor({ x: coords.localX, y: coords.localY });
    imeInputRef.current?.focus({ preventScroll: true });

    sendEvent({
      type: "pointer",
      action: "down",
      u: coords.u,
      v: coords.v,
      button: domButtonToSurfaceButton(event.button),
      clickCount: Math.max(1, Math.min(3, event.detail || 1)),
      modifiers: extractDomModifiers(event, { mapCtrlToMeta }),
      geometryRevision: stats.geometryRevision,
    });
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (props.viewOnly) return;
    if (!pointerDownRef.current && event.buttons === 0) {
      const coords = computeNormalizedCoords(event.clientX, event.clientY);
      if (!coords) return;
      sendEvent({
        type: "pointer",
        action: "move",
        u: coords.u,
        v: coords.v,
        modifiers: extractDomModifiers(event, { mapCtrlToMeta }),
        geometryRevision: stats.geometryRevision,
      });
      return;
    }
    const coords = computeNormalizedCoords(event.clientX, event.clientY);
    if (!coords) return;
    sendEvent({
      type: "pointer",
      action: "move",
      u: coords.u,
      v: coords.v,
      button: domButtonToSurfaceButton(event.button),
      modifiers: extractDomModifiers(event, { mapCtrlToMeta }),
      geometryRevision: stats.geometryRevision,
    });
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (props.viewOnly) return;
    pointerDownRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const coords = computeNormalizedCoords(event.clientX, event.clientY);
    if (!coords) return;
    sendEvent({
      type: "pointer",
      action: "up",
      u: coords.u,
      v: coords.v,
      button: domButtonToSurfaceButton(event.button),
      clickCount: Math.max(1, Math.min(3, event.detail || 1)),
      modifiers: extractDomModifiers(event, { mapCtrlToMeta }),
      geometryRevision: stats.geometryRevision,
    });
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (props.viewOnly) return;
    const coords = computeNormalizedCoords(event.clientX, event.clientY);
    if (!coords) return;
    sendEvent({
      type: "wheel",
      u: coords.u,
      v: coords.v,
      deltaX: Math.max(-2400, Math.min(2400, event.deltaX)),
      deltaY: Math.max(-2400, Math.min(2400, event.deltaY)),
      modifiers: extractDomModifiers(event, { mapCtrlToMeta }),
      geometryRevision: stats.geometryRevision,
    });
  };

  const handleCompositionStart = () => {
    composingRef.current = true;
  };

  const handleCompositionEnd = (event: CompositionEvent<HTMLTextAreaElement>) => {
    composingRef.current = false;
    const committed = event.data;
    event.currentTarget.value = "";
    if (!props.viewOnly && committed && committed.length > 0) {
      sendEvent({ type: "commitText", text: committed });
    }
  };

  const handleTextareaInput = (event: FormEvent<HTMLTextAreaElement>) => {
    if (composingRef.current || event.nativeEvent instanceof CompositionEvent) return;
    const target = event.currentTarget;
    const value = target.value;
    target.value = "";
    if (!props.viewOnly && value.length > 0) {
      sendEvent({ type: "commitText", text: value });
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (props.viewOnly || composingRef.current || event.nativeEvent.isComposing) return;
    const modifiers = extractDomModifiers(event, { mapCtrlToMeta });
    const hasCommandOrCtrl = modifiers.includes("meta") || modifiers.includes("ctrl");

    // Let browser/OS fire native `paste` event on ⌘V / Ctrl+V so local clipboard data bridges cleanly.
    if (hasCommandOrCtrl && event.key.toLowerCase() === "v" && !event.shiftKey && !event.altKey) {
      return;
    }

    if (hasCommandOrCtrl || NON_TEXT_KEYS.has(event.key)) {
      event.preventDefault();
      sendEvent({
        type: "key",
        action: "down",
        key: event.key,
        modifiers,
      });
    }
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (props.viewOnly || composingRef.current || event.nativeEvent.isComposing) return;
    const modifiers = extractDomModifiers(event, { mapCtrlToMeta });
    const hasCommandOrCtrl = modifiers.includes("meta") || modifiers.includes("ctrl");
    if (hasCommandOrCtrl && event.key.toLowerCase() === "v" && !event.shiftKey && !event.altKey) {
      return;
    }
    if (hasCommandOrCtrl || NON_TEXT_KEYS.has(event.key)) {
      event.preventDefault();
      sendEvent({
        type: "key",
        action: "up",
        key: event.key,
        modifiers,
      });
    }
  };

  const handleFilesTransfer = async (files: ReadonlyArray<File>) => {
    if (props.viewOnly || !props.access || files.length === 0) return;
    setUploadingFileName(files[0]!.name);
    const outcome = await transferDroppedFiles({
      access: props.access,
      sessionId: props.sessionId,
      viewerId,
      files,
    });
    setUploadingFileName(null);

    if (outcome.errorMessage) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("File transfer failed"),
          description: outcome.errorMessage,
        }),
      );
      return;
    }
    toastManager.add(
      stackedThreadToast({
        type: "success",
        title: gt("Sent to remote app"),
        description:
          files.length === 1
            ? gt("Pasted {name} into the active remote window.", { name: files[0]!.name })
            : gt("Transferred {count} files to the remote machine.", { count: files.length }),
      }),
    );
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (props.viewOnly) return;
    const clipboard = event.clipboardData;
    if (!clipboard) return;

    const files = Array.from(clipboard.files);
    if (files.length > 0) {
      event.preventDefault();
      const single = files[0]!;
      if (files.length === 1 && single.type === "image/png" && single.size <= 16 * 1024 * 1024) {
        const pngBase64 = await readBlobAsBase64(single);
        if (pngBase64) {
          sendEvent({ type: "clipboardWrite", pngBase64, triggerPaste: true });
          return;
        }
      }
      await handleFilesTransfer(files);
      return;
    }

    const plainText = clipboard.getData("text/plain");
    if (plainText.length > 0) {
      event.preventDefault();
      sendEvent({ type: "clipboardWrite", text: plainText, triggerPaste: true });
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (props.viewOnly) return;
    if (event.dataTransfer.types.includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      if (!dragActive) setDragActive(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (props.viewOnly) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      void handleFilesTransfer(files);
    }
  };

  const logicalWidth = Math.max(
    1,
    Math.round((stats.width || props.geometryWidth) / Math.max(1, stats.scaleFactor || 1)),
  );
  const logicalHeight = Math.max(
    1,
    Math.round((stats.height || props.geometryHeight) / Math.max(1, stats.scaleFactor || 1)),
  );

  const isWebRtcActive = stats.transport === "webrtc";
  const surfaceStyle =
    props.scaleMode === "actual"
      ? { width: `${logicalWidth}px`, height: `${logicalHeight}px` }
      : {
          aspectRatio: `${stats.width || props.geometryWidth} / ${stats.height || props.geometryHeight}`,
        };
  const surfaceClassName = cn(
    "rounded-md bg-black shadow-lg",
    props.scaleMode === "fit" ? "max-h-full max-w-full object-contain" : "shrink-0",
    props.viewOnly ? "cursor-default" : "cursor-crosshair",
  );

  return (
    <div
      className={cn(
        "scrollbar-gutter-both relative flex min-h-0 flex-1 select-none items-center justify-center bg-background",
        props.scaleMode === "actual" ? "overflow-auto p-3" : "overflow-hidden p-2",
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className="relative flex max-h-full max-w-full items-center justify-center"
      >
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          style={surfaceStyle}
          className={cn(surfaceClassName, isWebRtcActive ? "block" : "hidden")}
        />
        <canvas
          ref={canvasRef}
          width={props.geometryWidth}
          height={props.geometryHeight}
          style={surfaceStyle}
          className={cn(surfaceClassName, isWebRtcActive ? "hidden" : "block")}
        />
        <textarea
          ref={imeInputRef}
          aria-label={gt("Remote surface keyboard input")}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onInput={handleTextareaInput}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onPaste={(event) => void handlePaste(event)}
          onBlur={() => sendEvent({ type: "releaseAll" })}
          style={{ left: `${imeAnchor.x}px`, top: `${imeAnchor.y}px` }}
          className="pointer-events-none absolute size-px resize-none overflow-hidden opacity-0 outline-none"
        />
      </div>

      {!stats.connected && stats.framesReceived === 0 && stats.renderMode !== "closed" ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/60 backdrop-blur-xs">
          <Spinner className="size-5" />
          <span className="text-muted-foreground text-xs">
            <T>Connecting live stream…</T>
          </span>
        </div>
      ) : null}

      {uploadingFileName ? (
        <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border/70 bg-background/95 px-3 py-1.5 text-xs shadow-md">
          <Spinner className="size-3.5" />
          <span>
            <T>
              Sending <Var>{uploadingFileName}</Var>…
            </T>
          </span>
        </div>
      ) : null}

      {dragActive ? (
        <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-info border-dashed bg-background/85 backdrop-blur-xs">
          <UploadIcon className="size-6 text-info" />
          <p className="font-medium text-foreground text-sm">
            <T>Drop file to send and paste into remote window</T>
          </p>
        </div>
      ) : null}
    </div>
  );
}

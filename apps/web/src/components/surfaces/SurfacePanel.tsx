import type { RemoteSurfaceStreamStats } from "@renaissancemind/client-runtime/surfaces/stream";
import type {
  EnvironmentId,
  RemoteSurfaceSession,
  ScopedThreadRef,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import {
  AppWindowIcon,
  ArrowDownLeftIcon,
  CameraIcon,
  ExternalLinkIcon,
  Maximize2Icon,
  MonitorIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
} from "lucide-react";
import { useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { isElectron } from "../../env";
import { cn, isMacPlatform } from "../../lib/utils";
import { useRightPanelStore } from "../../rightPanelStore";
import {
  openRemoteSurfaceLauncher,
  remoteSurfaceEnvironment,
  useRemoteSurfaceState,
  useRemoteSurfaceStreamAccess,
} from "../../state/remoteSurfaces";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  buildThreadWindowRoutePath,
  dockBackCurrentWindow,
  hasDesktopWindowsBridge,
  openSurfaceWindow,
  toggleCurrentWindowAlwaysOnTop,
  useWindowSessionStore,
} from "../../windowSession";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SurfacePermissionBlockingCard, SurfaceViewOnlyBanner } from "./SurfacePermissionCard";
import { SurfaceViewport } from "./SurfaceViewport";

function decodePngBase64ToFile(base64: string, fileName: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], fileName, { type: "image/png" });
}

export function SurfacePanel(props: {
  readonly mode: "embedded" | "window";
  readonly environmentId: EnvironmentId;
  readonly sessionId: string;
  readonly threadRef?: ScopedThreadRef | null;
  readonly onCloseSurface?: () => void;
}) {
  const gt = useGT();
  const { state, loaded } = useRemoteSurfaceState(props.environmentId);
  const access = useRemoteSurfaceStreamAccess(props.environmentId);
  const alwaysOnTop = useWindowSessionStore((s) => s.alwaysOnTop);

  const selectWindowCmd = useAtomCommand(remoteSurfaceEnvironment.selectWindow);
  const setInputModeCmd = useAtomCommand(remoteSurfaceEnvironment.setInputMode);
  const snapshotCmd = useAtomCommand(remoteSurfaceEnvironment.snapshot);
  const openCmd = useAtomCommand(remoteSurfaceEnvironment.open);

  const [scaleMode, setScaleMode] = useState<"fit" | "actual">("fit");
  const [preferredFps, setPreferredFps] = useState<60 | 120>(60);
  const [capturingSnapshot, setCapturingSnapshot] = useState(false);
  const [streamStats, setStreamStats] = useState<RemoteSurfaceStreamStats | null>(null);

  const session: RemoteSurfaceSession | undefined = state.sessions.find(
    (entry) => entry.sessionId === props.sessionId && entry.status !== "ended",
  );

  const isMacDesktopWindow =
    props.mode === "window" &&
    isElectron &&
    typeof navigator !== "undefined" &&
    isMacPlatform(navigator.platform);

  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-muted-foreground text-xs">
        <T>Loading remote surface…</T>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <MonitorIcon className="size-5" />
        </div>
        <div className="max-w-xs space-y-1">
          <h3 className="font-medium text-foreground text-sm">
            <T>Remote surface closed</T>
          </h3>
          <p className="text-muted-foreground text-xs">
            <T>
              The app or screen stream has ended. Open another app or screen whenever you are ready.
            </T>
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            openRemoteSurfaceLauncher({
              environmentId: props.environmentId,
              threadRef: props.threadRef ?? null,
            })
          }
        >
          <PlusIcon className="size-3.5" />
          <T>Open App or Screen…</T>
        </Button>
      </div>
    );
  }

  const handleSelectWindow = async (windowId: string | null) => {
    if (windowId === session.activeWindowId) return;
    await selectWindowCmd({
      environmentId: props.environmentId,
      input: { sessionId: session.sessionId, windowId },
    });
  };

  const handlePopOutChildWindow = async (windowId: string, windowTitle: string) => {
    const opened = await openCmd({
      environmentId: props.environmentId,
      input: {
        targetEnvironmentId: session.targetEnvironmentId,
        target: {
          kind: "window",
          windowId,
          title: windowTitle,
        },
        ...(props.threadRef ? { threadId: props.threadRef.threadId } : {}),
        presentation: "window",
      },
    });
    if (opened._tag === "Success") {
      await openSurfaceWindow({
        environmentId: props.environmentId,
        sessionId: opened.value.sessionId,
        preferredSize: {
          width: Math.round(opened.value.geometry.width),
          height: Math.round(opened.value.geometry.height + 52),
        },
      });
    }
  };

  const handleToggleInputMode = async () => {
    const nextMode = session.inputMode === "hid" ? "directed" : "hid";
    await setInputModeCmd({
      environmentId: props.environmentId,
      input: { sessionId: session.sessionId, inputMode: nextMode },
    });
  };

  const handleCaptureSnapshotToChat = async () => {
    setCapturingSnapshot(true);
    const result = await snapshotCmd({
      environmentId: props.environmentId,
      input: {
        sessionId: session.sessionId,
        includeImage: true,
        includeAccessibility: false,
      },
    });
    setCapturingSnapshot(false);

    if (result._tag !== "Success" || !result.value.image) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Snapshot failed"),
          description: gt("Could not capture a PNG snapshot of this remote surface."),
        }),
      );
      return;
    }

    const safeName =
      session.title.replace(/[^\w.\-\u4e00-\u9fa5]+/g, "-").slice(0, 48) || "surface";
    const fileName = `${safeName}-${result.value.snapshotId}.png`;
    const file = decodePngBase64ToFile(result.value.image.data, fileName);
    const dataUrl = `data:image/png;base64,${result.value.image.data}`;

    const targetThreadRef =
      props.threadRef ??
      (session.threadId
        ? { environmentId: props.environmentId, threadId: session.threadId }
        : null);

    if (targetThreadRef) {
      const added = useComposerDraftStore.getState().addImage(targetThreadRef, {
        type: "image",
        id: `surface-snap-${result.value.snapshotId}`,
        name: fileName,
        mimeType: "image/png",
        sizeBytes: file.size,
        file,
        previewUrl: dataUrl,
      });
      if (added) {
        toastManager.add(
          stackedThreadToast({
            type: "success",
            title: gt("Attached to chat"),
            description: gt("Added a lossless snapshot of {title} to your composer draft.", {
              title: session.title,
            }),
          }),
        );
        return;
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard?.write) {
      void navigator.clipboard
        .write([new ClipboardItem({ "image/png": file })])
        .then(() =>
          toastManager.add(
            stackedThreadToast({
              type: "success",
              title: gt("Snapshot copied"),
              description: gt("Copied a lossless PNG snapshot of {title} to your clipboard.", {
                title: session.title,
              }),
            }),
          ),
        )
        .catch(() => undefined);
    }
  };

  const handlePopOutWindow = async () => {
    const logicalWidth = Math.max(420, Math.min(1440, Math.round(session.geometry.width)));
    const logicalHeight = Math.max(340, Math.min(960, Math.round(session.geometry.height + 56)));
    await openSurfaceWindow({
      environmentId: props.environmentId,
      sessionId: session.sessionId,
      preferredSize: { width: logicalWidth, height: logicalHeight },
    });
    props.onCloseSurface?.();
  };

  const handleDockBack = async () => {
    const targetThreadRef =
      props.threadRef ??
      (session.threadId
        ? { environmentId: props.environmentId, threadId: session.threadId }
        : null);
    if (targetThreadRef) {
      useRightPanelStore.getState().openRemoteSurface(targetThreadRef, {
        sessionId: session.sessionId,
        title: session.title,
        targetEnvironmentLabel: session.targetEnvironmentLabel,
        iconDataUrl: session.iconDataUrl,
      });
      await dockBackCurrentWindow(buildThreadWindowRoutePath(targetThreadRef));
      return;
    }
    await dockBackCurrentWindow("/");
  };

  const renderBadgeLabel =
    streamStats?.renderMode === "webrtc-hevc"
      ? streamStats.networkPath === "tailscale"
        ? "Tailscale P2P · HEVC"
        : "P2P · HEVC"
      : streamStats?.renderMode === "webrtc-avc"
        ? streamStats.networkPath === "tailscale"
          ? "Tailscale P2P · H.264"
          : "P2P · H.264"
        : streamStats?.renderMode === "still-png"
          ? "Relay · Lossless"
          : streamStats?.renderMode === "avc"
            ? "Relay · H.264"
            : streamStats?.renderMode === "jpeg"
              ? "Relay · JPEG"
              : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/95 px-2.5 py-1.5",
          isMacDesktopWindow && "pl-20 [-webkit-app-region:drag]",
        )}
      >
        <div className="flex min-w-0 items-center gap-2 [-webkit-app-region:no-drag]">
          {session.iconDataUrl ? (
            <img
              src={session.iconDataUrl}
              alt=""
              className="size-4 shrink-0 rounded-xs object-contain"
            />
          ) : session.target.kind === "display" ? (
            <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <AppWindowIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate font-medium text-foreground text-xs">{session.title}</span>
          <Badge variant="outline">
            {session.hopPath.length > 1
              ? gt("{machine} ({count} hops)", {
                  machine: session.targetEnvironmentLabel,
                  count: session.hopPath.length,
                })
              : session.targetEnvironmentLabel}
          </Badge>
          {renderBadgeLabel ? <Badge variant="secondary">{renderBadgeLabel}</Badge> : null}
        </div>

        <div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setPreferredFps(preferredFps === 60 ? 120 : 60)}
                />
              }
            >
              {`${preferredFps}fps`}
            </TooltipTrigger>
            <TooltipPopup side="bottom">
              {preferredFps === 120
                ? gt("120fps high-refresh mode: click for 60fps")
                : gt("60fps standard mode: click for 120fps high-refresh")}
            </TooltipPopup>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setScaleMode(scaleMode === "fit" ? "actual" : "fit")}
                />
              }
            >
              {scaleMode === "fit" ? gt("Fit") : "1:1"}
            </TooltipTrigger>
            <TooltipPopup side="bottom">
              {scaleMode === "fit"
                ? gt("Scaled to fit panel: click for 1:1 native resolution")
                : gt("1:1 native resolution: click to scale to fit")}
            </TooltipPopup>
          </Tooltip>

          {!session.viewOnly && session.target.kind !== "display" ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button size="xs" variant="ghost" onClick={() => void handleToggleInputMode()} />
                }
              >
                {session.inputMode === "hid" ? gt("Foreground") : gt("Background")}
              </TooltipTrigger>
              <TooltipPopup side="bottom">
                {session.inputMode === "hid"
                  ? gt("Foreground input (recommended for menus, popups, and Electron apps)")
                  : gt("Directed background input (posts events directly to app process)")}
              </TooltipPopup>
            </Tooltip>
          ) : null}

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt("Send snapshot to chat")}
                  disabled={capturingSnapshot || session.status === "needs_permission"}
                  onClick={() => void handleCaptureSnapshotToChat()}
                />
              }
            >
              <CameraIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup side="bottom">
              <T>Send lossless snapshot to chat</T>
            </TooltipPopup>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt("Open another remote app or screen")}
                  onClick={() =>
                    openRemoteSurfaceLauncher({
                      environmentId: props.environmentId,
                      targetEnvironmentId: session.targetEnvironmentId,
                      threadRef: props.threadRef ?? null,
                    })
                  }
                />
              }
            >
              <PlusIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup side="bottom">
              <T>Open another app or screen</T>
            </TooltipPopup>
          </Tooltip>

          {props.mode === "embedded" ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Pop out into standalone window")}
                    onClick={() => void handlePopOutWindow()}
                  />
                }
              >
                <Maximize2Icon className="size-3.5" />
              </TooltipTrigger>
              <TooltipPopup side="bottom">
                <T>Pop out as standalone window</T>
              </TooltipPopup>
            </Tooltip>
          ) : (
            <>
              {hasDesktopWindowsBridge() ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant={alwaysOnTop ? "secondary" : "ghost"}
                        aria-label={
                          alwaysOnTop
                            ? gt("Unpin window from top")
                            : gt("Keep window always on top")
                        }
                        onClick={() => void toggleCurrentWindowAlwaysOnTop()}
                      />
                    }
                  >
                    {alwaysOnTop ? (
                      <PinOffIcon className="size-3.5" />
                    ) : (
                      <PinIcon className="size-3.5" />
                    )}
                  </TooltipTrigger>
                  <TooltipPopup side="bottom">
                    {alwaysOnTop ? gt("Disable Always on Top") : gt("Keep Always on Top")}
                  </TooltipPopup>
                </Tooltip>
              ) : null}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button size="xs" variant="outline" onClick={() => void handleDockBack()} />
                  }
                >
                  <ArrowDownLeftIcon className="size-3.5" />
                  <T>Dock</T>
                </TooltipTrigger>
                <TooltipPopup side="bottom">
                  <T>Dock back into workspace panel</T>
                </TooltipPopup>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      {session.target.kind === "app" && session.windows.length >= 1 ? (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-border/50 bg-muted/25 px-2.5 py-1">
          <Button
            size="xs"
            variant={session.activeWindowId === null ? "secondary" : "ghost"}
            onClick={() => void handleSelectWindow(null)}
          >
            <T>App + Menus</T>
          </Button>
          {session.windows.map((win) => {
            const isSelected = win.windowId === session.activeWindowId;
            const label = win.title.trim() || session.title;
            return (
              <div key={win.windowId} className="flex shrink-0 items-center gap-0.5">
                <Button
                  size="xs"
                  variant={isSelected ? "secondary" : "ghost"}
                  onClick={() => void handleSelectWindow(win.windowId)}
                >
                  <span className="max-w-44 truncate">{label}</span>
                </Button>
                {!isSelected ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt("Open {title} in separate window", { title: label })}
                          onClick={() => void handlePopOutChildWindow(win.windowId, label)}
                        />
                      }
                    >
                      <ExternalLinkIcon className="size-3" />
                    </TooltipTrigger>
                    <TooltipPopup side="bottom">
                      <T>
                        Pop out <Var>{label}</Var>
                      </T>
                    </TooltipPopup>
                  </Tooltip>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {session.status === "needs_permission" ? (
        <SurfacePermissionBlockingCard
          environmentId={props.environmentId}
          targetEnvironmentId={session.targetEnvironmentId}
          targetLabel={session.targetEnvironmentLabel}
          permissions={session.permissions}
        />
      ) : (
        <>
          {session.viewOnly ? (
            <SurfaceViewOnlyBanner
              environmentId={props.environmentId}
              targetEnvironmentId={session.targetEnvironmentId}
              targetLabel={session.targetEnvironmentLabel}
            />
          ) : null}
          <SurfaceViewport
            environmentId={props.environmentId}
            sessionId={session.sessionId}
            access={access}
            viewOnly={session.viewOnly}
            scaleMode={scaleMode}
            preferredFps={preferredFps}
            geometryWidth={session.geometry.width}
            geometryHeight={session.geometry.height}
            geometryScaleFactor={session.geometry.scaleFactor}
            onStatsChange={setStreamStats}
          />
        </>
      )}
    </div>
  );
}

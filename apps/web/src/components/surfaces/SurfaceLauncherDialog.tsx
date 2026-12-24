import type {
  EnvironmentId,
  RemoteSurfaceAppSummary,
  RemoteSurfaceCatalog,
  RemoteSurfaceDisplaySummary,
  RemoteSurfacePeerNode,
  RemoteSurfaceTailRemoteAction,
  RemoteSurfaceTarget,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import {
  AppWindowIcon,
  ExternalLinkIcon,
  MonitorIcon,
  PowerIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { usePrimaryEnvironment } from "../../state/environments";
import { remoteSurfaceEnvironment, useSurfaceLauncherStore } from "../../state/remoteSurfaces";
import { useAtomCommand } from "../../state/use-atom-command";
import { useRightPanelStore } from "../../rightPanelStore";
import { openSurfaceWindow } from "../../windowSession";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";

type LauncherFilterTab = "running" | "all" | "displays";

export function SurfaceLauncherDialogHost() {
  const gt = useGT();
  const open = useSurfaceLauncherStore((s) => s.open);
  const requestedEnvId = useSurfaceLauncherStore((s) => s.environmentId);
  const initialTargetEnvId = useSurfaceLauncherStore((s) => s.targetEnvironmentId);
  const threadRef = useSurfaceLauncherStore((s) => s.threadRef);
  const closeLauncher = useSurfaceLauncherStore((s) => s.closeLauncher);
  const primaryEnv = usePrimaryEnvironment();

  const hostEnvironmentId = requestedEnvId ?? primaryEnv?.environmentId ?? null;

  const peersCmd = useAtomCommand(remoteSurfaceEnvironment.peers);
  const catalogCmd = useAtomCommand(remoteSurfaceEnvironment.catalog);
  const openSurfaceCmd = useAtomCommand(remoteSurfaceEnvironment.open);
  const tailRemoteCmd = useAtomCommand(remoteSurfaceEnvironment.tailRemote);

  const [peers, setPeers] = useState<ReadonlyArray<RemoteSurfacePeerNode>>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<EnvironmentId | null>(null);
  const [filterTab, setFilterTab] = useState<LauncherFilterTab>("running");
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<RemoteSurfaceCatalog | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [tailRemoteBusy, setTailRemoteBusy] = useState<string | null>(null);

  const effectiveTargetId = selectedTargetId ?? initialTargetEnvId ?? hostEnvironmentId;

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- loads live linked machine mesh when the launcher dialog opens
  useEffect(() => {
    if (!open || !hostEnvironmentId) return;
    let cancelled = false;
    void peersCmd({ environmentId: hostEnvironmentId, input: {} }).then((res) => {
      if (cancelled) return;
      if (res._tag === "Success") {
        setPeers(res.value.peers);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hostEnvironmentId, open, peersCmd]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- fetches remote app & display catalog from the selected machine
  useEffect(() => {
    if (!open || !hostEnvironmentId || !effectiveTargetId) return;
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoadingCatalog(true);
      setCatalogError(null);
      const res = await catalogCmd({
        environmentId: hostEnvironmentId,
        input: {
          ...(effectiveTargetId !== hostEnvironmentId
            ? { targetEnvironmentId: effectiveTargetId }
            : {}),
          includeInstalled: filterTab === "all",
          includeIcons: true,
        },
      });
      if (cancelled) return;
      setLoadingCatalog(false);
      if (res._tag === "Success") {
        setCatalog(res.value);
      } else {
        setCatalog(null);
        setCatalogError(gt("Could not load apps and displays from that machine."));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [catalogCmd, effectiveTargetId, filterTab, gt, hostEnvironmentId, open]);

  const handleRefreshCatalog = async () => {
    if (!hostEnvironmentId || !effectiveTargetId || loadingCatalog) return;
    setLoadingCatalog(true);
    setCatalogError(null);
    const [peersRes, catalogRes] = await Promise.all([
      peersCmd({ environmentId: hostEnvironmentId, input: {} }),
      catalogCmd({
        environmentId: hostEnvironmentId,
        input: {
          ...(effectiveTargetId !== hostEnvironmentId
            ? { targetEnvironmentId: effectiveTargetId }
            : {}),
          includeInstalled: filterTab === "all",
          includeIcons: true,
        },
      }),
    ]);
    if (peersRes._tag === "Success") {
      setPeers(peersRes.value.peers);
    }
    setLoadingCatalog(false);
    if (catalogRes._tag === "Success") {
      setCatalog(catalogRes.value);
    } else {
      setCatalog(null);
      setCatalogError(gt("Could not load apps and displays from that machine."));
    }
  };

  const handleTailRemoteAction = async (busyKey: string, action: RemoteSurfaceTailRemoteAction) => {
    if (!hostEnvironmentId || !effectiveTargetId) return;
    setTailRemoteBusy(busyKey);
    const res = await tailRemoteCmd({
      environmentId: hostEnvironmentId,
      input: {
        ...(effectiveTargetId !== hostEnvironmentId
          ? { targetEnvironmentId: effectiveTargetId }
          : {}),
        action,
      },
    });
    setTailRemoteBusy(null);
    if (res._tag !== "Success") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("TailRemote action failed"),
          description: gt("Verify TailRemote is installed and Tailscale is connected."),
        }),
      );
      return;
    }
    if (res.value.message) {
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: "TailRemote",
          description: res.value.message,
        }),
      );
    }
    await handleRefreshCatalog();
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      closeLauncher();
      setSelectedTargetId(null);
      setQuery("");
    }
  };

  const handleLaunchTarget = async (
    key: string,
    target: RemoteSurfaceTarget,
    presentation: "panel" | "window",
  ) => {
    if (!hostEnvironmentId || !effectiveTargetId) return;
    setOpeningKey(key);
    const effectivePresentation = threadRef ? presentation : "window";
    const result = await openSurfaceCmd({
      environmentId: hostEnvironmentId,
      input: {
        ...(effectiveTargetId !== hostEnvironmentId
          ? { targetEnvironmentId: effectiveTargetId }
          : {}),
        target,
        ...(threadRef ? { threadId: threadRef.threadId } : {}),
        launchIfNeeded: true,
        presentation: effectivePresentation,
      },
    });
    setOpeningKey(null);

    if (result._tag !== "Success") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not open remote surface"),
          description: gt("Check that the target machine is reachable and allows remote apps."),
        }),
      );
      return;
    }

    const session = result.value;
    closeLauncher();
    if (effectivePresentation === "window" || !threadRef) {
      await openSurfaceWindow({
        environmentId: hostEnvironmentId,
        sessionId: session.sessionId,
        preferredSize: {
          width: Math.max(420, Math.min(1440, Math.round(session.geometry.width))),
          height: Math.max(340, Math.min(960, Math.round(session.geometry.height + 56))),
        },
      });
      return;
    }

    useRightPanelStore.getState().openRemoteSurface(threadRef, {
      sessionId: session.sessionId,
      title: session.title,
      targetEnvironmentLabel: session.targetEnvironmentLabel,
      iconDataUrl: session.iconDataUrl,
    });
  };

  const trimmedQuery = query.trim().toLowerCase();
  const visibleApps: ReadonlyArray<RemoteSurfaceAppSummary> =
    !catalog || filterTab === "displays"
      ? []
      : catalog.apps.filter((app) => {
          if (filterTab === "running" && !app.running) return false;
          if (!trimmedQuery) return true;
          return (
            app.name.toLowerCase().includes(trimmedQuery) ||
            app.appId.toLowerCase().includes(trimmedQuery)
          );
        });

  const visibleDisplays: ReadonlyArray<RemoteSurfaceDisplaySummary> = !catalog
    ? []
    : catalog.displays.filter((display) =>
        !trimmedQuery ? true : display.name.toLowerCase().includes(trimmedQuery),
      );

  const selectedPeer = peers.find((p) => p.environmentId === effectiveTargetId);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>Open Remote App or Screen</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Stream and control any desktop application or full screen from this machine or your
              linked Macs, with zero extra pairing required.
            </T>
          </DialogDescription>
        </DialogHeader>

        <DialogPanel>
          <div className="space-y-3">
            {peers.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {peers.map((peer) => {
                  const active = peer.environmentId === effectiveTargetId;
                  return (
                    <Button
                      key={peer.environmentId}
                      size="xs"
                      variant={active ? "default" : "outline"}
                      disabled={!peer.reachable}
                      onClick={() => setSelectedTargetId(peer.environmentId)}
                    >
                      <span>{peer.label}</span>
                      {peer.hopPath.length > 1 ? (
                        <span className="opacity-75">
                          {gt("({count} hops)", { count: peer.hopPath.length })}
                        </span>
                      ) : null}
                    </Button>
                  );
                })}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  variant={filterTab === "running" ? "secondary" : "ghost"}
                  onClick={() => setFilterTab("running")}
                >
                  <T>Running</T>
                </Button>
                <Button
                  size="xs"
                  variant={filterTab === "all" ? "secondary" : "ghost"}
                  onClick={() => setFilterTab("all")}
                >
                  <T>All Apps</T>
                </Button>
                <Button
                  size="xs"
                  variant={filterTab === "displays" ? "secondary" : "ghost"}
                  onClick={() => setFilterTab("displays")}
                >
                  <T>Displays</T>
                </Button>
              </div>

              <div className="flex flex-1 items-center justify-end gap-1.5">
                <div className="w-full max-w-56">
                  <Input
                    size="sm"
                    value={query}
                    placeholder={gt("Filter apps or bundle ID…")}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt("Refresh catalog")}
                  disabled={loadingCatalog}
                  onClick={() => void handleRefreshCatalog()}
                >
                  <RefreshCwIcon className="size-3.5" />
                </Button>
              </div>
            </div>

            {selectedPeer &&
            (!selectedPeer.supported || !selectedPeer.enabled) &&
            !catalog?.tailRemote?.installed ? (
              <div className="rounded-lg border border-border/70 bg-muted/30 p-4 text-muted-foreground text-xs">
                {selectedPeer.reason ??
                  gt("Remote Apps & Screen is unavailable or turned off on this machine.")}
              </div>
            ) : loadingCatalog && !catalog ? (
              <div className="flex h-56 items-center justify-center gap-2 text-muted-foreground text-xs">
                <Spinner className="size-4" />
                <T>Discovering apps and displays…</T>
              </div>
            ) : catalogError ? (
              <div className="rounded-lg border border-border/70 bg-muted/30 p-4 text-muted-foreground text-xs">
                {catalogError}
              </div>
            ) : (
              <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
                {catalog?.tailRemote?.installed &&
                (filterTab === "displays" || filterTab === "running") ? (
                  <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground text-xs">TailRemote</span>
                        <Badge variant={catalog.tailRemote.running ? "secondary" : "outline"}>
                          {catalog.tailRemote.running ? gt("Running") : gt("Stopped")}
                        </Badge>
                        {catalog.tailRemote.displays.some((d) => d.isVirtual) ? (
                          <Badge variant="secondary">
                            <T>Virtual Display</T>
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {catalog.tailRemote.running ? (
                          <>
                            {(catalog.tailRemote.url ?? catalog.tailRemote.directUrl) ? (
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => {
                                  const targetUrl =
                                    catalog.tailRemote?.url ?? catalog.tailRemote?.directUrl;
                                  if (targetUrl) {
                                    window.open(targetUrl, "_blank", "noopener,noreferrer");
                                  }
                                }}
                              >
                                <ExternalLinkIcon className="size-3" />
                                <T>Web Viewer</T>
                              </Button>
                            ) : null}
                            {catalog.tailRemote.displays.some((d) => d.isVirtual) ? (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={tailRemoteBusy !== null}
                                onClick={() =>
                                  void handleTailRemoteAction("vdisplay-rm", {
                                    kind: "removeVirtualDisplay",
                                  })
                                }
                              >
                                {tailRemoteBusy === "vdisplay-rm"
                                  ? gt("Removing…")
                                  : gt("Remove Virtual Display")}
                              </Button>
                            ) : (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={tailRemoteBusy !== null}
                                onClick={() =>
                                  void handleTailRemoteAction("vdisplay-add", {
                                    kind: "addVirtualDisplay",
                                    width: 1920,
                                    height: 1080,
                                    hiDpi: true,
                                  })
                                }
                              >
                                {tailRemoteBusy === "vdisplay-add"
                                  ? gt("Creating…")
                                  : gt("+ HiDPI Virtual Screen")}
                              </Button>
                            )}
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={tailRemoteBusy !== null}
                              onClick={() => void handleTailRemoteAction("stop", { kind: "stop" })}
                            >
                              {tailRemoteBusy === "stop" ? gt("Stopping…") : gt("Stop")}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={tailRemoteBusy !== null}
                              onClick={() =>
                                void handleTailRemoteAction("vdisplay-add", {
                                  kind: "addVirtualDisplay",
                                  width: 1920,
                                  height: 1080,
                                  hiDpi: true,
                                })
                              }
                            >
                              {tailRemoteBusy === "vdisplay-add"
                                ? gt("Creating…")
                                : gt("+ HiDPI Virtual Screen")}
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={tailRemoteBusy !== null}
                              onClick={() =>
                                void handleTailRemoteAction("start", {
                                  kind: "start",
                                  headless: true,
                                })
                              }
                            >
                              <PowerIcon className="size-3" />
                              {tailRemoteBusy === "start" ? gt("Starting…") : gt("Start Host")}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {catalog.tailRemote.peers.length > 0 ? (
                      <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
                        {catalog.tailRemote.peers.map((trPeer) => {
                          const wakeKey = `wake:${trPeer.name}`;
                          return (
                            <div
                              key={trPeer.name}
                              className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2.5 py-1.5"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate font-medium text-foreground text-xs">
                                    {trPeer.name}
                                  </span>
                                  <Badge variant={trPeer.online ? "secondary" : "outline"}>
                                    {trPeer.online
                                      ? trPeer.networkPath
                                        ? `${trPeer.networkPath}${trPeer.latencyMs !== undefined ? ` ${trPeer.latencyMs}ms` : ""}`
                                        : gt("online")
                                      : gt("offline")}
                                  </Badge>
                                </div>
                                {trPeer.os ? (
                                  <div className="text-2xs text-muted-foreground">{trPeer.os}</div>
                                ) : null}
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {trPeer.online && trPeer.url ? (
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    onClick={() =>
                                      window.open(trPeer.url, "_blank", "noopener,noreferrer")
                                    }
                                  >
                                    <ExternalLinkIcon className="size-3" />
                                    <T>Open</T>
                                  </Button>
                                ) : (
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    disabled={tailRemoteBusy !== null}
                                    onClick={() =>
                                      void handleTailRemoteAction(wakeKey, {
                                        kind: "wake",
                                        target: trPeer.macAddress ?? trPeer.name,
                                      })
                                    }
                                  >
                                    {tailRemoteBusy === wakeKey ? gt("Waking…") : gt("Wake")}
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {visibleDisplays.length > 0 &&
                (filterTab === "displays" || filterTab === "running") ? (
                  <div className="space-y-1.5">
                    <div className="font-medium text-muted-foreground text-xs">
                      <T>Screens</T>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {visibleDisplays.map((display) => {
                        const key = `display:${display.displayId}`;
                        return (
                          <div
                            key={display.displayId}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
                              <div className="min-w-0">
                                <div className="truncate font-medium text-foreground text-xs">
                                  {display.name}
                                </div>
                                <div className="text-2xs text-muted-foreground">
                                  {`${display.width}×${display.height}`}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={openingKey !== null}
                                onClick={() =>
                                  void handleLaunchTarget(
                                    key,
                                    {
                                      kind: "display",
                                      displayId: display.displayId,
                                      name: display.name,
                                    },
                                    "panel",
                                  )
                                }
                              >
                                {openingKey === key ? gt("Opening…") : gt("Open")}
                              </Button>
                              {threadRef ? (
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={gt("Open {name} in standalone window", {
                                    name: display.name,
                                  })}
                                  disabled={openingKey !== null}
                                  onClick={() =>
                                    void handleLaunchTarget(
                                      `${key}:win`,
                                      {
                                        kind: "display",
                                        displayId: display.displayId,
                                        name: display.name,
                                      },
                                      "window",
                                    )
                                  }
                                >
                                  <ExternalLinkIcon className="size-3.5" />
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {filterTab !== "displays" ? (
                  <div className="space-y-1.5">
                    <div className="font-medium text-muted-foreground text-xs">
                      {filterTab === "running" ? <T>Running Applications</T> : <T>Applications</T>}
                    </div>
                    {visibleApps.length === 0 ? (
                      <div className="rounded-lg border border-border/60 bg-muted/20 p-4 text-center text-muted-foreground text-xs">
                        {filterTab === "running" ? (
                          <T>
                            No matching running apps. Switch to All Apps to launch any installed
                            application remotely.
                          </T>
                        ) : (
                          <T>No matching applications found.</T>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {visibleApps.map((app) => {
                          const key = `app:${app.appId}`;
                          return (
                            <div
                              key={app.appId}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                {app.iconDataUrl ? (
                                  <img
                                    src={app.iconDataUrl}
                                    alt=""
                                    className="size-6 shrink-0 rounded-md object-contain"
                                  />
                                ) : (
                                  <AppWindowIcon className="size-5 shrink-0 text-muted-foreground" />
                                )}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate font-medium text-foreground text-xs">
                                      {app.name}
                                    </span>
                                    {app.running && app.windowCount > 0 ? (
                                      <Badge variant="secondary">{app.windowCount}</Badge>
                                    ) : null}
                                  </div>
                                  <div className="truncate text-2xs text-muted-foreground">
                                    {app.appId}
                                  </div>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  size="xs"
                                  variant="outline"
                                  disabled={openingKey !== null}
                                  onClick={() =>
                                    void handleLaunchTarget(
                                      key,
                                      {
                                        kind: "app",
                                        appId: app.appId,
                                        appName: app.name,
                                      },
                                      "panel",
                                    )
                                  }
                                >
                                  {openingKey === key
                                    ? gt("Opening…")
                                    : app.running
                                      ? gt("Open")
                                      : gt("Launch")}
                                </Button>
                                {threadRef ? (
                                  <Button
                                    size="icon-xs"
                                    variant="ghost"
                                    aria-label={gt("Open {name} in standalone window", {
                                      name: app.name,
                                    })}
                                    disabled={openingKey !== null}
                                    onClick={() =>
                                      void handleLaunchTarget(
                                        `${key}:win`,
                                        {
                                          kind: "app",
                                          appId: app.appId,
                                          appName: app.name,
                                        },
                                        "window",
                                      )
                                    }
                                  >
                                    <ExternalLinkIcon className="size-3.5" />
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </DialogPanel>

        <DialogFooter>
          {catalog ? (
            <div className="mr-auto flex items-center text-2xs text-muted-foreground">
              <T>
                Target: <Var>{catalog.label}</Var>
              </T>
            </div>
          ) : null}
          <DialogClose render={<Button variant="outline" size="sm" />}>
            <T>Close</T>
          </DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

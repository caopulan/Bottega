import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  RemoteSurfaceAppSummary,
  RemoteSurfacePermissionKind,
  RemoteSurfaceTailRemoteAction,
  RemoteSurfaceTailRemoteStatus,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import { AppWindowIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";

import {
  openRemoteSurfaceLauncher,
  remoteSurfaceEnvironment,
  useRemoteSurfaceState,
} from "../../state/remoteSurfaces";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function RemoteSurfacesSettings(props: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string | null;
  readonly isSearchTarget: boolean;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const search = searchableSetting("remote-surfaces");

  const { state, loaded } = useRemoteSurfaceState(props.environmentId);
  const canConfigure = useAtomValue(
    remoteSurfaceEnvironment.configure.permissionAtom(props.environmentId),
  );
  const configureCmd = useAtomCommand(remoteSurfaceEnvironment.configure);
  const requestPermissionCmd = useAtomCommand(remoteSurfaceEnvironment.requestPermission);
  const catalogCmd = useAtomCommand(remoteSurfaceEnvironment.catalog);
  const tailRemoteCmd = useAtomCommand(remoteSurfaceEnvironment.tailRemote);

  const [requestingPerm, setRequestingPerm] = useState<RemoteSurfacePermissionKind | null>(null);
  const [knownApps, setKnownApps] = useState<ReadonlyArray<RemoteSurfaceAppSummary>>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [tailRemoteStatus, setTailRemoteStatus] = useState<RemoteSurfaceTailRemoteStatus | null>(
    null,
  );
  const [tailRemoteBusy, setTailRemoteBusy] = useState(false);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- loads external TailRemote host status for this environment on mount
  useEffect(() => {
    let cancelled = false;
    void tailRemoteCmd({
      environmentId: props.environmentId,
      input: { action: { kind: "status" } },
    }).then((res) => {
      if (cancelled) return;
      if (res._tag === "Success") {
        setTailRemoteStatus(res.value.status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [props.environmentId, tailRemoteCmd]);

  const handleTailRemoteCommand = async (action: RemoteSurfaceTailRemoteAction) => {
    setTailRemoteBusy(true);
    const res = await tailRemoteCmd({
      environmentId: props.environmentId,
      input: { action },
    });
    setTailRemoteBusy(false);
    if (res._tag === "Success") {
      setTailRemoteStatus(res.value.status);
      if (res.value.message) {
        toastManager.add(
          stackedThreadToast({
            type: "success",
            title: "TailRemote",
            description: res.value.message,
          }),
        );
      }
    } else {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("TailRemote command failed"),
          description: gt("Verify TailRemote is installed and Tailscale is active."),
        }),
      );
    }
  };

  const activeSessionCount = state.sessions.filter((s) => s.status !== "ended").length;

  const updatePolicy = async (patch: Parameters<typeof configureCmd>[0]["input"]) => {
    const res = await configureCmd({
      environmentId: props.environmentId,
      input: patch,
    });
    if (res._tag !== "Success") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not update Remote Apps & Screen settings"),
          description: gt("Verify your session has settings write permission."),
        }),
      );
    }
  };

  const handleLoadAllowlistApps = async () => {
    setLoadingApps(true);
    const res = await catalogCmd({
      environmentId: props.environmentId,
      input: { includeInstalled: true, includeIcons: true },
    });
    setLoadingApps(false);
    if (res._tag === "Success") {
      setKnownApps(res.value.apps);
    }
  };

  const handleToggleAllowedApp = async (appId: string, checked: boolean) => {
    const current = new Set(state.policy.allowedAppIds);
    if (checked) current.add(appId);
    else current.delete(appId);
    await updatePolicy({ allowedAppIds: [...current] });
  };

  const handleRequestPermission = async (permission: RemoteSurfacePermissionKind) => {
    setRequestingPerm(permission);
    await requestPermissionCmd({
      environmentId: props.environmentId,
      input: { permission },
    });
    setRequestingPerm(null);
  };

  return (
    <SettingsSection
      {...(props.isSearchTarget ? { id: search.id } : {})}
      title={
        props.environmentLabel === null
          ? search.title
          : `${search.title} · ${props.environmentLabel}`
      }
      headerAction={
        <div className="flex items-center gap-2">
          {activeSessionCount > 0 && canConfigure ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => void updatePolicy({ stopAllSessions: true })}
            >
              <T>
                Stop All (<Var>{activeSessionCount}</Var>)
              </T>
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              openRemoteSurfaceLauncher({
                environmentId: props.environmentId,
                targetEnvironmentId: props.environmentId,
              })
            }
          >
            <T>Open App or Screen…</T>
          </Button>
        </div>
      }
    >
      <SettingsRow
        title={gt("Allow remote apps & screen")}
        description={gt(
          "Let full-access linked machines and paired clients stream and interact with apps and displays on this machine without extra pairing.",
        )}
        control={
          <Switch
            checked={state.policy.enabled}
            disabled={!canConfigure || !loaded}
            onCheckedChange={(checked) => void updatePolicy({ enabled: Boolean(checked) })}
          />
        }
      />

      {state.hostPlatform === "darwin" ? (
        <SettingsRow
          title={gt("macOS permissions")}
          description={gt(
            "Screen Recording enables live window and screen streaming; Accessibility enables remote mouse and keyboard control.",
          )}
          control={
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={state.permissions.screenRecording === "granted" ? "secondary" : "outline"}
              >
                {state.permissions.screenRecording === "granted"
                  ? gt("Screen Recording: Granted")
                  : gt("Screen Recording: Required")}
              </Badge>
              {state.permissions.screenRecording !== "granted" ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={requestingPerm !== null}
                  onClick={() => void handleRequestPermission("screen-recording")}
                >
                  {requestingPerm === "screen-recording" ? gt("Opening…") : gt("Grant")}
                </Button>
              ) : null}
              <Badge
                variant={state.permissions.accessibility === "granted" ? "secondary" : "outline"}
              >
                {state.permissions.accessibility === "granted"
                  ? gt("Accessibility: Granted")
                  : gt("Accessibility: View-only")}
              </Badge>
              {state.permissions.accessibility !== "granted" ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={requestingPerm !== null}
                  onClick={() => void handleRequestPermission("accessibility")}
                >
                  {requestingPerm === "accessibility" ? gt("Opening…") : gt("Grant")}
                </Button>
              ) : null}
            </div>
          }
        />
      ) : null}

      <SettingsRow
        title={gt("Shared scope")}
        description={
          state.policy.exposureMode === "all"
            ? gt("All desktop applications and displays on this machine are available.")
            : gt("Only selected applications below can be opened remotely (full screen is hidden).")
        }
        control={
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              variant={state.policy.exposureMode === "all" ? "secondary" : "outline"}
              disabled={!canConfigure}
              onClick={() => void updatePolicy({ exposureMode: "all" })}
            >
              <T>All Apps & Screens</T>
            </Button>
            <Button
              size="xs"
              variant={state.policy.exposureMode === "allowlist" ? "secondary" : "outline"}
              disabled={!canConfigure}
              onClick={() => {
                void updatePolicy({ exposureMode: "allowlist" });
                if (knownApps.length === 0) void handleLoadAllowlistApps();
              }}
            >
              <T>Selected Apps</T>
            </Button>
          </div>
        }
      />

      {state.policy.exposureMode === "allowlist" ? (
        <div className="border-t border-border/60 px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-medium text-muted-foreground text-xs">
              <T>Allowed Applications</T>
            </span>
            <Button
              size="xs"
              variant="ghost"
              disabled={loadingApps}
              onClick={() => void handleLoadAllowlistApps()}
            >
              {loadingApps ? gt("Loading…") : gt("Load Installed Apps")}
            </Button>
          </div>
          {knownApps.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              {state.policy.allowedAppIds.length > 0
                ? state.policy.allowedAppIds.join(", ")
                : gt("Click Load Installed Apps to choose which applications are exposed.")}
            </p>
          ) : (
            <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {knownApps.map((app) => {
                const checked = state.policy.allowedAppIds.some(
                  (id) => id.toLowerCase() === app.appId.toLowerCase(),
                );
                return (
                  <label
                    key={app.appId}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-border/50 px-2.5 py-1.5 text-xs"
                  >
                    <Checkbox
                      checked={checked}
                      disabled={!canConfigure}
                      onCheckedChange={(next) =>
                        void handleToggleAllowedApp(app.appId, Boolean(next))
                      }
                    />
                    {app.iconDataUrl ? (
                      <img src={app.iconDataUrl} alt="" className="size-4 shrink-0 rounded-xs" />
                    ) : (
                      <AppWindowIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate text-foreground">{app.name}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      <SettingsRow
        title={gt("Allow AI to inspect open surfaces")}
        description={gt(
          "Permits coding agents in chat to capture screenshots and read accessibility trees of open remote surfaces (password fields are redacted).",
        )}
        control={
          <Switch
            checked={state.policy.allowAgentInspect}
            disabled={!canConfigure || !loaded}
            onCheckedChange={(checked) =>
              void updatePolicy({ allowAgentInspect: Boolean(checked) })
            }
          />
        }
      />

      <SettingsRow
        title={gt("Allow AI to control open surfaces")}
        description={gt(
          "Off by default. When enabled, coding agents can click and type inside open remote surfaces while no human is actively controlling them.",
        )}
        control={
          <Switch
            checked={state.policy.allowAgentAct}
            disabled={!canConfigure || !loaded}
            onCheckedChange={(checked) => void updatePolicy({ allowAgentAct: Boolean(checked) })}
          />
        }
      />

      {tailRemoteStatus?.installed ? (
        <SettingsRow
          title="TailRemote"
          description={
            tailRemoteStatus.running
              ? (tailRemoteStatus.url ??
                tailRemoteStatus.directUrl ??
                gt("TailRemote P2P WebRTC daemon is active on this machine."))
              : gt(
                  "Detected local TailRemote installation. Start it for headless HiDPI virtual displays and Wake-on-LAN across your tailnet.",
                )
          }
          control={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={tailRemoteStatus.running ? "secondary" : "outline"}>
                {tailRemoteStatus.running ? gt("Running") : gt("Stopped")}
              </Badge>
              {tailRemoteStatus.running && (tailRemoteStatus.url ?? tailRemoteStatus.directUrl) ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const targetUrl = tailRemoteStatus.url ?? tailRemoteStatus.directUrl;
                    if (targetUrl) window.open(targetUrl, "_blank", "noopener,noreferrer");
                  }}
                >
                  <ExternalLinkIcon className="size-3" />
                  <T>Open</T>
                </Button>
              ) : null}
              {tailRemoteStatus.displays.some((d) => d.isVirtual) ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={tailRemoteBusy}
                  onClick={() => void handleTailRemoteCommand({ kind: "removeVirtualDisplay" })}
                >
                  <T>Remove Virtual Screen</T>
                </Button>
              ) : (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={tailRemoteBusy}
                  onClick={() =>
                    void handleTailRemoteCommand({
                      kind: "addVirtualDisplay",
                      width: 1920,
                      height: 1080,
                      hiDpi: true,
                    })
                  }
                >
                  <T>+ Virtual Screen</T>
                </Button>
              )}
              <Button
                size="xs"
                variant="outline"
                disabled={tailRemoteBusy}
                onClick={() =>
                  void handleTailRemoteCommand(
                    tailRemoteStatus.running ? { kind: "stop" } : { kind: "start", headless: true },
                  )
                }
              >
                {tailRemoteStatus.running ? gt("Stop") : gt("Start Host")}
              </Button>
            </div>
          }
        />
      ) : null}
    </SettingsSection>
  );
}

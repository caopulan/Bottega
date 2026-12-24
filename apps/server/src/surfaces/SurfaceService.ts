// @effect-diagnostics nodeBuiltinImport:off globalTimers:off -- Session ids, staged file paths, and human-control lease deadlines use Node path/fs/crypto and monotonic timestamps.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS,
  EnvironmentId,
  MAX_REMOTE_SURFACE_FILE_UPLOAD_BYTES,
  MAX_REMOTE_SURFACE_HOPS,
  PEER_LINK_SURFACE_FILES_ROUTE,
  PEER_LINK_SURFACE_PEERS_ROUTE,
  PEER_LINK_SURFACE_RPC_ROUTE,
  type RemoteSurfaceActInput,
  type RemoteSurfaceActResult,
  type RemoteSurfaceCatalog,
  type RemoteSurfaceCatalogInput,
  type RemoteSurfaceCloseInput,
  type RemoteSurfaceConfigureInput,
  RemoteSurfaceControlConflictError,
  type RemoteSurfaceError,
  RemoteSurfaceNotFoundError,
  type RemoteSurfaceOpenInput,
  type RemoteSurfacePeerNode,
  type RemoteSurfacePeersResult,
  RemoteSurfacePermissionDeniedError,
  type RemoteSurfacePermissionState,
  type RemoteSurfacePolicySettings,
  type RemoteSurfaceRequestPermissionInput,
  type RemoteSurfaceSelectWindowInput,
  type RemoteSurfaceServiceState,
  type RemoteSurfaceSession,
  RemoteSurfaceSessionId,
  type RemoteSurfaceSetInputModeInput,
  type RemoteSurfaceSnapshotInput,
  type RemoteSurfaceSnapshotResult,
  type RemoteSurfaceTailRemoteAction,
  type RemoteSurfaceTailRemoteCommandInput,
  type RemoteSurfaceTailRemoteCommandResult,
  type RemoteSurfaceTarget,
  RemoteSurfaceUnavailableError,
  type RemoteSurfaceWebRtcAnswerResult,
  type RemoteSurfaceWebRtcOfferInput,
  type RemoteSurfaceWindowSummary,
  type ThreadId,
} from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import { HttpBody, HttpClient, HttpClientRequest } from "effect/http";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as MacSurfaceHost from "./MacSurfaceHost.ts";
import * as TailRemoteCli from "./TailRemoteCli.ts";

const HUMAN_LEASE_TTL_MS = 6_000;

export interface PeerSurfaceRpcEnvelope {
  readonly method:
    | "catalog"
    | "open"
    | "selectWindow"
    | "setInputMode"
    | "close"
    | "requestPermission"
    | "snapshot"
    | "act"
    | "negotiateWebRtc"
    | "tailRemote"
    | "getSession";
  readonly remainingHops: ReadonlyArray<EnvironmentId>;
  readonly payload: unknown;
}

export interface StagedSurfaceFileResult {
  readonly fileName: string;
  readonly stagedPath: string;
  readonly sizeBytes: number;
  readonly pasted: boolean;
}

export interface ResolvedStreamUpstream {
  readonly session: RemoteSurfaceSession;
  readonly kind: "local" | "peer";
  readonly wsUrl: string;
  readonly headers: Readonly<Record<string, string>>;
}

export class SurfaceService extends Context.Service<
  SurfaceService,
  {
    readonly state: Effect.Effect<RemoteSurfaceServiceState>;
    readonly subscribe: Stream.Stream<RemoteSurfaceServiceState>;
    readonly peers: (options?: {
      readonly visited?: ReadonlyArray<EnvironmentId>;
      readonly hopsRemaining?: number;
    }) => Effect.Effect<RemoteSurfacePeersResult, RemoteSurfaceError>;
    readonly catalog: (
      input: RemoteSurfaceCatalogInput,
      hopOverride?: ReadonlyArray<EnvironmentId>,
    ) => Effect.Effect<RemoteSurfaceCatalog, RemoteSurfaceError>;
    readonly open: (
      input: RemoteSurfaceOpenInput,
      hopOverride?: ReadonlyArray<EnvironmentId>,
    ) => Effect.Effect<RemoteSurfaceSession, RemoteSurfaceError>;
    readonly selectWindow: (
      input: RemoteSurfaceSelectWindowInput,
    ) => Effect.Effect<RemoteSurfaceSession, RemoteSurfaceError>;
    readonly setInputMode: (
      input: RemoteSurfaceSetInputModeInput,
    ) => Effect.Effect<RemoteSurfaceSession, RemoteSurfaceError>;
    readonly close: (input: RemoteSurfaceCloseInput) => Effect.Effect<void, RemoteSurfaceError>;
    readonly requestPermission: (
      input: RemoteSurfaceRequestPermissionInput,
      hopOverride?: ReadonlyArray<EnvironmentId>,
    ) => Effect.Effect<void, RemoteSurfaceError>;
    readonly configure: (
      input: RemoteSurfaceConfigureInput,
    ) => Effect.Effect<RemoteSurfaceServiceState, RemoteSurfaceError>;
    readonly snapshot: (
      input: RemoteSurfaceSnapshotInput,
      options?: { readonly forAgent?: boolean },
    ) => Effect.Effect<RemoteSurfaceSnapshotResult, RemoteSurfaceError>;
    readonly act: (
      input: RemoteSurfaceActInput,
      options?: { readonly agentThreadId?: ThreadId },
    ) => Effect.Effect<RemoteSurfaceActResult, RemoteSurfaceError>;
    readonly negotiateWebRtc: (
      input: RemoteSurfaceWebRtcOfferInput,
    ) => Effect.Effect<RemoteSurfaceWebRtcAnswerResult, RemoteSurfaceError>;
    readonly tailRemote: (
      input: RemoteSurfaceTailRemoteCommandInput,
      hopOverride?: ReadonlyArray<EnvironmentId>,
    ) => Effect.Effect<RemoteSurfaceTailRemoteCommandResult, RemoteSurfaceError>;
    readonly handlePeerRpc: (
      envelope: PeerSurfaceRpcEnvelope,
    ) => Effect.Effect<unknown, RemoteSurfaceError>;
    readonly resolveStreamUpstream: (input: {
      readonly sessionId: string;
      readonly codec: "avc" | "jpeg";
    }) => Effect.Effect<ResolvedStreamUpstream, RemoteSurfaceError>;
    readonly resolvePeerStreamUpstream: (input: {
      readonly remainingHops: ReadonlyArray<EnvironmentId>;
      readonly upstreamSessionId: string;
      readonly codec: "avc" | "jpeg";
    }) => Effect.Effect<
      { readonly wsUrl: string; readonly headers: Readonly<Record<string, string>> },
      RemoteSurfaceError
    >;
    readonly noteHumanInput: (sessionId: string, viewerId: string) => Effect.Effect<void>;
    readonly releaseHumanViewer: (sessionId: string, viewerId: string) => Effect.Effect<void>;
    readonly stageFile: (input: {
      readonly sessionId: string;
      readonly fileName: string;
      readonly bytes: Uint8Array;
      readonly triggerPaste: boolean;
    }) => Effect.Effect<StagedSurfaceFileResult, RemoteSurfaceError>;
    readonly stagePeerFile: (input: {
      readonly remainingHops: ReadonlyArray<EnvironmentId>;
      readonly upstreamSessionId: string;
      readonly fileName: string;
      readonly bytes: Uint8Array;
      readonly triggerPaste: boolean;
    }) => Effect.Effect<StagedSurfaceFileResult, RemoteSurfaceError>;
  }
>()("bottega/surfaces/SurfaceService") {}

interface MutableSessionRecord {
  session: RemoteSurfaceSession;
  humanLeaseViewerId: string | null;
  humanLeaseExpiresAt: number;
  rtcSessionIds: Set<string>;
}

function computeAppWindowsGeometry(
  windows: ReadonlyArray<RemoteSurfaceWindowSummary>,
): { readonly width: number; readonly height: number; readonly scaleFactor: number } | null {
  const onScreen = windows.filter((w) => w.onScreen);
  const pool = onScreen.length > 0 ? onScreen : windows;
  if (pool.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxScale = 1;
  for (const w of pool) {
    minX = Math.min(minX, w.bounds.x);
    minY = Math.min(minY, w.bounds.y);
    maxX = Math.max(maxX, w.bounds.x + w.bounds.width);
    maxY = Math.max(maxY, w.bounds.y + w.bounds.height);
    maxScale = Math.max(maxScale, w.scaleFactor);
  }
  return {
    width: Math.max(64, Math.round(maxX - minX)),
    height: Math.max(64, Math.round(maxY - minY)),
    scaleFactor: maxScale,
  };
}

function sanitizeFileName(raw: string): string {
  const base = NodePath.basename(raw.trim() || "transfer.bin").replace(
    /[^\w.\-()+\u4e00-\u9fa5 ]+/g,
    "_",
  );
  return base.length > 0 ? base.slice(0, 180) : "transfer.bin";
}

function policyFromSettings(settings: {
  readonly remoteSurfacesEnabled?: boolean;
  readonly remoteSurfacesExposureMode?: "all" | "allowlist";
  readonly remoteSurfacesAllowedAppIds?: ReadonlyArray<string>;
  readonly remoteSurfacesAllowAgentInspect?: boolean;
  readonly remoteSurfacesAllowAgentAct?: boolean;
}): RemoteSurfacePolicySettings {
  return {
    enabled: settings.remoteSurfacesEnabled ?? DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS.enabled,
    exposureMode:
      settings.remoteSurfacesExposureMode ?? DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS.exposureMode,
    allowedAppIds:
      settings.remoteSurfacesAllowedAppIds ?? DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS.allowedAppIds,
    allowAgentInspect:
      settings.remoteSurfacesAllowAgentInspect ??
      DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS.allowAgentInspect,
    allowAgentAct:
      settings.remoteSurfacesAllowAgentAct ?? DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS.allowAgentAct,
  };
}

function isAppAllowed(policy: RemoteSurfacePolicySettings, appId: string): boolean {
  if (policy.exposureMode !== "allowlist") return true;
  const lower = appId.toLowerCase();
  return policy.allowedAppIds.some((allowed) => allowed.toLowerCase() === lower);
}

function httpToWsOrigin(httpOrigin: string): string {
  if (httpOrigin.startsWith("https://")) return `wss://${httpOrigin.slice("https://".length)}`;
  if (httpOrigin.startsWith("http://")) return `ws://${httpOrigin.slice("http://".length)}`;
  return httpOrigin;
}

function sameTarget(a: RemoteSurfaceTarget, b: RemoteSurfaceTarget): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "app":
      return b.kind === "app" && a.appId.toLowerCase() === b.appId.toLowerCase();
    case "window":
      return b.kind === "window" && a.windowId === b.windowId;
    case "display":
      return b.kind === "display" && a.displayId === b.displayId;
  }
}

function parseRemoteError(payload: unknown, fallbackLabel: string): RemoteSurfaceError {
  if (payload && typeof payload === "object" && "_tag" in payload && "reason" in payload) {
    const tag = String((payload as { _tag: unknown })._tag);
    const reason = String((payload as { reason: unknown }).reason);
    if (tag === "RemoteSurfacePermissionDeniedError") {
      const perm = (payload as { permission?: unknown }).permission;
      return new RemoteSurfacePermissionDeniedError({
        permission:
          perm === "disabled" ||
          perm === "allowlist" ||
          perm === "screen-recording" ||
          perm === "accessibility" ||
          perm === "agent-inspect" ||
          perm === "agent-act" ||
          perm === "link-access"
            ? perm
            : "disabled",
        reason,
      });
    }
    if (tag === "RemoteSurfaceNotFoundError") {
      return new RemoteSurfaceNotFoundError({
        target: String((payload as { target?: unknown }).target ?? fallbackLabel),
        reason,
      });
    }
    if (tag === "RemoteSurfaceControlConflictError") {
      return new RemoteSurfaceControlConflictError({ reason });
    }
    return new RemoteSurfaceUnavailableError({ reason });
  }
  const msg =
    payload && typeof payload === "object" && "error" in payload
      ? String((payload as { error: unknown }).error)
      : `Remote machine ${fallbackLabel} could not complete the surface request.`;
  return new RemoteSurfaceUnavailableError({ reason: msg });
}

export const layer = Layer.effect(
  SurfaceService,
  Effect.gen(function* () {
    const serverConfig = yield* ServerConfig.ServerConfig;
    const serverEnv = yield* ServerEnvironment.ServerEnvironment;
    const settingsService = yield* ServerSettings.ServerSettingsService;
    const peerLinks = yield* PeerLinks.PeerLinks;
    const host = yield* MacSurfaceHost.SurfaceHost;
    const http = yield* HttpClient.HttpClient;

    const selfId = yield* serverEnv.getEnvironmentId;
    const updates = yield* PubSub.unbounded<RemoteSurfaceServiceState>();
    const sessions = new Map<string, MutableSessionRecord>();
    let revision = 1;
    let cachedPermissions: RemoteSurfacePermissionState = {
      screenRecording: "unknown",
      accessibility: "unknown",
      guiSessionAvailable: host.supported,
    };

    const readSelfLabel = settingsService.getSettings.pipe(
      Effect.map((s) => s.environmentName?.trim() || "This machine"),
      Effect.orElseSucceed(() => "This machine"),
    );

    const readPolicy = settingsService.getSettings.pipe(
      Effect.map(policyFromSettings),
      Effect.orElseSucceed(() => DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS),
    );

    const snapshotState = Effect.gen(function* () {
      const policy = yield* readPolicy;
      if (host.supported) {
        const latestPerms = yield* host.permissions.pipe(Effect.option);
        if (latestPerms._tag === "Some") {
          cachedPermissions = latestPerms.value;
        }
      }
      const now = yield* Clock.currentTimeMillis;
      const activeSessions: RemoteSurfaceSession[] = [];
      for (const record of sessions.values()) {
        if (record.session.controller.kind === "human" && record.humanLeaseExpiresAt <= now) {
          record.humanLeaseViewerId = null;
          record.session = {
            ...record.session,
            controller: { kind: "none" },
          };
        }
        activeSessions.push(record.session);
      }
      return {
        environmentId: selfId,
        supported: host.supported,
        hostPlatform: host.hostPlatform,
        permissions: cachedPermissions,
        policy,
        sessions: activeSessions,
        revision,
      } satisfies RemoteSurfaceServiceState;
    });

    const publishState = Effect.gen(function* () {
      revision += 1;
      const next = yield* snapshotState;
      yield* PubSub.publish(updates, next);
      return next;
    });

    const cleanupSessionStaging = (sessionId: string) => {
      const dir = NodePath.join(serverConfig.stateDir, "surfaces", "transfers", sessionId);
      void NodeFS.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const id of sessions.keys()) cleanupSessionStaging(id);
        sessions.clear();
      }),
    );

    const resolveNextPeer = Effect.fn("SurfaceService.resolveNextPeer")(function* (
      nextHopId: EnvironmentId,
    ) {
      if (!(yield* peerLinks.enabled)) {
        return yield* new RemoteSurfacePermissionDeniedError({
          permission: "link-access",
          reason: PeerLinks.LINKED_ENVIRONMENTS_OFF,
        });
      }
      const resolved = yield* peerLinks.resolve(nextHopId).pipe(
        Effect.mapError(
          (err) =>
            new RemoteSurfaceUnavailableError({
              reason: err.message,
              cause: err,
            }),
        ),
      );
      if (resolved.link.access !== "full-access") {
        return yield* new RemoteSurfacePermissionDeniedError({
          permission: "link-access",
          reason: `Linked environment "${resolved.link.label}" is linked with ${resolved.link.access} access. Remote apps and screen control require a full-access link.`,
        });
      }
      return resolved;
    });

    const callPeerRpc = Effect.fn("SurfaceService.callPeerRpc")(function* <T>(
      hopPath: ReadonlyArray<EnvironmentId>,
      method: PeerSurfaceRpcEnvelope["method"],
      payload: unknown,
    ): Effect.fn.Return<T, RemoteSurfaceError> {
      const [nextHop, ...remainingHops] = hopPath;
      if (!nextHop) {
        return yield* new RemoteSurfaceUnavailableError({ reason: "Empty peer hop path." });
      }
      const peer = yield* resolveNextPeer(nextHop);
      const envelope: PeerSurfaceRpcEnvelope = {
        method,
        remainingHops,
        payload,
      };
      const req = yield* HttpClientRequest.post(`${peer.url}${PEER_LINK_SURFACE_RPC_ROUTE}`).pipe(
        HttpClientRequest.bearerToken(peer.token),
        HttpClientRequest.bodyJson(envelope),
        Effect.mapError(
          (cause) =>
            new RemoteSurfaceUnavailableError({
              reason: `Could not serialize surface request for ${peer.link.label}.`,
              cause,
            }),
        ),
      );
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const response = yield* http.execute(req).pipe(
            Effect.mapError(
              (cause) =>
                new RemoteSurfaceUnavailableError({
                  reason: `Could not reach ${peer.link.label}: ${cause.message}`,
                  cause,
                }),
            ),
          );
          const data = yield* response.json.pipe(Effect.orElseSucceed(() => null));
          if (response.status < 200 || response.status >= 300) {
            return yield* parseRemoteError(data, peer.link.label);
          }
          return data as T;
        }),
      );
    });

    const applyUpdatedPermissionsToTargetSessions = (
      targetEnvId: EnvironmentId,
      nextPermissions: RemoteSurfacePermissionState,
    ): boolean => {
      let changed = false;
      const nextViewOnly = nextPermissions.accessibility !== "granted";
      const nextStatus =
        nextPermissions.screenRecording !== "granted"
          ? ("needs_permission" as const)
          : ("streaming" as const);
      for (const rec of sessions.values()) {
        if (rec.session.status === "ended") continue;
        if (rec.session.targetEnvironmentId !== targetEnvId) continue;
        if (
          rec.session.status !== nextStatus ||
          rec.session.viewOnly !== nextViewOnly ||
          rec.session.permissions.screenRecording !== nextPermissions.screenRecording ||
          rec.session.permissions.accessibility !== nextPermissions.accessibility ||
          Boolean(rec.session.permissions.screenLocked) !== Boolean(nextPermissions.screenLocked)
        ) {
          rec.session = {
            ...rec.session,
            permissions: nextPermissions,
            viewOnly: nextViewOnly,
            status: nextStatus,
          };
          changed = true;
        }
      }
      return changed;
    };

    const refreshSessionsOnce = Effect.gen(function* () {
      const activeRecords = [...sessions.values()].filter((rec) => rec.session.status !== "ended");
      if (activeRecords.length === 0) return;

      let changed = false;
      const localRecords = activeRecords.filter((rec) => rec.session.hopPath.length === 0);
      if (localRecords.length > 0 && host.supported) {
        const cat = yield* host
          .catalog({ includeInstalled: false, includeIcons: false })
          .pipe(Effect.option);
        if (cat._tag === "Some") {
          cachedPermissions = cat.value.permissions;
          const viewOnly = cat.value.permissions.accessibility !== "granted";
          const nextStatus =
            cat.value.permissions.screenRecording !== "granted"
              ? ("needs_permission" as const)
              : ("streaming" as const);

          for (const rec of localRecords) {
            if (rec.session.target.kind === "app") {
              const appId = rec.session.target.appId.toLowerCase();
              const matchingWindows = cat.value.windows.filter(
                (w) => w.appId.toLowerCase() === appId,
              );
              const prevIds = rec.session.windows.map((w) => `${w.windowId}:${w.title}`).join("|");
              const nextIds = matchingWindows.map((w) => `${w.windowId}:${w.title}`).join("|");
              const nextActive =
                rec.session.activeWindowId !== null &&
                matchingWindows.some((w) => w.windowId === rec.session.activeWindowId)
                  ? rec.session.activeWindowId
                  : null;

              if (
                prevIds !== nextIds ||
                nextActive !== rec.session.activeWindowId ||
                viewOnly !== rec.session.viewOnly ||
                nextStatus !== rec.session.status ||
                Boolean(rec.session.permissions.screenLocked) !==
                  Boolean(cat.value.permissions.screenLocked)
              ) {
                const pinnedWin =
                  nextActive !== null
                    ? matchingWindows.find((w) => w.windowId === nextActive)
                    : undefined;
                const appGeo = pinnedWin
                  ? {
                      width: Math.max(1, Math.round(pinnedWin.bounds.width)),
                      height: Math.max(1, Math.round(pinnedWin.bounds.height)),
                      scaleFactor: pinnedWin.scaleFactor,
                    }
                  : computeAppWindowsGeometry(matchingWindows);
                rec.session = {
                  ...rec.session,
                  permissions: cat.value.permissions,
                  windows: matchingWindows,
                  activeWindowId: nextActive,
                  viewOnly,
                  status: nextStatus,
                  ...(appGeo
                    ? {
                        geometry: {
                          width: appGeo.width,
                          height: appGeo.height,
                          scaleFactor: appGeo.scaleFactor,
                          revision: rec.session.geometry.revision + 1,
                        },
                      }
                    : {}),
                };
                changed = true;
              }
            } else if (
              viewOnly !== rec.session.viewOnly ||
              nextStatus !== rec.session.status ||
              Boolean(rec.session.permissions.screenLocked) !==
                Boolean(cat.value.permissions.screenLocked)
            ) {
              rec.session = {
                ...rec.session,
                permissions: cat.value.permissions,
                viewOnly,
                status: nextStatus,
              };
              changed = true;
            }
          }
        }
      }

      const relayedRecords = activeRecords.filter(
        (rec) => rec.session.hopPath.length > 0 && Boolean(rec.session.upstreamSessionId),
      );
      for (const rec of relayedRecords) {
        const upstreamOpt = yield* callPeerRpc<RemoteSurfaceSession>(
          rec.session.hopPath,
          "getSession",
          { sessionId: rec.session.upstreamSessionId },
        ).pipe(Effect.option);
        if (upstreamOpt._tag === "None") continue;
        const up = upstreamOpt.value;
        const prevWinKey = rec.session.windows.map((w) => `${w.windowId}:${w.title}`).join("|");
        const nextWinKey = up.windows.map((w) => `${w.windowId}:${w.title}`).join("|");
        if (
          up.status !== rec.session.status ||
          up.viewOnly !== rec.session.viewOnly ||
          up.activeWindowId !== rec.session.activeWindowId ||
          prevWinKey !== nextWinKey ||
          up.geometry.width !== rec.session.geometry.width ||
          up.geometry.height !== rec.session.geometry.height ||
          Boolean(up.permissions.screenLocked) !== Boolean(rec.session.permissions.screenLocked)
        ) {
          rec.session = {
            ...rec.session,
            status: up.status,
            permissions: up.permissions,
            viewOnly: up.viewOnly,
            windows: up.windows,
            activeWindowId: up.activeWindowId,
            geometry: up.geometry,
          };
          changed = true;
        }
      }

      if (changed) {
        yield* publishState;
      }
    });

    yield* refreshSessionsOnce.pipe(
      Effect.ignoreCause,
      Effect.repeat(Schedule.spaced(Duration.millis(2_500))),
      Effect.forkScoped,
    );

    const peers: SurfaceService["Service"]["peers"] = Effect.fn("SurfaceService.peers")(
      function* (options) {
        const selfLabel = yield* readSelfLabel;
        const policy = yield* readPolicy;
        const hopsRemaining = Math.min(
          MAX_REMOTE_SURFACE_HOPS,
          Math.max(0, options?.hopsRemaining ?? MAX_REMOTE_SURFACE_HOPS),
        );
        const visited = new Set<EnvironmentId>([selfId, ...(options?.visited ?? [])]);

        const discovered = new Map<EnvironmentId, RemoteSurfacePeerNode>();
        discovered.set(selfId, {
          environmentId: selfId,
          label: selfLabel,
          hopPath: [],
          hostPlatform: host.hostPlatform,
          reachable: true,
          supported: host.supported,
          enabled: policy.enabled,
          ...(host.unavailableReason ? { reason: host.unavailableReason } : {}),
        });

        if (hopsRemaining > 0 && (yield* peerLinks.enabled)) {
          const directLinks = yield* peerLinks.list.pipe(Effect.orElseSucceed(() => []));
          const candidateLinks = directLinks.filter((link) => !visited.has(link.environmentId));

          for (const link of candidateLinks) {
            if (link.access !== "full-access") {
              discovered.set(link.environmentId, {
                environmentId: link.environmentId,
                label: link.label,
                hopPath: [link.environmentId],
                hostPlatform: "unknown",
                reachable: link.status === "reachable",
                supported: false,
                enabled: false,
                reason: `Linked with ${link.access} access (requires full-access).`,
              });
              continue;
            }
            if (link.status !== "reachable") {
              discovered.set(link.environmentId, {
                environmentId: link.environmentId,
                label: link.label,
                hopPath: [link.environmentId],
                hostPlatform: "unknown",
                reachable: false,
                supported: false,
                enabled: false,
                reason: link.status === "expired" ? "Link expired." : "Machine unreachable.",
              });
              continue;
            }

            const resolvedOpt = yield* peerLinks.resolve(link.environmentId).pipe(Effect.option);
            if (resolvedOpt._tag === "None") {
              discovered.set(link.environmentId, {
                environmentId: link.environmentId,
                label: link.label,
                hopPath: [link.environmentId],
                hostPlatform: "unknown",
                reachable: false,
                supported: false,
                enabled: false,
                reason: "Machine did not answer.",
              });
              continue;
            }
            const resolved = resolvedOpt.value;
            if (resolved.capabilities.remoteSurfaces !== true) {
              discovered.set(link.environmentId, {
                environmentId: link.environmentId,
                label: link.label,
                hopPath: [link.environmentId],
                hostPlatform: "unknown",
                reachable: true,
                supported: false,
                enabled: false,
                reason: "Update Bottega on that machine to use Remote Apps & Screen.",
              });
              continue;
            }

            const nextVisited = [...visited, link.environmentId].join(",");
            const peersUrl = `${resolved.url}${PEER_LINK_SURFACE_PEERS_ROUTE}?visited=${encodeURIComponent(nextVisited)}&hopsRemaining=${hopsRemaining - 1}`;
            const subResult = yield* Effect.scoped(
              http
                .execute(
                  HttpClientRequest.get(peersUrl).pipe(
                    HttpClientRequest.bearerToken(resolved.token),
                  ),
                )
                .pipe(
                  Effect.flatMap((res) =>
                    res.status >= 200 && res.status < 300
                      ? res.json.pipe(Effect.map((json) => json as RemoteSurfacePeersResult))
                      : Effect.succeed(null),
                  ),
                ),
            ).pipe(Effect.orElseSucceed(() => null));

            if (!subResult) {
              discovered.set(link.environmentId, {
                environmentId: link.environmentId,
                label: link.label,
                hopPath: [link.environmentId],
                hostPlatform: "unknown",
                reachable: false,
                supported: false,
                enabled: false,
                reason: "Could not read remote surface capabilities.",
              });
              continue;
            }

            for (const remoteNode of subResult.peers) {
              if (remoteNode.environmentId === selfId) continue;
              const candidateHopPath = [link.environmentId, ...remoteNode.hopPath];
              if (candidateHopPath.length > MAX_REMOTE_SURFACE_HOPS) continue;
              const existing = discovered.get(remoteNode.environmentId);
              if (!existing || candidateHopPath.length < existing.hopPath.length) {
                discovered.set(remoteNode.environmentId, {
                  ...remoteNode,
                  label:
                    remoteNode.environmentId === link.environmentId ? link.label : remoteNode.label,
                  hopPath: candidateHopPath,
                });
              }
            }
          }
        }

        return {
          localEnvironmentId: selfId,
          peers: [...discovered.values()],
        };
      },
    );

    const resolveHopPathTo = Effect.fn("SurfaceService.resolveHopPathTo")(function* (
      targetEnvironmentId: EnvironmentId | undefined,
      hopOverride?: ReadonlyArray<EnvironmentId>,
      options?: { readonly allowUnsupportedHost?: boolean },
    ): Effect.fn.Return<
      { readonly hopPath: ReadonlyArray<EnvironmentId>; readonly label: string },
      RemoteSurfaceError
    > {
      if (!targetEnvironmentId || targetEnvironmentId === selfId) {
        return { hopPath: [], label: yield* readSelfLabel };
      }
      if (hopOverride && hopOverride.length > 0) {
        return { hopPath: hopOverride, label: targetEnvironmentId };
      }
      const mesh = yield* peers();
      const match =
        mesh.peers.find((p) => p.environmentId === targetEnvironmentId) ??
        mesh.peers.find((p) => p.label.toLowerCase() === String(targetEnvironmentId).toLowerCase());
      if (!match) {
        return yield* new RemoteSurfaceNotFoundError({
          target: targetEnvironmentId,
          reason: `Machine "${targetEnvironmentId}" is not linked here. Link it in Settings → Linked environments first.`,
        });
      }
      if (!match.reachable) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: match.reason ?? `Machine "${match.label}" is currently unreachable.`,
        });
      }
      if (!options?.allowUnsupportedHost && !match.supported) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: match.reason ?? `Machine "${match.label}" does not support Remote Apps & Screen.`,
        });
      }
      if (!options?.allowUnsupportedHost && !match.enabled) {
        return yield* new RemoteSurfacePermissionDeniedError({
          permission: "disabled",
          reason: `Remote Apps & Screen is turned off on "${match.label}".`,
        });
      }
      return { hopPath: match.hopPath, label: match.label };
    });

    const catalog: SurfaceService["Service"]["catalog"] = Effect.fn("SurfaceService.catalog")(
      function* (input, hopOverride) {
        const route = yield* resolveHopPathTo(input.targetEnvironmentId, hopOverride, {
          allowUnsupportedHost: true,
        });
        if (route.hopPath.length > 0) {
          const remote = yield* callPeerRpc<RemoteSurfaceCatalog>(route.hopPath, "catalog", {
            ...input,
            targetEnvironmentId: undefined,
          });
          if (applyUpdatedPermissionsToTargetSessions(remote.environmentId, remote.permissions)) {
            yield* publishState;
          }
          return {
            ...remote,
            label: route.label,
            hopPath: [...route.hopPath],
          };
        }

        const selfLabel = yield* readSelfLabel;
        const policy = yield* readPolicy;
        const tailRemote = yield* TailRemoteCli.readTailRemoteStatus(http, host.hostPlatform);
        if (!host.supported) {
          return {
            environmentId: selfId,
            label: selfLabel,
            hopPath: [],
            hostPlatform: host.hostPlatform,
            supported: false,
            ...(host.unavailableReason ? { unavailableReason: host.unavailableReason } : {}),
            policy,
            permissions: cachedPermissions,
            apps: [],
            windows: [],
            displays: [],
            tailRemote,
          };
        }

        const data = yield* host.catalog({
          query: input.query,
          includeInstalled: input.includeInstalled,
          includeIcons: input.includeIcons,
        });
        cachedPermissions = data.permissions;
        if (applyUpdatedPermissionsToTargetSessions(selfId, data.permissions)) {
          yield* publishState;
        }

        const apps =
          policy.exposureMode === "allowlist"
            ? data.apps.filter((app) => isAppAllowed(policy, app.appId))
            : data.apps;
        const windows =
          policy.exposureMode === "allowlist"
            ? data.windows.filter((win) => isAppAllowed(policy, win.appId))
            : data.windows;
        const displays = policy.exposureMode === "allowlist" ? [] : data.displays;

        return {
          environmentId: selfId,
          label: selfLabel,
          hopPath: [],
          hostPlatform: host.hostPlatform,
          supported: true,
          policy,
          permissions: data.permissions,
          apps,
          windows,
          displays,
          tailRemote,
        };
      },
    );

    const open: SurfaceService["Service"]["open"] = Effect.fn("SurfaceService.open")(
      function* (input, hopOverride) {
        const route = yield* resolveHopPathTo(input.targetEnvironmentId, hopOverride);

        if (route.hopPath.length > 0) {
          const targetEnvId = route.hopPath[route.hopPath.length - 1]!;
          for (const existing of sessions.values()) {
            if (
              existing.session.targetEnvironmentId === targetEnvId &&
              existing.session.threadId === input.threadId &&
              sameTarget(existing.session.target, input.target) &&
              existing.session.status !== "ended"
            ) {
              existing.session = {
                ...existing.session,
                revealRevision: existing.session.revealRevision + 1,
                ...(input.presentation ? { presentationHint: input.presentation } : {}),
              };
              yield* publishState;
              return existing.session;
            }
          }

          const upstream = yield* callPeerRpc<RemoteSurfaceSession>(route.hopPath, "open", {
            target: input.target,
            launchIfNeeded: input.launchIfNeeded,
            inputMode: input.inputMode,
            presentation: input.presentation,
          });

          const localSessionId = RemoteSurfaceSessionId.make(
            `surf-${NodeCrypto.randomUUID().slice(0, 12)}`,
          );
          const localMirror: RemoteSurfaceSession = {
            ...upstream,
            sessionId: localSessionId,
            upstreamSessionId: upstream.sessionId,
            targetEnvironmentId: upstream.targetEnvironmentId,
            targetEnvironmentLabel: route.label,
            hopPath: [...route.hopPath],
            ...(input.threadId ? { threadId: input.threadId } : {}),
            revealRevision: 1,
            ...(input.presentation ? { presentationHint: input.presentation } : {}),
          };
          sessions.set(localSessionId, {
            session: localMirror,
            humanLeaseViewerId: null,
            humanLeaseExpiresAt: 0,
            rtcSessionIds: new Set(),
          });
          yield* publishState;
          return localMirror;
        }

        const policy = yield* readPolicy;
        if (!policy.enabled) {
          return yield* new RemoteSurfacePermissionDeniedError({
            permission: "disabled",
            reason: "Remote Apps & Screen is turned off on this machine.",
          });
        }
        if (!host.supported) {
          return yield* new RemoteSurfaceUnavailableError({
            reason: host.unavailableReason ?? "Remote surfaces are not supported on this machine.",
          });
        }

        let resolvedTarget = input.target;
        let title = "";
        let iconDataUrl: string | undefined;
        let reusableCatalog: Awaited<ReturnType<typeof host.catalog>> extends never
          ? never
          : Effect.Success<ReturnType<typeof host.catalog>> | null = null;

        if (resolvedTarget.kind === "app") {
          let appId = resolvedTarget.appId;
          let appName = resolvedTarget.appName ?? appId;

          const findMatchingApp = (apps: Effect.Success<ReturnType<typeof host.catalog>>["apps"]) =>
            apps.find(
              (a) =>
                a.appId.toLowerCase() === appId.toLowerCase() ||
                a.name.toLowerCase() === appId.toLowerCase(),
            ) ??
            apps.find(
              (a) =>
                a.name.toLowerCase().includes(appId.toLowerCase()) ||
                a.appId.toLowerCase().includes(appId.toLowerCase()),
            );

          const runningCatalog = yield* host.catalog({
            query: appId,
            includeInstalled: false,
            includeIcons: true,
          });
          reusableCatalog = runningCatalog;
          let matchedApp = findMatchingApp(runningCatalog.apps);

          if (!matchedApp) {
            const installedCatalog = yield* host.catalog({
              query: appId,
              includeInstalled: true,
              includeIcons: true,
            });
            matchedApp = findMatchingApp(installedCatalog.apps);
          }

          if (matchedApp) {
            appId = matchedApp.appId;
            appName = matchedApp.name;
            iconDataUrl = matchedApp.iconDataUrl;
          }

          if (!isAppAllowed(policy, appId)) {
            return yield* new RemoteSurfacePermissionDeniedError({
              permission: "allowlist",
              reason: `Application "${appName}" is not in this machine's Allowed Apps list.`,
            });
          }

          if (
            input.launchIfNeeded !== false &&
            (!matchedApp?.running || matchedApp.windowCount === 0)
          ) {
            const launched = yield* host.launchApp(appId).pipe(Effect.option);
            if (launched._tag === "Some") {
              appId = launched.value.appId;
              appName = launched.value.name;
              reusableCatalog = null;
            }
          }
          resolvedTarget = { kind: "app", appId, appName };
          title = appName;
        } else if (resolvedTarget.kind === "display") {
          if (policy.exposureMode === "allowlist") {
            return yield* new RemoteSurfacePermissionDeniedError({
              permission: "allowlist",
              reason:
                "Full screen control is disabled while this machine restricts access to selected apps.",
            });
          }
        }

        for (const existing of sessions.values()) {
          if (
            existing.session.hopPath.length === 0 &&
            existing.session.threadId === input.threadId &&
            sameTarget(existing.session.target, resolvedTarget) &&
            existing.session.status !== "ended"
          ) {
            existing.session = {
              ...existing.session,
              revealRevision: existing.session.revealRevision + 1,
              ...(input.presentation ? { presentationHint: input.presentation } : {}),
            };
            yield* publishState;
            return existing.session;
          }
        }

        const latestCatalog =
          reusableCatalog ??
          (yield* host.catalog({
            ...(resolvedTarget.kind === "app" ? { query: resolvedTarget.appId } : {}),
            includeInstalled: false,
            includeIcons: iconDataUrl === undefined,
          }));
        cachedPermissions = latestCatalog.permissions;

        let windows: RemoteSurfaceWindowSummary[] = [];
        let activeWindowId: string | null = null;
        let width = 1280;
        let height = 800;
        let scaleFactor = 2;

        if (resolvedTarget.kind === "app") {
          const targetAppId = resolvedTarget.appId.toLowerCase();
          windows = latestCatalog.windows.filter((w) => w.appId.toLowerCase() === targetAppId);
          if (!iconDataUrl) {
            iconDataUrl = latestCatalog.apps.find(
              (a) => a.appId.toLowerCase() === targetAppId,
            )?.iconDataUrl;
          }
          // Keep activeWindowId null by default so App-level sessions composite all windows, menus, popovers, and sheets.
          activeWindowId = null;
          const unionGeo = computeAppWindowsGeometry(windows);
          if (unionGeo) {
            width = unionGeo.width;
            height = unionGeo.height;
            scaleFactor = unionGeo.scaleFactor;
          }
        } else if (resolvedTarget.kind === "window") {
          const winId = resolvedTarget.windowId;
          const matchedWin = latestCatalog.windows.find((w) => w.windowId === winId);
          if (!matchedWin) {
            return yield* new RemoteSurfaceNotFoundError({
              target: winId,
              reason: `Window ${winId} is no longer open.`,
            });
          }
          if (!isAppAllowed(policy, matchedWin.appId)) {
            return yield* new RemoteSurfacePermissionDeniedError({
              permission: "allowlist",
              reason: `Application "${matchedWin.appName}" is not in this machine's Allowed Apps list.`,
            });
          }
          windows = [matchedWin];
          activeWindowId = matchedWin.windowId;
          title = matchedWin.title || matchedWin.appName;
          width = Math.max(1, Math.round(matchedWin.bounds.width));
          height = Math.max(1, Math.round(matchedWin.bounds.height));
          scaleFactor = matchedWin.scaleFactor;
        } else {
          const dispId = resolvedTarget.displayId;
          const chosenDisplay =
            latestCatalog.displays.find((d) => d.displayId === dispId) ??
            (dispId === "main" ? latestCatalog.displays.find((d) => d.isMain) : undefined) ??
            latestCatalog.displays[0];
          if (!chosenDisplay) {
            return yield* new RemoteSurfaceNotFoundError({
              target: dispId,
              reason: "No display is available on this machine.",
            });
          }
          resolvedTarget = {
            kind: "display",
            displayId: chosenDisplay.displayId,
            name: chosenDisplay.name,
          };
          title = chosenDisplay.name;
          width = chosenDisplay.width;
          height = chosenDisplay.height;
          scaleFactor = chosenDisplay.scaleFactor;
        }

        const selfLabel = yield* readSelfLabel;
        const sessionId = RemoteSurfaceSessionId.make(
          `surf-${NodeCrypto.randomUUID().slice(0, 12)}`,
        );
        const screenGranted = latestCatalog.permissions.screenRecording === "granted";
        const axGranted = latestCatalog.permissions.accessibility === "granted";

        const session: RemoteSurfaceSession = {
          sessionId,
          targetEnvironmentId: selfId,
          targetEnvironmentLabel: selfLabel,
          hopPath: [],
          target: resolvedTarget,
          ...(input.threadId ? { threadId: input.threadId } : {}),
          title: title || "Remote Surface",
          ...(iconDataUrl ? { iconDataUrl } : {}),
          status: screenGranted ? "streaming" : "needs_permission",
          ...(!screenGranted
            ? {
                statusDetail:
                  "Screen Recording permission is required on the target Mac before video frames can stream.",
              }
            : {}),
          permissions: latestCatalog.permissions,
          activeWindowId,
          windows,
          geometry: {
            width,
            height,
            scaleFactor,
            revision: 1,
          },
          viewOnly: !axGranted,
          inputMode: input.inputMode ?? "hid",
          controlGeneration: 1,
          controller: { kind: "none" },
          openedAt: DateTime.formatIso(yield* DateTime.now),
          revealRevision: 1,
          ...(input.presentation ? { presentationHint: input.presentation } : {}),
        };

        sessions.set(sessionId, {
          session,
          humanLeaseViewerId: null,
          humanLeaseExpiresAt: 0,
          rtcSessionIds: new Set(),
        });
        yield* publishState;
        return session;
      },
    );

    const getRecord = (sessionId: string) => {
      const rec = sessions.get(sessionId);
      if (!rec) {
        return Effect.fail(
          new RemoteSurfaceNotFoundError({
            target: sessionId,
            reason: `Remote surface session ${sessionId} is not open.`,
          }),
        );
      }
      return Effect.succeed(rec);
    };

    const closeRecordRtcSessions = Effect.fn("SurfaceService.closeRecordRtcSessions")(function* (
      rec: MutableSessionRecord,
    ) {
      if (!host.supported || rec.rtcSessionIds.size === 0) return;
      const ids = [...rec.rtcSessionIds];
      rec.rtcSessionIds.clear();
      for (const rtcId of ids) {
        yield* host.closeWebRtcSession(rtcId).pipe(Effect.ignore);
      }
    });

    const selectWindow: SurfaceService["Service"]["selectWindow"] = Effect.fn(
      "SurfaceService.selectWindow",
    )(function* (input) {
      const rec = yield* getRecord(input.sessionId);
      if (rec.session.hopPath.length > 0 && rec.session.upstreamSessionId) {
        const updatedUpstream = yield* callPeerRpc<RemoteSurfaceSession>(
          rec.session.hopPath,
          "selectWindow",
          {
            sessionId: rec.session.upstreamSessionId,
            windowId: input.windowId,
          },
        );
        rec.session = {
          ...rec.session,
          activeWindowId: updatedUpstream.activeWindowId,
          windows: updatedUpstream.windows,
          geometry: {
            ...updatedUpstream.geometry,
            revision: rec.session.geometry.revision + 1,
          },
        };
        yield* publishState;
        return rec.session;
      }

      yield* closeRecordRtcSessions(rec);
      const cat = yield* host.catalog({ includeInstalled: false, includeIcons: false });

      if (input.windowId === null) {
        const appWindows =
          rec.session.target.kind === "app"
            ? cat.windows.filter(
                (w) =>
                  rec.session.target.kind === "app" &&
                  w.appId.toLowerCase() === rec.session.target.appId.toLowerCase(),
              )
            : rec.session.windows;
        const unionGeo = computeAppWindowsGeometry(appWindows);
        rec.session = {
          ...rec.session,
          activeWindowId: null,
          windows: appWindows,
          geometry: {
            width: unionGeo?.width ?? rec.session.geometry.width,
            height: unionGeo?.height ?? rec.session.geometry.height,
            scaleFactor: unionGeo?.scaleFactor ?? rec.session.geometry.scaleFactor,
            revision: rec.session.geometry.revision + 1,
          },
        };
        yield* publishState;
        return rec.session;
      }

      const win = cat.windows.find((w) => w.windowId === input.windowId);
      if (!win) {
        return yield* new RemoteSurfaceNotFoundError({
          target: input.windowId,
          reason: `Window ${input.windowId} is no longer open.`,
        });
      }
      const appWindows =
        rec.session.target.kind === "app"
          ? cat.windows.filter(
              (w) =>
                rec.session.target.kind === "app" &&
                w.appId.toLowerCase() === rec.session.target.appId.toLowerCase(),
            )
          : [win];
      rec.session = {
        ...rec.session,
        activeWindowId: win.windowId,
        windows: appWindows,
        geometry: {
          width: Math.max(1, Math.round(win.bounds.width)),
          height: Math.max(1, Math.round(win.bounds.height)),
          scaleFactor: win.scaleFactor,
          revision: rec.session.geometry.revision + 1,
        },
      };
      yield* publishState;
      return rec.session;
    });

    const setInputMode: SurfaceService["Service"]["setInputMode"] = Effect.fn(
      "SurfaceService.setInputMode",
    )(function* (input) {
      const rec = yield* getRecord(input.sessionId);
      if (rec.session.hopPath.length > 0 && rec.session.upstreamSessionId) {
        yield* callPeerRpc<RemoteSurfaceSession>(rec.session.hopPath, "setInputMode", {
          sessionId: rec.session.upstreamSessionId,
          inputMode: input.inputMode,
        });
      }
      rec.session = {
        ...rec.session,
        inputMode: input.inputMode,
      };
      yield* publishState;
      return rec.session;
    });

    const close: SurfaceService["Service"]["close"] = Effect.fn("SurfaceService.close")(
      function* (input) {
        const toClose: MutableSessionRecord[] = [];
        if (input.closeAll) {
          toClose.push(...sessions.values());
        } else if (input.sessionId) {
          const found = sessions.get(input.sessionId);
          if (found) toClose.push(found);
        } else if (input.threadId) {
          for (const rec of sessions.values()) {
            if (rec.session.threadId === input.threadId) toClose.push(rec);
          }
        }
        if (toClose.length === 0) return;

        for (const rec of toClose) {
          sessions.delete(rec.session.sessionId);
          cleanupSessionStaging(rec.session.sessionId);
          yield* closeRecordRtcSessions(rec);
          if (rec.session.hopPath.length > 0 && rec.session.upstreamSessionId) {
            yield* callPeerRpc(rec.session.hopPath, "close", {
              sessionId: rec.session.upstreamSessionId,
            }).pipe(Effect.ignore);
          }
        }
        if (input.closeAll && host.supported) {
          yield* host.stopAllStreams;
        }
        yield* publishState;
      },
    );

    const requestPermission: SurfaceService["Service"]["requestPermission"] = Effect.fn(
      "SurfaceService.requestPermission",
    )(function* (input, hopOverride) {
      const route = yield* resolveHopPathTo(input.targetEnvironmentId, hopOverride);
      if (route.hopPath.length > 0) {
        yield* callPeerRpc(route.hopPath, "requestPermission", {
          permission: input.permission,
        });
        yield* refreshSessionsOnce.pipe(Effect.ignoreCause);
        return;
      }
      yield* host.requestPermission(input.permission);
      const refreshed = yield* host.permissions.pipe(Effect.option);
      if (refreshed._tag === "Some") {
        cachedPermissions = refreshed.value;
        applyUpdatedPermissionsToTargetSessions(selfId, refreshed.value);
        yield* publishState;
      }
    });

    const configure: SurfaceService["Service"]["configure"] = Effect.fn("SurfaceService.configure")(
      function* (input) {
        yield* settingsService
          .updateSettings({
            ...(input.enabled !== undefined ? { remoteSurfacesEnabled: input.enabled } : {}),
            ...(input.exposureMode !== undefined
              ? { remoteSurfacesExposureMode: input.exposureMode }
              : {}),
            ...(input.allowedAppIds !== undefined
              ? { remoteSurfacesAllowedAppIds: [...input.allowedAppIds] }
              : {}),
            ...(input.allowAgentInspect !== undefined
              ? { remoteSurfacesAllowAgentInspect: input.allowAgentInspect }
              : {}),
            ...(input.allowAgentAct !== undefined
              ? { remoteSurfacesAllowAgentAct: input.allowAgentAct }
              : {}),
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new RemoteSurfaceUnavailableError({
                  reason: "Could not save Remote Apps & Screen settings.",
                  cause,
                }),
            ),
          );

        if (input.enabled === false || input.stopAllSessions) {
          yield* close({ closeAll: true });
        }
        return yield* publishState;
      },
    );

    const snapshot: SurfaceService["Service"]["snapshot"] = Effect.fn("SurfaceService.snapshot")(
      function* (input, options) {
        const rec = yield* getRecord(input.sessionId);
        if (rec.session.hopPath.length > 0 && rec.session.upstreamSessionId) {
          const remoteSnap = yield* callPeerRpc<RemoteSurfaceSnapshotResult>(
            rec.session.hopPath,
            "snapshot",
            {
              sessionId: rec.session.upstreamSessionId,
              includeImage: input.includeImage,
              includeAccessibility: input.includeAccessibility,
              forAgent: options?.forAgent === true,
            },
          );
          return {
            ...remoteSnap,
            session: rec.session,
          };
        }

        const policy = yield* readPolicy;
        if (options?.forAgent && !policy.allowAgentInspect) {
          return yield* new RemoteSurfacePermissionDeniedError({
            permission: "agent-inspect",
            reason:
              "AI inspection of remote surfaces is turned off on that machine. Enable 'Allow AI to inspect open surfaces' in Settings → Remote Apps & Screen.",
          });
        }

        const raw = yield* host.snapshot({
          target: rec.session.target,
          activeWindowId: rec.session.activeWindowId,
          includeImage: input.includeImage !== false,
          includeAccessibility: input.includeAccessibility === true,
        });

        return {
          session: rec.session,
          snapshotId: `snap-${NodeCrypto.randomUUID().slice(0, 12)}`,
          capturedAt: DateTime.formatIso(yield* DateTime.now),
          ...(raw.pngBase64
            ? {
                image: {
                  mimeType: "image/png" as const,
                  data: raw.pngBase64,
                  width: raw.width,
                  height: raw.height,
                },
              }
            : {}),
          ...(input.includeAccessibility
            ? {
                accessibility: {
                  windowTitle: raw.windowTitle,
                  truncated: raw.truncated,
                  nodes: [...raw.nodes],
                },
              }
            : {}),
        };
      },
    );

    const act: SurfaceService["Service"]["act"] = Effect.fn("SurfaceService.act")(
      function* (input, options) {
        const rec = yield* getRecord(input.sessionId);
        const now = yield* Clock.currentTimeMillis;
        if (
          options?.agentThreadId !== undefined &&
          rec.humanLeaseViewerId !== null &&
          rec.humanLeaseExpiresAt > now
        ) {
          return yield* new RemoteSurfaceControlConflictError({
            reason:
              "A human user is actively interacting with this surface. Wait for them to release control before acting.",
          });
        }

        if (rec.session.hopPath.length > 0 && rec.session.upstreamSessionId) {
          return yield* callPeerRpc<RemoteSurfaceActResult>(rec.session.hopPath, "act", {
            sessionId: rec.session.upstreamSessionId,
            action: input.action,
            geometryRevision: input.geometryRevision,
            controlGeneration: input.controlGeneration,
            agentThreadId: options?.agentThreadId,
          });
        }

        const policy = yield* readPolicy;
        if (options?.agentThreadId !== undefined && !policy.allowAgentAct) {
          return yield* new RemoteSurfacePermissionDeniedError({
            permission: "agent-act",
            reason:
              "AI interaction on remote surfaces is turned off by default. Ask the user to enable 'Allow AI to control open surfaces' in Settings → Remote Apps & Screen.",
          });
        }

        const perms = yield* host.permissions;
        if (perms.accessibility !== "granted") {
          return yield* new RemoteSurfacePermissionDeniedError({
            permission: "accessibility",
            reason:
              "Accessibility permission is required on the target Mac to send mouse or keyboard input.",
          });
        }

        if (options?.agentThreadId !== undefined) {
          rec.session = {
            ...rec.session,
            controller: { kind: "agent", threadId: options.agentThreadId },
            controlGeneration: rec.session.controlGeneration + 1,
          };
        }

        const executed = yield* host.act({
          target: rec.session.target,
          activeWindowId: rec.session.activeWindowId,
          inputMode: rec.session.inputMode,
          action: input.action,
        });

        return {
          ok: executed.ok,
          appliedMode: executed.appliedMode,
          controlGeneration: rec.session.controlGeneration,
          geometryRevision: rec.session.geometry.revision,
        };
      },
    );

    const negotiateWebRtc: SurfaceService["Service"]["negotiateWebRtc"] = Effect.fn(
      "SurfaceService.negotiateWebRtc",
    )(function* (input) {
      const rec = yield* getRecord(input.sessionId);
      if (rec.session.hopPath.length > 0 && rec.session.upstreamSessionId) {
        return yield* callPeerRpc<RemoteSurfaceWebRtcAnswerResult>(
          rec.session.hopPath,
          "negotiateWebRtc",
          {
            ...input,
            sessionId: rec.session.upstreamSessionId,
            allowLoopback: false,
          },
        );
      }

      const policy = yield* readPolicy;
      if (!policy.enabled) {
        return yield* new RemoteSurfacePermissionDeniedError({
          permission: "disabled",
          reason: "Remote Apps & Screen is turned off on this machine.",
        });
      }
      if (!host.supported) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: host.unavailableReason ?? "WebRTC surface host is not supported on this machine.",
        });
      }

      const negotiated = yield* host.negotiateWebRtc({
        target: rec.session.target,
        activeWindowId: rec.session.activeWindowId,
        inputMode: rec.session.inputMode,
        offerSdp: input.offerSdp,
        fps: input.fps,
        preferredCodec: input.preferredCodec,
        maxBitrateMbps: input.maxBitrateMbps,
        includeLoopback: input.allowLoopback !== false,
      });
      rec.rtcSessionIds.add(negotiated.rtcSessionId);

      return {
        rtcSessionId: negotiated.rtcSessionId,
        answerSdp: negotiated.answerSdp,
        codec: negotiated.codec,
        fps: negotiated.fps,
        candidateIps: [...negotiated.candidateIps],
        tailscaleIps: [...negotiated.tailscaleIps],
        udpPort: negotiated.udpPort,
      };
    });

    const tailRemote: SurfaceService["Service"]["tailRemote"] = Effect.fn(
      "SurfaceService.tailRemote",
    )(function* (input, hopOverride) {
      const route = yield* resolveHopPathTo(input.targetEnvironmentId, hopOverride, {
        allowUnsupportedHost: true,
      });
      if (route.hopPath.length > 0) {
        return yield* callPeerRpc<RemoteSurfaceTailRemoteCommandResult>(
          route.hopPath,
          "tailRemote",
          {
            action: input.action,
          },
        );
      }
      const policy = yield* readPolicy;
      if (!policy.enabled && input.action.kind !== "status" && input.action.kind !== "stop") {
        return yield* new RemoteSurfacePermissionDeniedError({
          permission: "disabled",
          reason: "Remote Apps & Screen is turned off on this machine.",
        });
      }
      return yield* TailRemoteCli.executeTailRemoteAction(http, host.hostPlatform, input.action);
    });

    const handlePeerRpc: SurfaceService["Service"]["handlePeerRpc"] = Effect.fn(
      "SurfaceService.handlePeerRpc",
    )(function* (envelope) {
      if (envelope.remainingHops.length > 0) {
        return yield* callPeerRpc(envelope.remainingHops, envelope.method, envelope.payload);
      }

      const payload = (envelope.payload ?? {}) as Record<string, unknown>;
      switch (envelope.method) {
        case "catalog":
          return yield* catalog(payload as RemoteSurfaceCatalogInput, []);
        case "open":
          return yield* open(payload as RemoteSurfaceOpenInput, []);
        case "selectWindow":
          return yield* selectWindow(payload as RemoteSurfaceSelectWindowInput);
        case "setInputMode":
          return yield* setInputMode(payload as RemoteSurfaceSetInputModeInput);
        case "close":
          yield* close(payload as RemoteSurfaceCloseInput);
          return { ok: true };
        case "requestPermission":
          yield* requestPermission(payload as RemoteSurfaceRequestPermissionInput, []);
          return { ok: true };
        case "snapshot":
          return yield* snapshot(payload as RemoteSurfaceSnapshotInput, {
            forAgent: payload.forAgent === true,
          });
        case "act":
          return yield* act(
            payload as RemoteSurfaceActInput,
            typeof payload.agentThreadId === "string"
              ? { agentThreadId: payload.agentThreadId as ThreadId }
              : undefined,
          );
        case "negotiateWebRtc":
          return yield* negotiateWebRtc(payload as RemoteSurfaceWebRtcOfferInput);
        case "tailRemote":
          return yield* tailRemote(
            {
              action: payload.action as RemoteSurfaceTailRemoteAction,
            },
            [],
          );
        case "getSession": {
          const rec = yield* getRecord(String(payload.sessionId ?? ""));
          return rec.session;
        }
      }
    });

    const buildLocalHelperStreamUrl = (
      helperWsOrigin: string,
      token: string,
      session: RemoteSurfaceSession,
      codec: "avc" | "jpeg",
    ) => {
      const kind =
        session.activeWindowId && session.target.kind === "app" ? "window" : session.target.kind;
      const id =
        session.activeWindowId && session.target.kind === "app"
          ? session.activeWindowId
          : session.target.kind === "app"
            ? session.target.appId
            : session.target.kind === "window"
              ? session.target.windowId
              : session.target.displayId;
      const params = new URLSearchParams({
        kind,
        id,
        codec,
        inputMode: session.inputMode,
        token,
      });
      return `${helperWsOrigin}/stream?${params.toString()}`;
    };

    const resolveStreamUpstream: SurfaceService["Service"]["resolveStreamUpstream"] = Effect.fn(
      "SurfaceService.resolveStreamUpstream",
    )(function* ({ sessionId, codec }) {
      const rec = yield* getRecord(sessionId);
      if (rec.session.hopPath.length === 0) {
        const ep = yield* host.endpoint;
        return {
          session: rec.session,
          kind: "local" as const,
          wsUrl: buildLocalHelperStreamUrl(ep.wsOrigin, ep.token, rec.session, codec),
          headers: {},
        };
      }
      const [nextHop, ...restHops] = rec.session.hopPath;
      if (!nextHop || !rec.session.upstreamSessionId) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: "Invalid relayed surface session state.",
        });
      }
      const peer = yield* resolveNextPeer(nextHop);
      const params = new URLSearchParams({
        sessionId: rec.session.upstreamSessionId,
        codec,
        ...(restHops.length > 0 ? { remainingHops: restHops.join(",") } : {}),
      });
      return {
        session: rec.session,
        kind: "peer" as const,
        wsUrl: `${httpToWsOrigin(peer.url)}/api/links/surfaces/stream?${params.toString()}`,
        headers: {
          Authorization: `Bearer ${peer.token}`,
        },
      };
    });

    const resolvePeerStreamUpstream: SurfaceService["Service"]["resolvePeerStreamUpstream"] =
      Effect.fn("SurfaceService.resolvePeerStreamUpstream")(function* ({
        remainingHops,
        upstreamSessionId,
        codec,
      }) {
        if (remainingHops.length === 0) {
          const rec = yield* getRecord(upstreamSessionId);
          const ep = yield* host.endpoint;
          return {
            wsUrl: buildLocalHelperStreamUrl(ep.wsOrigin, ep.token, rec.session, codec),
            headers: {},
          };
        }
        const [nextHop, ...rest] = remainingHops;
        const peer = yield* resolveNextPeer(nextHop!);
        const params = new URLSearchParams({
          sessionId: upstreamSessionId,
          codec,
          ...(rest.length > 0 ? { remainingHops: rest.join(",") } : {}),
        });
        return {
          wsUrl: `${httpToWsOrigin(peer.url)}/api/links/surfaces/stream?${params.toString()}`,
          headers: {
            Authorization: `Bearer ${peer.token}`,
          },
        };
      });

    const writeLocalStagedFile = Effect.fn("SurfaceService.writeLocalStagedFile")(
      function* (input: {
        readonly session: RemoteSurfaceSession;
        readonly fileName: string;
        readonly bytes: Uint8Array;
        readonly triggerPaste: boolean;
      }): Effect.fn.Return<StagedSurfaceFileResult, RemoteSurfaceError> {
        if (input.bytes.byteLength > MAX_REMOTE_SURFACE_FILE_UPLOAD_BYTES) {
          return yield* new RemoteSurfaceUnavailableError({
            reason: "Uploaded file exceeds the 256 MiB transfer limit.",
          });
        }
        const safeName = sanitizeFileName(input.fileName);
        const dir = NodePath.join(
          serverConfig.stateDir,
          "surfaces",
          "transfers",
          input.session.sessionId,
        );
        const nowMs = yield* Clock.currentTimeMillis;
        const fullPath = NodePath.join(dir, `${nowMs}-${safeName}`);
        yield* Effect.tryPromise({
          try: async () => {
            await NodeFS.promises.mkdir(dir, { recursive: true, mode: 0o700 });
            await NodeFS.promises.writeFile(fullPath, input.bytes, { mode: 0o600 });
          },
          catch: (cause) =>
            new RemoteSurfaceUnavailableError({
              reason: "Could not save staged file on the target machine.",
              cause,
            }),
        });

        const pasted = yield* host
          .writeClipboard({
            target: input.session.target,
            activeWindowId: input.session.activeWindowId,
            inputMode: input.session.inputMode,
            filePaths: [fullPath],
            triggerPaste: input.triggerPaste,
          })
          .pipe(Effect.orElseSucceed(() => false));

        return {
          fileName: safeName,
          stagedPath: fullPath,
          sizeBytes: input.bytes.byteLength,
          pasted,
        };
      },
    );

    const forwardPeerFile = Effect.fn("SurfaceService.forwardPeerFile")(function* (input: {
      readonly hopPath: ReadonlyArray<EnvironmentId>;
      readonly upstreamSessionId: string;
      readonly fileName: string;
      readonly bytes: Uint8Array;
      readonly triggerPaste: boolean;
    }): Effect.fn.Return<StagedSurfaceFileResult, RemoteSurfaceError> {
      const [nextHop, ...rest] = input.hopPath;
      const peer = yield* resolveNextPeer(nextHop!);
      const params = new URLSearchParams({
        sessionId: input.upstreamSessionId,
        fileName: input.fileName,
        paste: input.triggerPaste ? "1" : "0",
        ...(rest.length > 0 ? { hops: rest.join(",") } : {}),
      });
      const req = HttpClientRequest.post(
        `${peer.url}${PEER_LINK_SURFACE_FILES_ROUTE}?${params.toString()}`,
      ).pipe(
        HttpClientRequest.bearerToken(peer.token),
        HttpClientRequest.setBody(HttpBody.uint8Array(input.bytes, "application/octet-stream")),
      );
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const res = yield* http.execute(req).pipe(
            Effect.mapError(
              (cause) =>
                new RemoteSurfaceUnavailableError({
                  reason: `File transfer to ${peer.link.label} failed: ${cause.message}`,
                  cause,
                }),
            ),
          );
          const data = yield* res.json.pipe(Effect.orElseSucceed(() => null));
          if (res.status < 200 || res.status >= 300) {
            return yield* parseRemoteError(data, peer.link.label);
          }
          return data as unknown as StagedSurfaceFileResult;
        }),
      );
    });

    const stageFile: SurfaceService["Service"]["stageFile"] = Effect.fn("SurfaceService.stageFile")(
      function* (input) {
        const rec = yield* getRecord(input.sessionId);
        if (rec.session.hopPath.length === 0) {
          return yield* writeLocalStagedFile({
            session: rec.session,
            fileName: input.fileName,
            bytes: input.bytes,
            triggerPaste: input.triggerPaste,
          });
        }
        return yield* forwardPeerFile({
          hopPath: rec.session.hopPath,
          upstreamSessionId: rec.session.upstreamSessionId!,
          fileName: input.fileName,
          bytes: input.bytes,
          triggerPaste: input.triggerPaste,
        });
      },
    );

    const stagePeerFile: SurfaceService["Service"]["stagePeerFile"] = Effect.fn(
      "SurfaceService.stagePeerFile",
    )(function* (input) {
      if (input.remainingHops.length === 0) {
        const rec = yield* getRecord(input.upstreamSessionId);
        return yield* writeLocalStagedFile({
          session: rec.session,
          fileName: input.fileName,
          bytes: input.bytes,
          triggerPaste: input.triggerPaste,
        });
      }
      return yield* forwardPeerFile({
        hopPath: input.remainingHops,
        upstreamSessionId: input.upstreamSessionId,
        fileName: input.fileName,
        bytes: input.bytes,
        triggerPaste: input.triggerPaste,
      });
    });

    const noteHumanInput = Effect.fn("SurfaceService.noteHumanInput")(function* (
      sessionId: string,
      viewerId: string,
    ) {
      const now = yield* Clock.currentTimeMillis;
      const rec = sessions.get(sessionId);
      if (!rec) return;
      rec.humanLeaseViewerId = viewerId;
      rec.humanLeaseExpiresAt = now + HUMAN_LEASE_TTL_MS;
      if (rec.session.controller.kind !== "human" || rec.session.controller.viewerId !== viewerId) {
        rec.session = {
          ...rec.session,
          controller: { kind: "human", viewerId },
          controlGeneration: rec.session.controlGeneration + 1,
        };
      }
    });

    const releaseHumanViewer = (sessionId: string, viewerId: string) =>
      Effect.sync(() => {
        const rec = sessions.get(sessionId);
        if (!rec || rec.humanLeaseViewerId !== viewerId) return;
        rec.humanLeaseViewerId = null;
        rec.humanLeaseExpiresAt = 0;
        rec.session = {
          ...rec.session,
          controller: { kind: "none" },
        };
      });

    return SurfaceService.of({
      state: snapshotState,
      subscribe: Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(updates);
          const initial = yield* snapshotState;
          return Stream.concat(Stream.make(initial), Stream.fromSubscription(subscription));
        }),
      ).pipe(Stream.scoped),
      peers,
      catalog,
      open,
      selectWindow,
      setInputMode,
      close,
      requestPermission,
      configure,
      snapshot,
      act,
      negotiateWebRtc,
      tailRemote,
      handlePeerRpc,
      resolveStreamUpstream,
      resolvePeerStreamUpstream,
      noteHumanInput,
      releaseHumanViewer,
      stageFile,
      stagePeerFile,
    });
  }),
);

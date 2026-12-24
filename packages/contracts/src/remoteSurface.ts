import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  EnvironmentId,
  NonNegativeInt,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";
import { ExecutionEnvironmentPlatformOs } from "./environment.ts";

export const REMOTE_SURFACE_HTTP_PREFIX = "/api/surfaces" as const;
export const REMOTE_SURFACE_STREAM_ROUTE = `${REMOTE_SURFACE_HTTP_PREFIX}/stream` as const;
export const REMOTE_SURFACE_WEBRTC_ROUTE = `${REMOTE_SURFACE_HTTP_PREFIX}/webrtc` as const;
export const REMOTE_SURFACE_FILES_ROUTE = `${REMOTE_SURFACE_HTTP_PREFIX}/files` as const;

const PEER_LINK_SURFACE_ROUTE_PREFIX = "/api/links/surfaces" as const;
export const PEER_LINK_SURFACE_PEERS_ROUTE = `${PEER_LINK_SURFACE_ROUTE_PREFIX}/peers` as const;
export const PEER_LINK_SURFACE_RPC_ROUTE = `${PEER_LINK_SURFACE_ROUTE_PREFIX}/rpc` as const;
export const PEER_LINK_SURFACE_STREAM_ROUTE = `${PEER_LINK_SURFACE_ROUTE_PREFIX}/stream` as const;
export const PEER_LINK_SURFACE_FILES_ROUTE = `${PEER_LINK_SURFACE_ROUTE_PREFIX}/files` as const;

export const MAX_REMOTE_SURFACE_HOPS = 3;
export const MAX_REMOTE_SURFACE_FILE_UPLOAD_BYTES = 256 * 1024 * 1024;

export const RemoteSurfaceSessionId = TrimmedNonEmptyString.check(Schema.isMaxLength(128));
export type RemoteSurfaceSessionId = typeof RemoteSurfaceSessionId.Type;

export const RemoteSurfaceExposureMode = Schema.Literals(["all", "allowlist"]);
export type RemoteSurfaceExposureMode = typeof RemoteSurfaceExposureMode.Type;

export const RemoteSurfacePolicySettings = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  exposureMode: RemoteSurfaceExposureMode.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("all" as const)),
  ),
  allowedAppIds: Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(256))).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([] as ReadonlyArray<string>)),
  ),
  allowAgentInspect: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  allowAgentAct: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
});
export type RemoteSurfacePolicySettings = typeof RemoteSurfacePolicySettings.Type;

export const DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS: RemoteSurfacePolicySettings = {
  enabled: true,
  exposureMode: "all",
  allowedAppIds: [],
  allowAgentInspect: true,
  allowAgentAct: false,
};

export const RemoteSurfacePolicySettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  exposureMode: Schema.optionalKey(RemoteSurfaceExposureMode),
  allowedAppIds: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  ),
  allowAgentInspect: Schema.optionalKey(Schema.Boolean),
  allowAgentAct: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfacePolicySettingsPatch = typeof RemoteSurfacePolicySettingsPatch.Type;

export const RemoteSurfaceTarget = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("app"),
    appId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
    appName: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  }),
  Schema.Struct({
    kind: Schema.Literal("window"),
    windowId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
    appId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
    title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  }),
  Schema.Struct({
    kind: Schema.Literal("display"),
    displayId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
    name: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  }),
]);
export type RemoteSurfaceTarget = typeof RemoteSurfaceTarget.Type;

export const RemoteSurfacePermissionStatus = Schema.Literals(["granted", "denied", "unknown"]);
export type RemoteSurfacePermissionStatus = typeof RemoteSurfacePermissionStatus.Type;

export const RemoteSurfacePermissionKind = Schema.Literals(["screen-recording", "accessibility"]);
export type RemoteSurfacePermissionKind = typeof RemoteSurfacePermissionKind.Type;

export const RemoteSurfacePermissionState = Schema.Struct({
  screenRecording: RemoteSurfacePermissionStatus,
  accessibility: RemoteSurfacePermissionStatus,
  guiSessionAvailable: Schema.Boolean,
  screenLocked: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfacePermissionState = typeof RemoteSurfacePermissionState.Type;

export const RemoteSurfaceBounds = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});
export type RemoteSurfaceBounds = typeof RemoteSurfaceBounds.Type;

export const RemoteSurfaceAppSummary = Schema.Struct({
  appId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  bundlePath: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1024))),
  running: Schema.Boolean,
  active: Schema.Boolean,
  windowCount: NonNegativeInt,
  iconDataUrl: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(65_536))),
});
export type RemoteSurfaceAppSummary = typeof RemoteSurfaceAppSummary.Type;

export const RemoteSurfaceWindowRole = Schema.Literals([
  "main",
  "document",
  "dialog",
  "sheet",
  "utility",
]);
export type RemoteSurfaceWindowRole = typeof RemoteSurfaceWindowRole.Type;

export const RemoteSurfaceWindowSummary = Schema.Struct({
  windowId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  appId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  appName: Schema.String.check(Schema.isMaxLength(256)),
  title: Schema.String.check(Schema.isMaxLength(512)),
  role: RemoteSurfaceWindowRole,
  modal: Schema.Boolean,
  onScreen: Schema.Boolean,
  bounds: RemoteSurfaceBounds,
  scaleFactor: Schema.Number,
});
export type RemoteSurfaceWindowSummary = typeof RemoteSurfaceWindowSummary.Type;

export const RemoteSurfaceDisplaySummary = Schema.Struct({
  displayId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  height: Schema.Int.check(Schema.isGreaterThan(0)),
  scaleFactor: Schema.Number,
  isMain: Schema.Boolean,
});
export type RemoteSurfaceDisplaySummary = typeof RemoteSurfaceDisplaySummary.Type;

export const RemoteSurfacePeerNode = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String.check(Schema.isMaxLength(256)),
  hopPath: Schema.Array(EnvironmentId),
  hostPlatform: ExecutionEnvironmentPlatformOs,
  reachable: Schema.Boolean,
  supported: Schema.Boolean,
  enabled: Schema.Boolean,
  reason: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
});
export type RemoteSurfacePeerNode = typeof RemoteSurfacePeerNode.Type;

export const RemoteSurfacePeersResult = Schema.Struct({
  localEnvironmentId: EnvironmentId,
  peers: Schema.Array(RemoteSurfacePeerNode),
});
export type RemoteSurfacePeersResult = typeof RemoteSurfacePeersResult.Type;

export const RemoteSurfaceCatalogInput = Schema.Struct({
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  query: Schema.optionalKey(TrimmedString.check(Schema.isMaxLength(256))),
  includeInstalled: Schema.optionalKey(Schema.Boolean),
  includeIcons: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfaceCatalogInput = typeof RemoteSurfaceCatalogInput.Type;

export const RemoteSurfaceTailRemotePeer = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  os: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(64))),
  online: Schema.Boolean,
  networkPath: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128))),
  latencyMs: Schema.optionalKey(NonNegativeInt),
  url: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  macAddress: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(64))),
});
export type RemoteSurfaceTailRemotePeer = typeof RemoteSurfaceTailRemotePeer.Type;

export const RemoteSurfaceTailRemoteDisplay = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  name: Schema.String.check(Schema.isMaxLength(256)),
  width: NonNegativeInt,
  height: NonNegativeInt,
  hiDpi: Schema.Boolean,
  isVirtual: Schema.Boolean,
});
export type RemoteSurfaceTailRemoteDisplay = typeof RemoteSurfaceTailRemoteDisplay.Type;

export const RemoteSurfaceTailRemoteStatus = Schema.Struct({
  installed: Schema.Boolean,
  running: Schema.Boolean,
  binaryPath: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1024))),
  deviceName: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(256))),
  url: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  directEnabled: Schema.Boolean,
  directUrl: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  screenRecording: Schema.Boolean,
  accessibility: Schema.Boolean,
  activeConnections: NonNegativeInt,
  displays: Schema.Array(RemoteSurfaceTailRemoteDisplay),
  peers: Schema.Array(RemoteSurfaceTailRemotePeer),
  networkError: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
});
export type RemoteSurfaceTailRemoteStatus = typeof RemoteSurfaceTailRemoteStatus.Type;

export const RemoteSurfaceCatalog = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String.check(Schema.isMaxLength(256)),
  hopPath: Schema.Array(EnvironmentId),
  hostPlatform: ExecutionEnvironmentPlatformOs,
  supported: Schema.Boolean,
  unavailableReason: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  policy: RemoteSurfacePolicySettings,
  permissions: RemoteSurfacePermissionState,
  apps: Schema.Array(RemoteSurfaceAppSummary),
  windows: Schema.Array(RemoteSurfaceWindowSummary),
  displays: Schema.Array(RemoteSurfaceDisplaySummary),
  tailRemote: Schema.optionalKey(RemoteSurfaceTailRemoteStatus),
});
export type RemoteSurfaceCatalog = typeof RemoteSurfaceCatalog.Type;

export const RemoteSurfaceInputMode = Schema.Literals(["hid", "directed"]);
export type RemoteSurfaceInputMode = typeof RemoteSurfaceInputMode.Type;

export const RemoteSurfacePresentationHint = Schema.Literals(["panel", "window"]);
export type RemoteSurfacePresentationHint = typeof RemoteSurfacePresentationHint.Type;

export const RemoteSurfaceSessionStatus = Schema.Literals([
  "starting",
  "streaming",
  "needs_permission",
  "paused",
  "ended",
  "failed",
]);
export type RemoteSurfaceSessionStatus = typeof RemoteSurfaceSessionStatus.Type;

export const RemoteSurfaceController = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({
    kind: Schema.Literal("human"),
    viewerId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  }),
  Schema.Struct({
    kind: Schema.Literal("agent"),
    threadId: ThreadId,
  }),
]);
export type RemoteSurfaceController = typeof RemoteSurfaceController.Type;

export const RemoteSurfaceGeometry = Schema.Struct({
  width: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  height: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  scaleFactor: Schema.Number,
  revision: NonNegativeInt,
});
export type RemoteSurfaceGeometry = typeof RemoteSurfaceGeometry.Type;

export const RemoteSurfaceSession = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  /** When relayed from a linked target machine, names the session id on that target host. */
  upstreamSessionId: Schema.optionalKey(RemoteSurfaceSessionId),
  targetEnvironmentId: EnvironmentId,
  targetEnvironmentLabel: Schema.String.check(Schema.isMaxLength(256)),
  hopPath: Schema.Array(EnvironmentId),
  target: RemoteSurfaceTarget,
  threadId: Schema.optionalKey(ThreadId),
  title: Schema.String.check(Schema.isMaxLength(512)),
  iconDataUrl: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(65_536))),
  status: RemoteSurfaceSessionStatus,
  statusDetail: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1024))),
  permissions: RemoteSurfacePermissionState,
  activeWindowId: Schema.NullOr(Schema.String.check(Schema.isMaxLength(128))),
  windows: Schema.Array(RemoteSurfaceWindowSummary),
  geometry: RemoteSurfaceGeometry,
  viewOnly: Schema.Boolean,
  inputMode: RemoteSurfaceInputMode,
  controlGeneration: NonNegativeInt,
  controller: RemoteSurfaceController,
  openedAt: Schema.String,
  revealRevision: NonNegativeInt,
  presentationHint: Schema.optionalKey(RemoteSurfacePresentationHint),
});
export type RemoteSurfaceSession = typeof RemoteSurfaceSession.Type;

export const RemoteSurfaceServiceState = Schema.Struct({
  environmentId: EnvironmentId,
  supported: Schema.Boolean,
  hostPlatform: ExecutionEnvironmentPlatformOs,
  permissions: RemoteSurfacePermissionState,
  policy: RemoteSurfacePolicySettings,
  sessions: Schema.Array(RemoteSurfaceSession),
  revision: NonNegativeInt,
});
export type RemoteSurfaceServiceState = typeof RemoteSurfaceServiceState.Type;

export const RemoteSurfaceOpenInput = Schema.Struct({
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  target: RemoteSurfaceTarget,
  threadId: Schema.optionalKey(ThreadId),
  launchIfNeeded: Schema.optionalKey(Schema.Boolean),
  inputMode: Schema.optionalKey(RemoteSurfaceInputMode),
  presentation: Schema.optionalKey(RemoteSurfacePresentationHint),
});
export type RemoteSurfaceOpenInput = typeof RemoteSurfaceOpenInput.Type;

export const RemoteSurfaceSelectWindowInput = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  windowId: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
});
export type RemoteSurfaceSelectWindowInput = typeof RemoteSurfaceSelectWindowInput.Type;

export const RemoteSurfaceWebRtcCodec = Schema.Literals(["H265", "H264"]);
export type RemoteSurfaceWebRtcCodec = typeof RemoteSurfaceWebRtcCodec.Type;

export const RemoteSurfaceWebRtcFrameRate = Schema.Literals([30, 60, 90, 120]);
export type RemoteSurfaceWebRtcFrameRate = typeof RemoteSurfaceWebRtcFrameRate.Type;

export const RemoteSurfaceWebRtcOfferInput = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  offerSdp: Schema.String.check(Schema.isMinLength(16), Schema.isMaxLength(65_536)),
  fps: Schema.optionalKey(RemoteSurfaceWebRtcFrameRate),
  preferredCodec: Schema.optionalKey(RemoteSurfaceWebRtcCodec),
  maxBitrateMbps: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 60 })),
  ),
  allowLoopback: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfaceWebRtcOfferInput = typeof RemoteSurfaceWebRtcOfferInput.Type;

export const RemoteSurfaceWebRtcAnswerResult = Schema.Struct({
  rtcSessionId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  answerSdp: Schema.String,
  codec: RemoteSurfaceWebRtcCodec,
  fps: Schema.Int,
  candidateIps: Schema.Array(Schema.String),
  tailscaleIps: Schema.Array(Schema.String),
  udpPort: NonNegativeInt,
});
export type RemoteSurfaceWebRtcAnswerResult = typeof RemoteSurfaceWebRtcAnswerResult.Type;

export const RemoteSurfaceTailRemoteAction = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("status"),
  }),
  Schema.Struct({
    kind: Schema.Literal("start"),
    headless: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal("stop"),
  }),
  Schema.Struct({
    kind: Schema.Literal("addVirtualDisplay"),
    width: Schema.Int.check(Schema.isBetween({ minimum: 640, maximum: 7680 })),
    height: Schema.Int.check(Schema.isBetween({ minimum: 480, maximum: 4320 })),
    hiDpi: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal("removeVirtualDisplay"),
  }),
  Schema.Struct({
    kind: Schema.Literal("wake"),
    target: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  }),
  Schema.Struct({
    kind: Schema.Literal("setDirect"),
    enabled: Schema.Boolean,
    port: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 }))),
  }),
]);
export type RemoteSurfaceTailRemoteAction = typeof RemoteSurfaceTailRemoteAction.Type;

export const RemoteSurfaceTailRemoteCommandInput = Schema.Struct({
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  action: RemoteSurfaceTailRemoteAction,
});
export type RemoteSurfaceTailRemoteCommandInput = typeof RemoteSurfaceTailRemoteCommandInput.Type;

export const RemoteSurfaceTailRemoteCommandResult = Schema.Struct({
  status: RemoteSurfaceTailRemoteStatus,
  message: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
});
export type RemoteSurfaceTailRemoteCommandResult = typeof RemoteSurfaceTailRemoteCommandResult.Type;

export const RemoteSurfaceSetInputModeInput = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  inputMode: RemoteSurfaceInputMode,
});
export type RemoteSurfaceSetInputModeInput = typeof RemoteSurfaceSetInputModeInput.Type;

export const RemoteSurfaceCloseInput = Schema.Struct({
  sessionId: Schema.optionalKey(RemoteSurfaceSessionId),
  threadId: Schema.optionalKey(ThreadId),
  closeAll: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfaceCloseInput = typeof RemoteSurfaceCloseInput.Type;

export const RemoteSurfaceRequestPermissionInput = Schema.Struct({
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  permission: RemoteSurfacePermissionKind,
});
export type RemoteSurfaceRequestPermissionInput = typeof RemoteSurfaceRequestPermissionInput.Type;

export const RemoteSurfaceConfigureInput = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  exposureMode: Schema.optionalKey(RemoteSurfaceExposureMode),
  allowedAppIds: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  ),
  allowAgentInspect: Schema.optionalKey(Schema.Boolean),
  allowAgentAct: Schema.optionalKey(Schema.Boolean),
  stopAllSessions: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfaceConfigureInput = typeof RemoteSurfaceConfigureInput.Type;

export const RemoteSurfaceAxNode = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  parentId: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  role: Schema.String.check(Schema.isMaxLength(128)),
  title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  value: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1024))),
  description: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  enabled: Schema.Boolean,
  focused: Schema.Boolean,
  editable: Schema.Boolean,
  bounds: Schema.NullOr(RemoteSurfaceBounds),
});
export type RemoteSurfaceAxNode = typeof RemoteSurfaceAxNode.Type;

export const RemoteSurfaceSnapshotInput = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  includeImage: Schema.optionalKey(Schema.Boolean),
  includeAccessibility: Schema.optionalKey(Schema.Boolean),
});
export type RemoteSurfaceSnapshotInput = typeof RemoteSurfaceSnapshotInput.Type;

export const RemoteSurfaceSnapshotResult = Schema.Struct({
  session: RemoteSurfaceSession,
  snapshotId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  capturedAt: Schema.String,
  image: Schema.optionalKey(
    Schema.Struct({
      mimeType: Schema.Literal("image/png"),
      data: Schema.String,
      width: Schema.Int,
      height: Schema.Int,
    }),
  ),
  accessibility: Schema.optionalKey(
    Schema.Struct({
      windowTitle: Schema.String,
      truncated: Schema.Boolean,
      nodes: Schema.Array(RemoteSurfaceAxNode),
    }),
  ),
});
export type RemoteSurfaceSnapshotResult = typeof RemoteSurfaceSnapshotResult.Type;

export const RemoteSurfaceKeyModifier = Schema.Literals(["meta", "ctrl", "alt", "shift"]);
export type RemoteSurfaceKeyModifier = typeof RemoteSurfaceKeyModifier.Type;

export const RemoteSurfacePointerButton = Schema.Literals(["left", "right", "middle"]);
export type RemoteSurfacePointerButton = typeof RemoteSurfacePointerButton.Type;

export const RemoteSurfaceAction = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("press"),
    elementId: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  }),
  Schema.Struct({
    kind: Schema.Literal("focus"),
    elementId: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  }),
  Schema.Struct({
    kind: Schema.Literal("click"),
    u: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    v: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    button: Schema.optionalKey(RemoteSurfacePointerButton),
    clickCount: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3 }))),
  }),
  Schema.Struct({
    kind: Schema.Literal("scroll"),
    u: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    v: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    deltaX: Schema.Number.check(Schema.isBetween({ minimum: -2400, maximum: 2400 })),
    deltaY: Schema.Number.check(Schema.isBetween({ minimum: -2400, maximum: 2400 })),
  }),
  Schema.Struct({
    kind: Schema.Literal("type"),
    text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096)),
  }),
  Schema.Struct({
    kind: Schema.Literal("key"),
    key: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
    modifiers: Schema.optionalKey(Schema.Array(RemoteSurfaceKeyModifier)),
  }),
]);
export type RemoteSurfaceAction = typeof RemoteSurfaceAction.Type;

export const RemoteSurfaceActInput = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  action: RemoteSurfaceAction,
  geometryRevision: Schema.optionalKey(NonNegativeInt),
  controlGeneration: Schema.optionalKey(NonNegativeInt),
});
export type RemoteSurfaceActInput = typeof RemoteSurfaceActInput.Type;

export const RemoteSurfaceActResult = Schema.Struct({
  ok: Schema.Boolean,
  appliedMode: Schema.Literals(["ax", "hid", "directed"]),
  controlGeneration: NonNegativeInt,
  geometryRevision: NonNegativeInt,
});
export type RemoteSurfaceActResult = typeof RemoteSurfaceActResult.Type;

export class RemoteSurfaceUnavailableError extends Schema.TaggedError<RemoteSurfaceUnavailableError>()(
  "RemoteSurfaceUnavailableError",
  {
    reason: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.reason;
  }
}

export class RemoteSurfacePermissionDeniedError extends Schema.TaggedError<RemoteSurfacePermissionDeniedError>()(
  "RemoteSurfacePermissionDeniedError",
  {
    permission: Schema.Literals([
      "disabled",
      "allowlist",
      "screen-recording",
      "accessibility",
      "agent-inspect",
      "agent-act",
      "link-access",
    ]),
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

export class RemoteSurfaceNotFoundError extends Schema.TaggedError<RemoteSurfaceNotFoundError>()(
  "RemoteSurfaceNotFoundError",
  {
    target: Schema.String,
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

export class RemoteSurfaceControlConflictError extends Schema.TaggedError<RemoteSurfaceControlConflictError>()(
  "RemoteSurfaceControlConflictError",
  {
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

export const RemoteSurfaceError = Schema.Union([
  RemoteSurfaceUnavailableError,
  RemoteSurfacePermissionDeniedError,
  RemoteSurfaceNotFoundError,
  RemoteSurfaceControlConflictError,
]);
export type RemoteSurfaceError = typeof RemoteSurfaceError.Type;

export const RemoteSurfaceToolListInput = Schema.Struct({
  environmentId: Schema.optional(
    Schema.String.annotate({
      description: "Target machine id or label. Omit for this machine.",
    }),
  ),
  filter: Schema.optional(
    Schema.Literals(["running", "all", "displays"]).annotate({
      description: "Default 'running' (running apps + displays). 'all' includes installed apps.",
    }),
  ),
  query: Schema.optional(
    Schema.String.annotate({ description: "Filter apps or windows by name." }),
  ),
});
export type RemoteSurfaceToolListInput = typeof RemoteSurfaceToolListInput.Type;

export const RemoteSurfaceToolListResult = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  hostPlatform: ExecutionEnvironmentPlatformOs,
  permissions: RemoteSurfacePermissionState,
  apps: Schema.Array(
    Schema.Struct({
      appId: Schema.String,
      name: Schema.String,
      running: Schema.Boolean,
      windowCount: NonNegativeInt,
    }),
  ),
  displays: Schema.Array(RemoteSurfaceDisplaySummary),
  openSessions: Schema.Array(
    Schema.Struct({
      sessionId: RemoteSurfaceSessionId,
      title: Schema.String,
      targetEnvironmentId: EnvironmentId,
      status: RemoteSurfaceSessionStatus,
    }),
  ),
});
export type RemoteSurfaceToolListResult = typeof RemoteSurfaceToolListResult.Type;

export const RemoteSurfaceToolOpenInput = Schema.Struct({
  environmentId: Schema.optional(
    Schema.String.annotate({
      description: "Target machine id or label. Omit for this machine.",
    }),
  ),
  app: Schema.optional(
    Schema.String.annotate({
      description: "App name or bundle id (e.g. 'WeChat' or 'com.tencent.xinWeChat').",
    }),
  ),
  windowId: Schema.optional(
    Schema.String.annotate({ description: "Specific windowId to project." }),
  ),
  displayId: Schema.optional(
    Schema.String.annotate({ description: "Display id ('main' or id from `remote_app_list`)." }),
  ),
  presentation: Schema.optional(
    RemoteSurfacePresentationHint.annotate({
      description: "'panel' (default, beside chat) or 'window' (pop-out desktop window).",
    }),
  ),
  launchIfNeeded: Schema.optional(
    Schema.Boolean.annotate({ description: "Launch the app if not running. Default true." }),
  ),
});
export type RemoteSurfaceToolOpenInput = typeof RemoteSurfaceToolOpenInput.Type;

export const RemoteSurfaceToolOpenResult = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  targetEnvironmentId: EnvironmentId,
  targetEnvironmentLabel: Schema.String,
  title: Schema.String,
  status: RemoteSurfaceSessionStatus,
  viewOnly: Schema.Boolean,
  windows: Schema.Array(
    Schema.Struct({
      windowId: Schema.String,
      title: Schema.String,
      role: RemoteSurfaceWindowRole,
    }),
  ),
  note: Schema.String,
});
export type RemoteSurfaceToolOpenResult = typeof RemoteSurfaceToolOpenResult.Type;

export const RemoteSurfaceToolInspectInput = Schema.Struct({
  sessionId: Schema.optional(
    RemoteSurfaceSessionId.annotate({
      description: "Open surface sessionId. Omit for the latest surface in this thread.",
    }),
  ),
  includeAccessibility: Schema.optional(
    Schema.Boolean.annotate({ description: "Include @eN accessibility tree. Default true." }),
  ),
});
export type RemoteSurfaceToolInspectInput = typeof RemoteSurfaceToolInspectInput.Type;

export const RemoteSurfaceToolInspectResult = Schema.Struct({
  sessionId: RemoteSurfaceSessionId,
  title: Schema.String,
  targetEnvironmentId: EnvironmentId,
  targetEnvironmentLabel: Schema.String,
  screenshot: Schema.Struct({
    mimeType: Schema.Literal("image/png"),
    data: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
  }),
  accessibility: Schema.optionalKey(
    Schema.Struct({
      windowTitle: Schema.String,
      truncated: Schema.Boolean,
      nodes: Schema.Array(RemoteSurfaceAxNode),
    }),
  ),
});
export type RemoteSurfaceToolInspectResult = typeof RemoteSurfaceToolInspectResult.Type;

export const RemoteSurfaceToolActInput = Schema.Struct({
  sessionId: Schema.optional(
    RemoteSurfaceSessionId.annotate({
      description: "Open surface sessionId. Omit for the latest surface in this thread.",
    }),
  ),
  action: Schema.Literals(["press", "focus", "click", "scroll", "type", "key"]),
  elementId: Schema.optional(
    Schema.String.annotate({ description: "Accessibility @eN id for 'press' or 'focus'." }),
  ),
  u: Schema.optional(
    Schema.Number.annotate({ description: "Normalized X (0..1) for click/scroll." }),
  ),
  v: Schema.optional(
    Schema.Number.annotate({ description: "Normalized Y (0..1) for click/scroll." }),
  ),
  button: Schema.optional(RemoteSurfacePointerButton),
  clickCount: Schema.optional(Schema.Int),
  deltaX: Schema.optional(Schema.Number),
  deltaY: Schema.optional(Schema.Number),
  text: Schema.optional(Schema.String.annotate({ description: "Text to commit for 'type'." })),
  key: Schema.optional(
    Schema.String.annotate({ description: "Key name for 'key' (e.g. 'Enter', 'Escape', 'c')." }),
  ),
  modifiers: Schema.optional(Schema.Array(RemoteSurfaceKeyModifier)),
});
export type RemoteSurfaceToolActInput = typeof RemoteSurfaceToolActInput.Type;

export const RemoteSurfaceToolCloseInput = Schema.Struct({
  sessionId: Schema.optional(
    RemoteSurfaceSessionId.annotate({
      description: "Surface sessionId to close. Omit to close all surfaces in this thread.",
    }),
  ),
});
export type RemoteSurfaceToolCloseInput = typeof RemoteSurfaceToolCloseInput.Type;

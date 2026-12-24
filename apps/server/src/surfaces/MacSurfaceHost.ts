// @effect-diagnostics nodeBuiltinImport:off globalTimers:off -- Native helper build and child supervision use Node child_process and crypto hashes on the host OS.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import * as HostProcess from "@renaissancemind/shared/HostProcess";

import {
  type ExecutionEnvironmentPlatformOs,
  type RemoteSurfaceAction,
  type RemoteSurfaceAppSummary,
  type RemoteSurfaceAxNode,
  RemoteSurfaceControlConflictError,
  type RemoteSurfaceDisplaySummary,
  type RemoteSurfaceInputMode,
  type RemoteSurfacePermissionKind,
  type RemoteSurfacePermissionState,
  type RemoteSurfaceTarget,
  RemoteSurfaceUnavailableError,
  type RemoteSurfaceWebRtcCodec,
  type RemoteSurfaceWindowSummary,
} from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as ServerConfig from "../config.ts";

const isUnavailableError = Schema.is(RemoteSurfaceUnavailableError);

export interface SurfaceHostCatalogData {
  readonly permissions: RemoteSurfacePermissionState;
  readonly apps: ReadonlyArray<RemoteSurfaceAppSummary>;
  readonly windows: ReadonlyArray<RemoteSurfaceWindowSummary>;
  readonly displays: ReadonlyArray<RemoteSurfaceDisplaySummary>;
}

export interface SurfaceHostSnapshotData {
  readonly width: number;
  readonly height: number;
  readonly pngBase64: string | null;
  readonly windowTitle: string;
  readonly truncated: boolean;
  readonly nodes: ReadonlyArray<RemoteSurfaceAxNode>;
}

export interface SurfaceHostEndpoint {
  readonly httpOrigin: string;
  readonly wsOrigin: string;
  readonly token: string;
}

export interface SurfaceHostRtcCapabilities {
  readonly supported: boolean;
  readonly codecs: ReadonlyArray<RemoteSurfaceWebRtcCodec>;
  readonly tailscaleIps: ReadonlyArray<string>;
  readonly lanIps: ReadonlyArray<string>;
  readonly candidateIps: ReadonlyArray<string>;
  readonly supportedFrameRates: ReadonlyArray<number>;
}

export interface SurfaceHostWebRtcOfferResponse {
  readonly rtcSessionId: string;
  readonly answerSdp: string;
  readonly codec: RemoteSurfaceWebRtcCodec;
  readonly fps: number;
  readonly candidateIps: ReadonlyArray<string>;
  readonly tailscaleIps: ReadonlyArray<string>;
  readonly udpPort: number;
}

export class SurfaceHost extends Context.Service<
  SurfaceHost,
  {
    readonly hostPlatform: ExecutionEnvironmentPlatformOs;
    readonly supported: boolean;
    readonly unavailableReason: string | undefined;
    readonly permissions: Effect.Effect<
      RemoteSurfacePermissionState,
      RemoteSurfaceUnavailableError
    >;
    readonly requestPermission: (
      permission: RemoteSurfacePermissionKind,
    ) => Effect.Effect<void, RemoteSurfaceUnavailableError>;
    readonly catalog: (options?: {
      readonly query?: string | undefined;
      readonly includeInstalled?: boolean | undefined;
      readonly includeIcons?: boolean | undefined;
    }) => Effect.Effect<SurfaceHostCatalogData, RemoteSurfaceUnavailableError>;
    readonly launchApp: (
      appIdOrName: string,
    ) => Effect.Effect<
      { readonly appId: string; readonly name: string },
      RemoteSurfaceUnavailableError
    >;
    readonly snapshot: (input: {
      readonly target: RemoteSurfaceTarget;
      readonly activeWindowId?: string | null | undefined;
      readonly includeImage: boolean;
      readonly includeAccessibility: boolean;
    }) => Effect.Effect<SurfaceHostSnapshotData, RemoteSurfaceUnavailableError>;
    readonly act: (input: {
      readonly target: RemoteSurfaceTarget;
      readonly activeWindowId?: string | null | undefined;
      readonly inputMode: RemoteSurfaceInputMode;
      readonly action: RemoteSurfaceAction;
    }) => Effect.Effect<
      { readonly ok: boolean; readonly appliedMode: "ax" | "hid" | "directed" },
      RemoteSurfaceUnavailableError | RemoteSurfaceControlConflictError
    >;
    readonly writeClipboard: (input: {
      readonly target: RemoteSurfaceTarget;
      readonly activeWindowId?: string | null | undefined;
      readonly inputMode: RemoteSurfaceInputMode;
      readonly text?: string | undefined;
      readonly pngBase64?: string | undefined;
      readonly filePaths?: ReadonlyArray<string> | undefined;
      readonly triggerPaste: boolean;
    }) => Effect.Effect<boolean, RemoteSurfaceUnavailableError>;
    readonly rtcCapabilities: Effect.Effect<
      SurfaceHostRtcCapabilities,
      RemoteSurfaceUnavailableError
    >;
    readonly negotiateWebRtc: (input: {
      readonly target: RemoteSurfaceTarget;
      readonly activeWindowId?: string | null | undefined;
      readonly inputMode: RemoteSurfaceInputMode;
      readonly offerSdp: string;
      readonly fps?: number | undefined;
      readonly preferredCodec?: RemoteSurfaceWebRtcCodec | undefined;
      readonly maxBitrateMbps?: number | undefined;
      readonly includeLoopback?: boolean | undefined;
    }) => Effect.Effect<SurfaceHostWebRtcOfferResponse, RemoteSurfaceUnavailableError>;
    readonly closeWebRtcSession: (
      rtcSessionId: string,
    ) => Effect.Effect<void, RemoteSurfaceUnavailableError>;
    readonly stopAllStreams: Effect.Effect<void>;
    readonly endpoint: Effect.Effect<SurfaceHostEndpoint, RemoteSurfaceUnavailableError>;
  }
>()("bottega/surfaces/MacSurfaceHost/SurfaceHost") {}

const SWIFT_SOURCE_FILES = [
  "Models.swift",
  "Encoder.swift",
  "Catalog.swift",
  "CaptureSession.swift",
  "InputBridge.swift",
  "WebRtcEngine.swift",
  "Server.swift",
  "main.swift",
] as const;

const TAILRTC_TRACKED_FILES = [
  "build.sh",
  "tailrtc/include/tailrtc.h",
  "tailrtc/third_party/mbedtls_tailrtc_config.h",
  "tailrtc/src/apple_alt.c",
  "tailrtc/src/bwe.c",
  "tailrtc/src/crypto/ecp_p256_alt.c",
  "tailrtc/src/dtls.c",
  "tailrtc/src/ice_stun.c",
  "tailrtc/src/rtp_rtcp.c",
  "tailrtc/src/sctp.c",
  "tailrtc/src/sctp_data.c",
  "tailrtc/src/sdp.c",
  "tailrtc/src/sdp_answer.c",
  "tailrtc/src/slab.c",
  "tailrtc/src/srtp_wrap.c",
  "tailrtc/src/tailrtc.c",
  "tailrtc/src/tailrtc_crypto.c",
  "tailrtc/src/tailrtc_internal.h",
  "tailrtc/src/tailrtc_media.c",
  "tailrtc/src/tailrtc_platform.h",
  "tailrtc/src/tailrtc_send.c",
  "tailrtc/src/tailrtc_transport.c",
] as const;

const HELPER_BUNDLE_ID = "com.bottega.surface-host";
const HELPER_APP_NAME = "Bottega Surface Host.app";
const HELPER_BIN_NAME = "BottegaSurfaceHost";

const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>${HELPER_BUNDLE_ID}</string>
  <key>CFBundleName</key>
  <string>Bottega Surface Host</string>
  <key>CFBundleDisplayName</key>
  <string>Bottega Surface Host</string>
  <key>CFBundleExecutable</key>
  <string>${HELPER_BIN_NAME}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;

function resolveNativeSourceDir(): string | null {
  const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
  const candidates = [
    NodePath.resolve(here, "../../native/surface-host-macos"),
    NodePath.resolve(here, "../native/surface-host-macos"),
    NodePath.resolve(process.cwd(), "apps/server/native/surface-host-macos"),
  ];
  for (const dir of candidates) {
    if (NodeFS.existsSync(NodePath.join(dir, "main.swift"))) {
      return dir;
    }
  }
  return null;
}

function resolvePrebuiltBinary(): string | null {
  const envBin = process.env.BOTTEGA_SURFACE_HOST_BIN?.trim();
  if (envBin && NodeFS.existsSync(envBin)) return envBin;
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    const candidates = [
      NodePath.join(
        resourcesPath,
        "surface-host-macos",
        HELPER_APP_NAME,
        "Contents",
        "MacOS",
        HELPER_BIN_NAME,
      ),
      NodePath.join(resourcesPath, HELPER_APP_NAME, "Contents", "MacOS", HELPER_BIN_NAME),
    ];
    for (const packaged of candidates) {
      if (NodeFS.existsSync(packaged)) return packaged;
    }
  }
  return null;
}

async function ensureCompiledMacHelper(stateDir: string): Promise<string> {
  const prebuilt = resolvePrebuiltBinary();
  if (prebuilt) return prebuilt;

  const sourceDir = resolveNativeSourceDir();
  if (!sourceDir) {
    throw new Error("Native macOS surface host sources were not found.");
  }

  const hash = NodeCrypto.createHash("sha256");
  hash.update(INFO_PLIST);
  for (const name of [...SWIFT_SOURCE_FILES, ...TAILRTC_TRACKED_FILES]) {
    const full = NodePath.join(sourceDir, name);
    hash.update(name);
    hash.update(await NodeFS.promises.readFile(full));
  }
  const digest = hash.digest("hex").slice(0, 16);

  const installRoot = NodePath.join(stateDir, "tools", "surface-host-macos", "current");
  const cacheDir = NodePath.join(stateDir, "tools", "surface-host-macos", "cache");
  const appDir = NodePath.join(installRoot, HELPER_APP_NAME);
  const contentsDir = NodePath.join(appDir, "Contents");
  const macosDir = NodePath.join(contentsDir, "MacOS");
  const binaryPath = NodePath.join(macosDir, HELPER_BIN_NAME);
  const sentinelPath = NodePath.join(installRoot, ".source-digest");

  try {
    const existingDigest = (await NodeFS.promises.readFile(sentinelPath, "utf8")).trim();
    if (existingDigest === digest && NodeFS.existsSync(binaryPath)) {
      return binaryPath;
    }
  } catch {}

  await NodeFS.promises.mkdir(installRoot, { recursive: true });
  await NodeFS.promises.mkdir(cacheDir, { recursive: true });
  const buildScript = NodePath.join(sourceDir, "build.sh");

  await new Promise<void>((resolve, reject) => {
    const proc = NodeChildProcess.spawn(
      "bash",
      [buildScript, "--out-app", appDir, "--cache-dir", cacheDir],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    proc.on("error", (err) =>
      reject(new Error(`Surface host build could not run: ${err.message}`)),
    );
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else
        reject(new Error(`Surface host build exited with code ${code}: ${stderr.slice(0, 800)}`));
    });
  });

  await NodeFS.promises.writeFile(sentinelPath, digest, "utf8");
  return binaryPath;
}

interface RunningHelper {
  readonly port: number;
  readonly helperPid: number | null;
  readonly token: string;
  readonly child: NodeChildProcess.ChildProcess;
}

function resolveAppBundleFromBinary(binaryPath: string): string | null {
  const macosDir = NodePath.dirname(binaryPath);
  const contentsDir = NodePath.dirname(macosDir);
  const appDir = NodePath.dirname(contentsDir);
  if (
    NodePath.basename(macosDir) === "MacOS" &&
    NodePath.basename(contentsDir) === "Contents" &&
    appDir.endsWith(".app")
  ) {
    return appDir;
  }
  return null;
}

function parseReadyLine(
  output: string,
): { readonly port: number; readonly pid: number | null } | null {
  const match = /BOTTEGA_SURFACE_HOST_READY port=(\d+)(?: pid=(\d+))?/.exec(output);
  if (!match?.[1]) return null;
  return {
    port: Number(match[1]),
    pid: match[2] ? Number(match[2]) : null,
  };
}

async function spawnDirectHelper(binaryPath: string, token: string): Promise<RunningHelper> {
  const child = NodeChildProcess.spawn(binaryPath, [], {
    env: {
      ...process.env,
      BOTTEGA_SURFACE_HOST_TOKEN: token,
      BOTTEGA_SURFACE_HOST_PORT: "0",
      BOTTEGA_SURFACE_PARENT_PID: String(process.pid),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const ready = await new Promise<{ readonly port: number; readonly pid: number | null }>(
    (resolve, reject) => {
      let stderr = "";
      let stdoutBuf = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error(`Surface host helper timed out during startup. ${stderr}`));
      }, 15_000);

      child.stdout?.on("data", (chunk: Buffer) => {
        stdoutBuf += chunk.toString("utf8");
        const parsed = parseReadyLine(stdoutBuf);
        if (parsed) {
          clearTimeout(timer);
          resolve(parsed);
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Surface host exited early (code ${code}): ${stderr}`));
      });
    },
  );

  return {
    port: ready.port,
    helperPid: ready.pid ?? child.pid ?? null,
    token,
    child,
  };
}

// LaunchServices attributes macOS TCC Screen Recording and Accessibility prompts to
// Bottega Surface Host.app itself even when the Bottega server runs under sshd or a terminal.
async function spawnLaunchServicesHelper(
  appDir: string,
  stateDir: string,
  token: string,
): Promise<RunningHelper> {
  const runDir = NodePath.join(stateDir, "tools", "surface-host-macos", "run");
  await NodeFS.promises.mkdir(runDir, { recursive: true });
  const nonce = NodeCrypto.randomBytes(6).toString("hex");
  const outPath = NodePath.join(runDir, `ready-${nonce}.out`);
  const errPath = NodePath.join(runDir, `ready-${nonce}.err`);
  await NodeFS.promises.writeFile(outPath, "", "utf8");
  await NodeFS.promises.writeFile(errPath, "", "utf8");

  const cleanupFiles = () => {
    void NodeFS.promises.unlink(outPath).catch(() => undefined);
    void NodeFS.promises.unlink(errPath).catch(() => undefined);
  };

  const child = NodeChildProcess.spawn(
    "/usr/bin/open",
    [
      "-n",
      "-g",
      "-W",
      "--stdout",
      outPath,
      "--stderr",
      errPath,
      "--env",
      `BOTTEGA_SURFACE_HOST_TOKEN=${token}`,
      "--env",
      "BOTTEGA_SURFACE_HOST_PORT=0",
      "--env",
      `BOTTEGA_SURFACE_PARENT_PID=${String(process.pid)}`,
      "-a",
      appDir,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  try {
    const ready = await new Promise<{ readonly port: number; readonly pid: number | null }>(
      (resolve, reject) => {
        let openStderr = "";
        let settled = false;

        const finish = (
          fn: () => void,
          timer: ReturnType<typeof setTimeout>,
          poller: ReturnType<typeof setInterval>,
        ) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearInterval(poller);
          fn();
        };

        const poller = setInterval(() => {
          void NodeFS.promises
            .readFile(outPath, "utf8")
            .then((text) => {
              const parsed = parseReadyLine(text);
              if (parsed) {
                finish(() => resolve(parsed), timer, poller);
              }
            })
            .catch(() => undefined);
        }, 60);

        const timer = setTimeout(() => {
          finish(
            () => {
              child.kill("SIGKILL");
              reject(new Error(`LaunchServices surface host timed out. ${openStderr}`));
            },
            timer,
            poller,
          );
        }, 15_000);

        child.stderr?.on("data", (chunk: Buffer) => {
          openStderr += chunk.toString("utf8");
        });
        child.once("error", (err) => {
          finish(() => reject(err), timer, poller);
        });
        child.once("exit", (code) => {
          void NodeFS.promises
            .readFile(errPath, "utf8")
            .catch(() => "")
            .then((helperErr) => {
              finish(
                () =>
                  reject(
                    new Error(
                      `LaunchServices open exited early (code ${code}): ${openStderr} ${helperErr}`.trim(),
                    ),
                  ),
                timer,
                poller,
              );
            });
        });
      },
    );

    cleanupFiles();
    child.once("exit", cleanupFiles);
    return {
      port: ready.port,
      helperPid: ready.pid,
      token,
      child,
    };
  } catch (err) {
    cleanupFiles();
    throw err;
  }
}

function targetQueryParams(
  target: RemoteSurfaceTarget,
  activeWindowId?: string | null | undefined,
): { readonly kind: string; readonly id: string } {
  if (activeWindowId && target.kind === "app") {
    return { kind: "window", id: activeWindowId };
  }
  switch (target.kind) {
    case "app":
      return { kind: "app", id: target.appId };
    case "window":
      return { kind: "window", id: target.windowId };
    case "display":
      return { kind: "display", id: target.displayId };
  }
}

function detectPlatformOs(platform: string): ExecutionEnvironmentPlatformOs {
  if (platform === "darwin") return "darwin";
  if (platform === "win32") return "windows";
  if (platform === "linux") return "linux";
  return "unknown";
}

const DEFAULT_UNAVAILABLE_PERMISSIONS: RemoteSurfacePermissionState = {
  screenRecording: "unknown",
  accessibility: "unknown",
  guiSessionAvailable: false,
};

export const layer = Layer.effect(
  SurfaceHost,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const http = yield* HttpClient.HttpClient;
    const hostPlatform = detectPlatformOs(yield* HostProcess.Platform);
    const supported = hostPlatform === "darwin";
    const unavailableReason = supported
      ? undefined
      : "Remote app and screen hosting is currently implemented for macOS 14+ hosts.";

    let running: RunningHelper | null = null;
    let starting: Promise<RunningHelper> | null = null;
    let shuttingDown = false;
    let pendingScreenPermissionWatchUntil = 0;
    let lastRespawnCheckAt = 0;

    const stopChild = () => {
      const current = running;
      running = null;
      starting = null;
      if (current) {
        if (current.helperPid !== null && current.helperPid > 0) {
          try {
            process.kill(current.helperPid, "SIGTERM");
          } catch {}
        }
        if (!current.child.killed) {
          current.child.kill("SIGTERM");
        }
      }
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        shuttingDown = true;
        stopChild();
      }),
    );

    const ensureRunning = async (): Promise<RunningHelper> => {
      if (!supported) {
        throw new RemoteSurfaceUnavailableError({
          reason: unavailableReason ?? "Remote surfaces are unsupported on this host.",
        });
      }
      if (shuttingDown) {
        throw new RemoteSurfaceUnavailableError({ reason: "Surface host is shutting down." });
      }
      if (running && running.child.exitCode === null && !running.child.killed) {
        return running;
      }
      if (starting) return starting;

      const promise = (async () => {
        const binaryPath = await ensureCompiledMacHelper(config.stateDir);
        const token = NodeCrypto.randomBytes(32).toString("hex");
        const appBundlePath = resolveAppBundleFromBinary(binaryPath);
        const started = appBundlePath
          ? await spawnLaunchServicesHelper(appBundlePath, config.stateDir, token).catch(() =>
              spawnDirectHelper(binaryPath, token),
            )
          : await spawnDirectHelper(binaryPath, token);

        started.child.once("exit", () => {
          if (running === started) running = null;
        });
        running = started;
        return started;
      })();

      starting = promise;
      try {
        return await promise;
      } finally {
        if (starting === promise) starting = null;
      }
    };

    const wrapPromise = <T>(operation: string, fn: () => Promise<T>) =>
      Effect.tryPromise({
        try: fn,
        catch: (cause) =>
          isUnavailableError(cause)
            ? cause
            : new RemoteSurfaceUnavailableError({
                reason: `${operation} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
                cause,
              }),
      });

    const callJson = Effect.fn("MacSurfaceHost.callJson")(function* <T>(
      operation: string,
      path: string,
      init?: { readonly method?: "GET" | "POST" | "DELETE"; readonly body?: unknown },
    ): Effect.fn.Return<T, RemoteSurfaceUnavailableError> {
      const helper = yield* wrapPromise(operation, () => ensureRunning());
      const url = `http://127.0.0.1:${helper.port}${path}`;
      const baseReq = (
        init?.method === "POST"
          ? HttpClientRequest.post(url)
          : init?.method === "DELETE"
            ? HttpClientRequest.delete(url)
            : HttpClientRequest.get(url)
      ).pipe(HttpClientRequest.bearerToken(helper.token));
      const req =
        init?.body !== undefined
          ? yield* HttpClientRequest.bodyJson(baseReq, init.body).pipe(
              Effect.mapError(
                (cause) =>
                  new RemoteSurfaceUnavailableError({
                    reason: `${operation} body serialization failed.`,
                    cause,
                  }),
              ),
            )
          : baseReq;
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const response = yield* http.execute(req).pipe(
            Effect.mapError(
              (cause) =>
                new RemoteSurfaceUnavailableError({
                  reason: `${operation} request failed: ${cause.message}`,
                  cause,
                }),
            ),
          );
          if (response.status < 200 || response.status >= 300) {
            const text = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
            return yield* new RemoteSurfaceUnavailableError({
              reason: `Surface host HTTP ${response.status}: ${text}`,
            });
          }
          const data = yield* response.json.pipe(
            Effect.mapError(
              (cause) =>
                new RemoteSurfaceUnavailableError({
                  reason: `${operation} returned invalid JSON.`,
                  cause,
                }),
            ),
          );
          return data as T;
        }),
      );
    });

    // SkyLight caches CGPreflightScreenCaptureAccess() == false for the lifetime of a process;
    // respawning the idle helper picks up newly granted Screen Recording toggles without restarting Bottega.
    const maybeRefreshScreenPermissionProcess = Effect.fn(
      "MacSurfaceHost.maybeRefreshScreenPermissionProcess",
    )(function* <T extends { readonly screenRecording: string }>(
      current: T,
      refetch: Effect.Effect<T, RemoteSurfaceUnavailableError>,
    ): Effect.fn.Return<T, RemoteSurfaceUnavailableError> {
      if (current.screenRecording === "granted") {
        pendingScreenPermissionWatchUntil = 0;
        return current;
      }
      const now = yield* Clock.currentTimeMillis;
      if (now >= pendingScreenPermissionWatchUntil || now - lastRespawnCheckAt < 4_000) {
        return current;
      }
      lastRespawnCheckAt = now;
      stopChild();
      const refreshed = yield* refetch;
      if (refreshed.screenRecording === "granted") {
        pendingScreenPermissionWatchUntil = 0;
      }
      return refreshed;
    });

    return SurfaceHost.of({
      hostPlatform,
      supported,
      unavailableReason,
      permissions: supported
        ? Effect.gen(function* () {
            const first = yield* callJson<RemoteSurfacePermissionState>(
              "Reading surface permissions",
              "/health",
            );
            return yield* maybeRefreshScreenPermissionProcess(
              first,
              callJson<RemoteSurfacePermissionState>("Reading surface permissions", "/health"),
            );
          })
        : Effect.succeed(DEFAULT_UNAVAILABLE_PERMISSIONS),
      requestPermission: Effect.fn("SurfaceHost.requestPermission")(function* (permission) {
        if (permission === "screen-recording") {
          pendingScreenPermissionWatchUntil = (yield* Clock.currentTimeMillis) + 10 * 60_000;
        }
        yield* callJson("Requesting macOS permission", "/permissions/request", {
          method: "POST",
          body: { permission },
        });
      }),
      catalog: Effect.fn("SurfaceHost.catalog")(function* (options) {
        const params = new URLSearchParams();
        if (options?.query) params.set("query", options.query);
        if (options?.includeInstalled) params.set("includeInstalled", "1");
        if (options?.includeIcons === false) params.set("includeIcons", "0");
        const suffix = params.size > 0 ? `?${params.toString()}` : "";
        const fetchCatalog = callJson<SurfaceHostCatalogData>(
          "Listing host apps and displays",
          `/catalog${suffix}`,
        );
        const first = yield* fetchCatalog;
        if (first.permissions.screenRecording === "granted") {
          pendingScreenPermissionWatchUntil = 0;
          return first;
        }
        const now = yield* Clock.currentTimeMillis;
        if (now < pendingScreenPermissionWatchUntil && now - lastRespawnCheckAt >= 4_000) {
          lastRespawnCheckAt = now;
          stopChild();
          return yield* fetchCatalog;
        }
        return first;
      }),
      launchApp: Effect.fn("SurfaceHost.launchApp")((appIdOrName) =>
        callJson<{ readonly appId: string; readonly name: string }>(
          "Launching application",
          "/apps/launch",
          {
            method: "POST",
            body: { appId: appIdOrName },
          },
        ),
      ),
      snapshot: Effect.fn("SurfaceHost.snapshot")((input) => {
        const resolved = targetQueryParams(input.target, input.activeWindowId);
        const params = new URLSearchParams({
          kind: resolved.kind,
          id: resolved.id,
          includeImage: input.includeImage ? "1" : "0",
          includeAx: input.includeAccessibility ? "1" : "0",
        });
        return callJson<SurfaceHostSnapshotData>(
          "Capturing surface snapshot",
          `/snapshot?${params.toString()}`,
        );
      }),
      act: Effect.fn("SurfaceHost.act")(function* (input) {
        const resolved = targetQueryParams(input.target, input.activeWindowId);
        return yield* callJson<{
          readonly ok: boolean;
          readonly appliedMode: "ax" | "hid" | "directed";
        }>("Performing surface action", "/act", {
          method: "POST",
          body: {
            ...input.action,
            targetKind: resolved.kind,
            targetId: resolved.id,
            inputMode: input.inputMode,
          },
        }).pipe(
          Effect.mapError((err) =>
            err.reason.includes("HTTP 409") || err.reason.includes("human_active")
              ? new RemoteSurfaceControlConflictError({
                  reason:
                    "A human user is actively interacting with this surface. Wait for them to release control before acting.",
                })
              : err,
          ),
        );
      }),
      writeClipboard: Effect.fn("SurfaceHost.writeClipboard")((input) => {
        const resolved = targetQueryParams(input.target, input.activeWindowId);
        return callJson<{ readonly ok: boolean }>("Writing surface clipboard", "/clipboard", {
          method: "POST",
          body: {
            targetKind: resolved.kind,
            targetId: resolved.id,
            inputMode: input.inputMode,
            text: input.text,
            pngBase64: input.pngBase64,
            filePaths: input.filePaths,
            triggerPaste: input.triggerPaste,
          },
        }).pipe(Effect.map((result) => result.ok === true));
      }),
      rtcCapabilities: callJson<SurfaceHostRtcCapabilities>(
        "Reading WebRTC capabilities",
        "/rtc/capabilities",
      ),
      negotiateWebRtc: Effect.fn("SurfaceHost.negotiateWebRtc")(function* (input) {
        const resolved = targetQueryParams(input.target, input.activeWindowId);
        const caps = yield* callJson<SurfaceHostRtcCapabilities>(
          "Reading WebRTC capabilities",
          "/rtc/capabilities",
        ).pipe(
          Effect.orElseSucceed((): SurfaceHostRtcCapabilities => ({
            supported: true,
            codecs: ["H264"],
            tailscaleIps: [],
            lanIps: [],
            candidateIps: [],
            supportedFrameRates: [30, 60],
          })),
        );
        const accepted = yield* callJson<{
          readonly rtcSessionId: string;
          readonly answerSdp: string;
          readonly codec: RemoteSurfaceWebRtcCodec;
          readonly fps: number;
          readonly candidateIps: ReadonlyArray<string>;
          readonly udpPort: number;
        }>("Negotiating WebRTC offer", "/rtc/offer", {
          method: "POST",
          body: {
            sdp: input.offerSdp,
            targetKind: resolved.kind,
            targetId: resolved.id,
            inputMode: input.inputMode,
            ...(input.fps !== undefined ? { fps: input.fps } : {}),
            ...(input.preferredCodec !== undefined ? { preferredCodec: input.preferredCodec } : {}),
            ...(input.maxBitrateMbps !== undefined ? { maxBitrateMbps: input.maxBitrateMbps } : {}),
            ...(input.includeLoopback !== undefined
              ? { includeLoopback: input.includeLoopback }
              : {}),
          },
        });
        return {
          ...accepted,
          tailscaleIps: caps.tailscaleIps,
        };
      }),
      closeWebRtcSession: Effect.fn("SurfaceHost.closeWebRtcSession")((rtcSessionId) =>
        callJson("Closing WebRTC session", `/rtc/sessions/${encodeURIComponent(rtcSessionId)}`, {
          method: "DELETE",
        }).pipe(Effect.asVoid),
      ),
      stopAllStreams: Effect.suspend(() =>
        running
          ? callJson("Stopping streams", "/stop-all", { method: "POST" }).pipe(Effect.ignore)
          : Effect.void,
      ),
      endpoint: wrapPromise("Resolving surface host endpoint", async () => {
        const helper = await ensureRunning();
        return {
          httpOrigin: `http://127.0.0.1:${helper.port}`,
          wsOrigin: `ws://127.0.0.1:${helper.port}`,
          token: helper.token,
        };
      }),
    });
  }),
);

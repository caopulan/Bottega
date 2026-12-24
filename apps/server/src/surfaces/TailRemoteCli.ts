// @effect-diagnostics nodeBuiltinImport:off -- External TailRemote binary discovery and CLI invocation use Node fs, os, path, and child_process.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  type ExecutionEnvironmentPlatformOs,
  RemoteSurfaceUnavailableError,
  type RemoteSurfaceTailRemoteAction,
  type RemoteSurfaceTailRemoteCommandResult,
  type RemoteSurfaceTailRemoteDisplay,
  type RemoteSurfaceTailRemotePeer,
  type RemoteSurfaceTailRemoteStatus,
} from "@renaissancemind/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest } from "effect/http";

const TAILREMOTE_LOCAL_ORIGIN = "http://127.0.0.1:17581";

function candidateBinaryPaths(platform: ExecutionEnvironmentPlatformOs): ReadonlyArray<string> {
  const home = NodeOS.homedir();
  const envBin = process.env.BOTTEGA_TAILREMOTE_BIN?.trim();
  const list: string[] = [];
  if (envBin) list.push(envBin);

  if (platform === "darwin") {
    list.push(
      "/Applications/TailRemote.app/Contents/MacOS/TailRemote",
      NodePath.join(home, "Applications", "TailRemote.app", "Contents", "MacOS", "TailRemote"),
      "/opt/homebrew/bin/tailremote",
      "/usr/local/bin/tailremote",
      NodePath.join(home, ".local", "bin", "tailremote"),
    );
  } else if (platform === "windows") {
    const localAppData = process.env.LOCALAPPDATA;
    const programFiles = process.env.ProgramFiles;
    if (localAppData) {
      list.push(NodePath.join(localAppData, "Programs", "TailRemote", "TailRemote.exe"));
    }
    if (programFiles) {
      list.push(NodePath.join(programFiles, "TailRemote", "TailRemote.exe"));
    }
  } else {
    list.push(
      "/usr/bin/tailremote",
      "/usr/local/bin/tailremote",
      NodePath.join(home, ".local", "bin", "tailremote"),
    );
  }

  const pathDirs = (process.env.PATH ?? "").split(NodePath.delimiter).filter(Boolean);
  const exeName = platform === "windows" ? "TailRemote.exe" : "tailremote";
  for (const dir of pathDirs) {
    list.push(NodePath.join(dir, exeName));
  }
  return list;
}

function findTailRemoteBinary(platform: ExecutionEnvironmentPlatformOs): string | null {
  for (const candidate of candidateBinaryPaths(platform)) {
    try {
      const stat = NodeFS.statSync(candidate);
      if (stat.isFile()) return candidate;
    } catch {}
  }
  return null;
}

function execTailRemoteCli(
  binaryPath: string,
  args: ReadonlyArray<string>,
  timeoutMs = 15_000,
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
  return new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      binaryPath,
      [...args],
      {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error && "killed" in error && error.killed) {
          reject(new Error(`TailRemote command timed out (${args.join(" ")}).`));
          return;
        }
        const code =
          error && typeof (error as { code?: unknown }).code === "number"
            ? ((error as { code: number }).code ?? 1)
            : error
              ? 1
              : 0;
        resolve({
          exitCode: code,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
        });
      },
    );
  });
}

export function parseTailRemoteCliPeers(output: string): RemoteSurfaceTailRemotePeer[] {
  const peers: RemoteSurfaceTailRemotePeer[] = [];
  const linePattern = /^\s*(?:-\s*)?([^\s(][^(]*?)\s*\(([^)]+)\)(?::\s*(https?:\/\/\S+))?\s*$/;
  for (const rawLine of output.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.endsWith(":") || trimmed.startsWith("Status:")) continue;
    const match = linePattern.exec(trimmed);
    if (!match) continue;
    const name = match[1]?.trim() ?? "";
    const metaRaw = match[2]?.trim() ?? "";
    const url = match[3]?.trim();
    if (!name || (!metaRaw.includes("online") && !metaRaw.includes("offline") && !url)) {
      continue;
    }
    const parts = metaRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const online = parts.some((p) => p.toLowerCase() === "online");
    const osPart = parts.find(
      (p) => !/^(online|offline)$/i.test(p) && !/\b(direct|relay:|\d+ms)\b/i.test(p),
    );
    const pathPart = parts.find((p) => /\b(direct|relay:|\d+ms)\b/i.test(p));
    let networkPath: string | undefined;
    let latencyMs: number | undefined;
    if (pathPart) {
      const msMatch = /(\d+)\s*ms\b/i.exec(pathPart);
      if (msMatch) latencyMs = Number(msMatch[1]);
      const cleaned = pathPart.replace(/\b\d+\s*ms\b/i, "").trim();
      if (cleaned) networkPath = cleaned;
    }
    peers.push({
      name,
      ...(osPart ? { os: osPart } : {}),
      online,
      ...(networkPath ? { networkPath } : {}),
      ...(latencyMs !== undefined && Number.isFinite(latencyMs) ? { latencyMs } : {}),
      ...(url ? { url } : {}),
    });
  }
  return peers;
}

function parseDaemonStatusJson(
  payload: Record<string, unknown>,
  peersPayload: unknown,
  binaryPath: string | null,
): RemoteSurfaceTailRemoteStatus {
  const rawDisplays = Array.isArray(payload.displays) ? payload.displays : [];
  const displays: RemoteSurfaceTailRemoteDisplay[] = [];
  for (const item of rawDisplays) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    const id = String(d.id ?? "").trim();
    if (!id) continue;
    const width = Math.max(0, Math.round(Number(d.width ?? 0)));
    const height = Math.max(0, Math.round(Number(d.height ?? 0)));
    const pixelWidth = Math.max(width, Math.round(Number(d.pixelWidth ?? width)));
    displays.push({
      id,
      name: String(d.name ?? `Display ${id}`),
      width,
      height,
      hiDpi: pixelWidth > width,
      isVirtual: d.isVirtual === true,
    });
  }

  const peersMap = new Map<string, RemoteSurfaceTailRemotePeer>();
  const rawPeers = Array.isArray(peersPayload)
    ? peersPayload
    : peersPayload &&
        typeof peersPayload === "object" &&
        Array.isArray((peersPayload as { peers?: unknown }).peers)
      ? ((peersPayload as { peers: unknown[] }).peers ?? [])
      : [];

  for (const entry of rawPeers) {
    if (!entry || typeof entry !== "object") continue;
    const p = entry as Record<string, unknown>;
    const name = String(p.name ?? p.hostName ?? "").trim();
    if (!name) continue;
    const url = typeof p.url === "string" && p.url.trim() ? p.url.trim() : undefined;
    const os = typeof p.os === "string" && p.os.trim() ? p.os.trim() : undefined;
    const networkPath =
      typeof p.networkPath === "string" && p.networkPath.trim() ? p.networkPath.trim() : undefined;
    const latencyMs =
      typeof p.latencyMs === "number" && Number.isFinite(p.latencyMs) && p.latencyMs >= 0
        ? Math.round(p.latencyMs)
        : undefined;
    peersMap.set(name.toLowerCase(), {
      name,
      ...(os ? { os } : {}),
      online: p.available === true || p.online === true,
      ...(networkPath ? { networkPath } : {}),
      ...(latencyMs !== undefined ? { latencyMs } : {}),
      ...(url ? { url } : {}),
    });
  }

  const wakeable = Array.isArray(payload.wakeablePeers) ? payload.wakeablePeers : [];
  for (const item of wakeable) {
    if (!item || typeof item !== "object") continue;
    const w = item as Record<string, unknown>;
    const name = String(w.name ?? "").trim();
    if (!name) continue;
    const mac = typeof w.mac === "string" && w.mac.trim() ? w.mac.trim() : undefined;
    const existing = peersMap.get(name.toLowerCase());
    if (existing) {
      if (mac && !existing.macAddress) {
        peersMap.set(name.toLowerCase(), { ...existing, macAddress: mac });
      }
    } else {
      peersMap.set(name.toLowerCase(), {
        name,
        online: false,
        ...(mac ? { macAddress: mac } : {}),
      });
    }
  }

  const direct =
    payload.direct && typeof payload.direct === "object"
      ? (payload.direct as Record<string, unknown>)
      : null;
  const directEnabled = direct?.enabled === true;
  const directUrls = Array.isArray(direct?.urls) ? direct.urls : [];
  const firstDirectUrl =
    typeof directUrls[0] === "string" && directUrls[0].trim()
      ? directUrls[0].trim()
      : typeof direct?.url === "string" && direct.url.trim()
        ? direct.url.trim()
        : undefined;

  const url =
    typeof payload.url === "string" && payload.url.trim().length > 0
      ? payload.url.trim()
      : undefined;
  const deviceName =
    typeof payload.name === "string" && payload.name.trim().length > 0
      ? payload.name.trim()
      : undefined;
  const networkError =
    typeof payload.networkError === "string" && payload.networkError.trim().length > 0
      ? payload.networkError.trim()
      : undefined;

  return {
    installed: true,
    running: true,
    ...(binaryPath ? { binaryPath } : {}),
    ...(deviceName ? { deviceName } : {}),
    ...(url ? { url } : {}),
    directEnabled,
    ...(firstDirectUrl ? { directUrl: firstDirectUrl } : {}),
    screenRecording: payload.screenRecording === true,
    accessibility: payload.accessibility === true,
    activeConnections: Math.max(0, Math.round(Number(payload.connections ?? 0))),
    displays,
    peers: [...peersMap.values()],
    ...(networkError ? { networkError } : {}),
  };
}

const fetchLocalDaemonJson = (http: HttpClient.HttpClient, path: string, timeoutMs: number) =>
  Effect.scoped(
    http.execute(HttpClientRequest.get(`${TAILREMOTE_LOCAL_ORIGIN}${path}`)).pipe(
      Effect.flatMap((res) =>
        res.status >= 200 && res.status < 300 ? res.json : Effect.succeed(null),
      ),
      Effect.timeoutOption(Duration.millis(timeoutMs)),
      Effect.map((opt) => (opt._tag === "Some" ? opt.value : null)),
      Effect.orElseSucceed(() => null),
    ),
  );

export const readTailRemoteStatus = Effect.fn("TailRemoteCli.readStatus")(function* (
  http: HttpClient.HttpClient,
  platform: ExecutionEnvironmentPlatformOs,
  options?: { readonly includeCliPeerProbeWhenStopped?: boolean },
): Effect.fn.Return<RemoteSurfaceTailRemoteStatus> {
  const binaryPath = findTailRemoteBinary(platform);
  const statusJson = yield* fetchLocalDaemonJson(http, "/api/status", 900);

  if (statusJson && typeof statusJson === "object") {
    const peersJson = yield* fetchLocalDaemonJson(http, "/api/peers", 1_100);
    return parseDaemonStatusJson(statusJson as Record<string, unknown>, peersJson, binaryPath);
  }

  let discoveredPeers: RemoteSurfaceTailRemotePeer[] = [];
  if (binaryPath && options?.includeCliPeerProbeWhenStopped) {
    const cliOut = yield* Effect.tryPromise({
      try: () => execTailRemoteCli(binaryPath, ["status"], 3_500),
      catch: () => null,
    }).pipe(Effect.orElseSucceed(() => null));
    if (cliOut) {
      discoveredPeers = parseTailRemoteCliPeers(`${cliOut.stdout}\n${cliOut.stderr}`);
    }
  }

  return {
    installed: binaryPath !== null,
    running: false,
    ...(binaryPath ? { binaryPath } : {}),
    directEnabled: false,
    screenRecording: false,
    accessibility: false,
    activeConnections: 0,
    displays: [],
    peers: discoveredPeers,
  };
});

export const executeTailRemoteAction = Effect.fn("TailRemoteCli.executeAction")(function* (
  http: HttpClient.HttpClient,
  platform: ExecutionEnvironmentPlatformOs,
  action: RemoteSurfaceTailRemoteAction,
): Effect.fn.Return<RemoteSurfaceTailRemoteCommandResult, RemoteSurfaceUnavailableError> {
  if (action.kind === "status") {
    const status = yield* readTailRemoteStatus(http, platform, {
      includeCliPeerProbeWhenStopped: true,
    });
    return { status };
  }

  const binaryPath = findTailRemoteBinary(platform);
  if (!binaryPath) {
    return yield* new RemoteSurfaceUnavailableError({
      reason:
        "TailRemote is not installed on that machine. Install TailRemote to /Applications (macOS), Program Files (Windows), or /usr/bin/tailremote (Linux).",
    });
  }

  const runCli = (args: ReadonlyArray<string>, timeoutMs = 18_000) =>
    Effect.tryPromise({
      try: () => execTailRemoteCli(binaryPath, args, timeoutMs),
      catch: (cause) =>
        new RemoteSurfaceUnavailableError({
          reason: `TailRemote CLI failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause,
        }),
    });

  let message: string | undefined;

  switch (action.kind) {
    case "start": {
      const res = yield* runCli(
        action.headless === false ? ["start"] : ["start", "--headless"],
        20_000,
      );
      if (res.exitCode !== 0) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: (res.stderr || res.stdout || "Could not start TailRemote host.").trim(),
        });
      }
      message = "TailRemote host started.";
      break;
    }
    case "stop": {
      const res = yield* runCli(["stop"], 10_000);
      message = (res.stdout || "TailRemote host stopped.").trim();
      break;
    }
    case "addVirtualDisplay": {
      const current = yield* readTailRemoteStatus(http, platform);
      if (!current.running) {
        const startRes = yield* runCli(["start", "--headless"], 20_000);
        if (startRes.exitCode !== 0) {
          return yield* new RemoteSurfaceUnavailableError({
            reason: (
              startRes.stderr ||
              startRes.stdout ||
              "TailRemote must be running before adding a virtual display."
            ).trim(),
          });
        }
      }
      const args = [
        "display",
        "add",
        "--width",
        String(action.width),
        "--height",
        String(action.height),
        ...(action.hiDpi !== false ? ["--hidpi"] : []),
      ];
      const res = yield* runCli(args, 12_000);
      if (res.exitCode !== 0) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: (res.stderr || res.stdout || "Could not create virtual display.").trim(),
        });
      }
      message = (res.stdout || `Created ${action.width}×${action.height} virtual display.`).trim();
      break;
    }
    case "removeVirtualDisplay": {
      const res = yield* runCli(["display", "remove"], 10_000);
      if (res.exitCode !== 0) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: (res.stderr || res.stdout || "No active virtual display to remove.").trim(),
        });
      }
      message = "Removed virtual display.";
      break;
    }
    case "wake": {
      const res = yield* runCli(["wake", action.target], 15_000);
      if (res.exitCode !== 0) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: (res.stderr || res.stdout || `Could not wake "${action.target}".`).trim(),
        });
      }
      message = (res.stdout || `Sent Wake-on-LAN to ${action.target}.`).trim();
      break;
    }
    case "setDirect": {
      const args = action.enabled
        ? ["direct", "on", ...(action.port !== undefined ? ["--port", String(action.port)] : [])]
        : ["direct", "off"];
      const res = yield* runCli(args, 10_000);
      if (res.exitCode !== 0) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: (res.stderr || res.stdout || "Could not update Direct Network mode.").trim(),
        });
      }
      message = action.enabled
        ? "Direct LAN/VPN listener enabled."
        : "Direct LAN/VPN listener disabled.";
      break;
    }
  }

  const status = yield* readTailRemoteStatus(http, platform, {
    includeCliPeerProbeWhenStopped: action.kind === "stop",
  });
  return {
    status,
    ...(message ? { message } : {}),
  };
});

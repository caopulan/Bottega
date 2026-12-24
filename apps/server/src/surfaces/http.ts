import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  EnvironmentId,
  MAX_REMOTE_SURFACE_FILE_UPLOAD_BYTES,
  MAX_REMOTE_SURFACE_HOPS,
  PEER_LINK_SURFACE_FILES_ROUTE,
  PEER_LINK_SURFACE_PEERS_ROUTE,
  PEER_LINK_SURFACE_RPC_ROUTE,
  PEER_LINK_SURFACE_STREAM_ROUTE,
  REMOTE_SURFACE_FILES_ROUTE,
  REMOTE_SURFACE_STREAM_ROUTE,
  REMOTE_SURFACE_WEBRTC_ROUTE,
  type RemoteSurfaceError,
  RemoteSurfaceWebRtcOfferInput,
} from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as Socket from "effect/socket/Socket";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { authenticateMediaRequest, failEnvironmentInternal } from "../auth/http.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import { upstreamWebSocketConstructor } from "../device/DeviceHubProxy.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import { requestUrl } from "../requestUrl.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as SurfaceService from "./SurfaceService.ts";

const NO_STORE = { "cache-control": "no-store" } as const;
const ACCESS_RECHECK_INTERVAL = Duration.seconds(30);
const SURFACE_GONE_CLOSE_CODE = 4404;
const SURFACE_FORBIDDEN_CLOSE_CODE = 4403;
const SURFACE_UNAVAILABLE_CLOSE_CODE = 4503;

const textDecoder = new TextDecoder();

const READ_ONLY_CLIENT_EVENTS = new Set(["ack", "requestKeyframe", "ping", "releaseAll"]);
const HUMAN_INPUT_CLIENT_EVENTS = new Set([
  "pointer",
  "wheel",
  "key",
  "commitText",
  "clipboardWrite",
]);

function refusal(status: number, error: string) {
  return HttpServerResponse.jsonUnsafe({ error }, { status, headers: NO_STORE });
}

function withLinkExpiry(
  response: HttpServerResponse.HttpServerResponse,
  linkExpiresAt: DateTime.Utc | undefined,
) {
  return linkExpiresAt === undefined
    ? response
    : HttpServerResponse.setHeader(
        response,
        McpInvocationContext.LINK_EXPIRES_AT_HEADER,
        DateTime.formatIso(linkExpiresAt),
      );
}

function surfaceErrorResponse(error: RemoteSurfaceError) {
  const status =
    error._tag === "RemoteSurfacePermissionDeniedError"
      ? 403
      : error._tag === "RemoteSurfaceNotFoundError"
        ? 404
        : error._tag === "RemoteSurfaceControlConflictError"
          ? 409
          : 503;
  return HttpServerResponse.jsonUnsafe(
    {
      _tag: error._tag,
      reason: error.reason,
      ...(error._tag === "RemoteSurfacePermissionDeniedError"
        ? { permission: error.permission }
        : {}),
      ...(error._tag === "RemoteSurfaceNotFoundError" ? { target: error.target } : {}),
    },
    { status, headers: NO_STORE },
  );
}

function surfaceCloseCode(error: RemoteSurfaceError): number {
  if (error._tag === "RemoteSurfaceNotFoundError") return SURFACE_GONE_CLOSE_CODE;
  if (error._tag === "RemoteSurfacePermissionDeniedError") return SURFACE_FORBIDDEN_CLOSE_CODE;
  return SURFACE_UNAVAILABLE_CLOSE_CODE;
}

function parseHopIds(raw: string | null): ReadonlyArray<EnvironmentId> {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .slice(0, MAX_REMOTE_SURFACE_HOPS)
    .map((part) => EnvironmentId.make(part));
}

function parseClientEventType(chunk: Uint8Array | string): string | null {
  try {
    const raw = typeof chunk === "string" ? chunk : textDecoder.decode(chunk);
    const parsed = JSON.parse(raw) as { readonly type?: unknown } | null;
    return parsed && typeof parsed.type === "string" ? parsed.type : null;
  } catch {
    return null;
  }
}

const readBoundedBody = Effect.fn("SurfaceHttp.readBoundedBody")(function* (
  request: HttpServerRequest.HttpServerRequest,
  maxBytes: number,
) {
  const contentLength = request.headers["content-length"];
  if (contentLength !== undefined) {
    const declared = Number(contentLength);
    if (!Number.isFinite(declared) || declared < 0) {
      return { ok: false as const, status: 400, error: "Invalid Content-Length header." };
    }
    if (declared > maxBytes) {
      return { ok: false as const, status: 413, error: "File exceeds maximum transfer size." };
    }
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let overflow = false;
  yield* Stream.runForEach(request.stream, (chunk) =>
    Effect.sync(() => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        overflow = true;
        return;
      }
      chunks.push(chunk);
    }),
  );
  if (overflow) {
    return { ok: false as const, status: 413, error: "File exceeds maximum transfer size." };
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true as const, bytes: merged };
});

const pumpRawFrames = Effect.fnUntraced(function* (source: Socket.Socket, sink: Socket.Writer) {
  const { pull } = yield* source.reader;
  while (true) {
    yield* sink.writeAll(yield* pull);
  }
});

const pumpViewerInputFrames = Effect.fnUntraced(function* (options: {
  readonly source: Socket.Socket;
  readonly sink: Socket.Writer;
  readonly canOperate: boolean;
  readonly onHumanInput: Effect.Effect<void>;
}) {
  const { pull } = yield* options.source.reader;
  while (true) {
    const batch = yield* pull;
    for (const chunk of batch) {
      const eventType = parseClientEventType(chunk);
      if (eventType === null) continue;
      if (!READ_ONLY_CLIENT_EVENTS.has(eventType)) {
        if (!options.canOperate) continue;
        if (HUMAN_INPUT_CLIENT_EVENTS.has(eventType)) {
          yield* options.onHumanInput;
        }
      }
      yield* options.sink.write(chunk);
    }
  }
});

const admitFullAccessPeerLink = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (request.headers.origin !== undefined) return refusal(403, "origin_not_allowed");
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const settings = yield* ServerSettings.ServerSettingsService;
  const linksEnabled = settings.getSettings.pipe(
    Effect.map((current) => current.linkedEnvironmentsEnabled),
    Effect.orElseSucceed(() => false),
  );
  const verify = auth.authenticateMcpClient(request).pipe(Effect.option);
  const client = yield* verify;
  if (client._tag === "None") return refusal(401, "unauthorized");
  if (!client.value.peerLink) return refusal(403, "not_a_link_session");
  if (client.value.access !== "full-access") return refusal(403, "full_access_link_required");
  if (!(yield* linksEnabled)) return refusal(403, "linked_environments_off");
  const url = requestUrl(request);
  if (Option.isNone(url)) return refusal(400, "invalid_request");
  return {
    request,
    params: url.value.searchParams,
    linkExpiresAt: client.value.linkExpiresAt,
    revoked: Effect.all([verify, linksEnabled]).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(ACCESS_RECHECK_INTERVAL),
        until: ([current, enabled]) =>
          current._tag === "None" || current.value.access !== "full-access" || !enabled,
      }),
    ),
  };
});

const handleClientStream = Effect.fn("SurfaceHttp.clientStream")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (request.headers.upgrade?.toLowerCase() !== "websocket") {
    return HttpServerResponse.text("Upgrade Required", { status: 426 });
  }
  const url = requestUrl(request);
  if (Option.isNone(url)) return HttpServerResponse.text("Bad Request", { status: 400 });
  const params = url.value.searchParams;
  const sessionId = params.get("sessionId")?.trim() ?? "";
  if (!sessionId) return HttpServerResponse.text("Missing sessionId", { status: 400 });
  const codec = params.get("codec") === "jpeg" ? ("jpeg" as const) : ("avc" as const);

  const authSession = yield* authenticateMediaRequest(AuthOrchestrationReadScope);
  const canOperate =
    authSession.scopes.includes(AuthOrchestrationOperateScope) &&
    params.get("interactive") !== "false";
  const viewerId = params.get("viewerId")?.trim() || authSession.sessionId;

  const sessions = yield* SessionStore.SessionStore;
  const invalidated = sessions.awaitInvalidation(authSession.sessionId).pipe(
    Effect.catchTags({
      SessionCredentialVerificationError: (error) =>
        failEnvironmentInternal("internal_error", error).pipe(Effect.ignore),
    }),
  );

  const resolved = yield* surfaceService
    .resolveStreamUpstream({ sessionId, codec })
    .pipe(Effect.result);

  const incoming = NodeHttpServerRequest.toIncomingMessage(request);
  // Video NALs, PNGs, and JPEGs are already compressed; skip permessage-deflate buffering.
  delete incoming.headers["sec-websocket-extensions"];
  const transport = incoming.socket;
  const clientSocket = yield* request.upgrade;

  if (resolved._tag === "Failure") {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const writer = yield* clientSocket.writer;
        yield* writer.write(
          new Socket.CloseEvent(
            surfaceCloseCode(resolved.failure),
            resolved.failure.reason.slice(0, 120),
          ),
        );
      }),
    ).pipe(Effect.ignoreCause);
    return HttpServerResponse.empty();
  }

  const upstream = yield* Socket.makeWebSocket(resolved.success.wsUrl, {
    openTimeout: "10 seconds",
    ...(Object.keys(resolved.success.headers).length > 0
      ? { headers: { ...resolved.success.headers } }
      : {}),
  }).pipe(Effect.provide(upstreamWebSocketConstructor), Effect.option);

  if (upstream._tag === "None") {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const writer = yield* clientSocket.writer;
        yield* writer.write(
          new Socket.CloseEvent(SURFACE_UNAVAILABLE_CLOSE_CODE, "upstream unavailable"),
        );
      }),
    ).pipe(Effect.ignoreCause);
    return HttpServerResponse.empty();
  }

  yield* Effect.scoped(
    Effect.gen(function* () {
      const writeToClient = yield* clientSocket.writer;
      const writeToUpstream = yield* upstream.value.writer;
      return yield* Effect.raceAll([
        pumpRawFrames(upstream.value, writeToClient),
        pumpViewerInputFrames({
          source: clientSocket,
          sink: writeToUpstream,
          canOperate,
          onHumanInput: surfaceService.noteHumanInput(sessionId, viewerId),
        }),
        invalidated,
      ]);
    }),
  ).pipe(
    Effect.ensuring(surfaceService.releaseHumanViewer(sessionId, viewerId)),
    Effect.onInterrupt(() => Effect.sync(() => transport.destroy())),
    Effect.ignoreCause,
  );
  return HttpServerResponse.empty();
});

const decodeWebRtcOfferInput = Schema.decodeUnknownEffect(RemoteSurfaceWebRtcOfferInput);

function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const trimmed = hostHeader.trim().toLowerCase();
  return (
    trimmed === "localhost" ||
    trimmed.startsWith("localhost:") ||
    trimmed === "127.0.0.1" ||
    trimmed.startsWith("127.0.0.1:") ||
    trimmed === "[::1]" ||
    trimmed.startsWith("[::1]:")
  );
}

const handleClientWebRtc = Effect.fn("SurfaceHttp.clientWebRtc")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  yield* authenticateMediaRequest(AuthOrchestrationReadScope);
  const rawBody = yield* Effect.orElseSucceed(request.json, () => null);
  const decoded = yield* decodeWebRtcOfferInput(rawBody).pipe(Effect.option);
  if (decoded._tag === "None") {
    return refusal(400, "invalid_webrtc_offer");
  }
  const allowLoopback =
    decoded.value.allowLoopback === true && isLoopbackHost(request.headers.host);
  const result = yield* surfaceService
    .negotiateWebRtc({
      ...decoded.value,
      allowLoopback,
    })
    .pipe(Effect.result);

  return result._tag === "Success"
    ? HttpServerResponse.jsonUnsafe(result.success, { headers: NO_STORE })
    : surfaceErrorResponse(result.failure);
});

const handleClientFiles = Effect.fn("SurfaceHttp.clientFiles")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const url = requestUrl(request);
  if (Option.isNone(url)) return refusal(400, "invalid_request");
  const params = url.value.searchParams;
  const sessionId = params.get("sessionId")?.trim() ?? "";
  const fileName = params.get("fileName")?.trim() || "transfer.bin";
  const triggerPaste = params.get("paste") === "1" || params.get("paste") === "true";
  if (!sessionId) return refusal(400, "missing_session_id");

  const authSession = yield* authenticateMediaRequest(AuthOrchestrationOperateScope);
  const viewerId = params.get("viewerId")?.trim() || authSession.sessionId;
  const body = yield* readBoundedBody(request, MAX_REMOTE_SURFACE_FILE_UPLOAD_BYTES);
  if (!body.ok) return refusal(body.status, body.error);

  yield* surfaceService.noteHumanInput(sessionId, viewerId);
  const result = yield* surfaceService
    .stageFile({
      sessionId,
      fileName,
      bytes: body.bytes,
      triggerPaste,
    })
    .pipe(Effect.result);

  return result._tag === "Success"
    ? HttpServerResponse.jsonUnsafe(result.success, { headers: NO_STORE })
    : surfaceErrorResponse(result.failure);
});

const handlePeerPeers = Effect.fn("SurfaceHttp.peerPeers")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const admitted = yield* admitFullAccessPeerLink;
  if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
  const visited = parseHopIds(admitted.params.get("visited"));
  const rawHops = Number(admitted.params.get("hopsRemaining") ?? "0");
  const hopsRemaining = Number.isFinite(rawHops)
    ? Math.max(0, Math.min(MAX_REMOTE_SURFACE_HOPS, Math.floor(rawHops)))
    : 0;
  const result = yield* surfaceService.peers({ visited, hopsRemaining }).pipe(Effect.result);
  return withLinkExpiry(
    result._tag === "Success"
      ? HttpServerResponse.jsonUnsafe(result.success, { headers: NO_STORE })
      : surfaceErrorResponse(result.failure),
    admitted.linkExpiresAt,
  );
});

const handlePeerRpc = Effect.fn("SurfaceHttp.peerRpc")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const admitted = yield* admitFullAccessPeerLink;
  if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
  const rawBody = yield* Effect.orElseSucceed(admitted.request.json, () => null);
  if (
    !rawBody ||
    typeof rawBody !== "object" ||
    !("method" in rawBody) ||
    typeof rawBody.method !== "string"
  ) {
    return withLinkExpiry(refusal(400, "invalid_rpc_envelope"), admitted.linkExpiresAt);
  }
  const envelope = rawBody as unknown as SurfaceService.PeerSurfaceRpcEnvelope;
  const result = yield* surfaceService.handlePeerRpc(envelope).pipe(Effect.result);
  return withLinkExpiry(
    result._tag === "Success"
      ? HttpServerResponse.jsonUnsafe(result.success ?? { ok: true }, { headers: NO_STORE })
      : surfaceErrorResponse(result.failure),
    admitted.linkExpiresAt,
  );
});

const handlePeerStream = Effect.fn("SurfaceHttp.peerStream")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const admitted = yield* admitFullAccessPeerLink;
  if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
  if (admitted.request.headers.upgrade?.toLowerCase() !== "websocket") {
    return HttpServerResponse.text("Upgrade Required", { status: 426 });
  }
  const upstreamSessionId = admitted.params.get("sessionId")?.trim() ?? "";
  if (!upstreamSessionId) return refusal(400, "missing_session_id");
  const codec = admitted.params.get("codec") === "jpeg" ? ("jpeg" as const) : ("avc" as const);
  const remainingHops = parseHopIds(
    admitted.params.get("remainingHops") ?? admitted.params.get("hops"),
  );

  const resolved = yield* surfaceService
    .resolvePeerStreamUpstream({
      remainingHops,
      upstreamSessionId,
      codec,
    })
    .pipe(Effect.result);

  const incoming = NodeHttpServerRequest.toIncomingMessage(admitted.request);
  delete incoming.headers["sec-websocket-extensions"];
  const transport = incoming.socket;
  const peerSocket = yield* admitted.request.upgrade;

  if (resolved._tag === "Failure") {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const writer = yield* peerSocket.writer;
        yield* writer.write(
          new Socket.CloseEvent(
            surfaceCloseCode(resolved.failure),
            resolved.failure.reason.slice(0, 120),
          ),
        );
      }),
    ).pipe(Effect.ignoreCause);
    return HttpServerResponse.empty();
  }

  const upstream = yield* Socket.makeWebSocket(resolved.success.wsUrl, {
    openTimeout: "10 seconds",
    ...(Object.keys(resolved.success.headers).length > 0
      ? { headers: { ...resolved.success.headers } }
      : {}),
  }).pipe(Effect.provide(upstreamWebSocketConstructor), Effect.option);

  if (upstream._tag === "None") {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const writer = yield* peerSocket.writer;
        yield* writer.write(
          new Socket.CloseEvent(SURFACE_UNAVAILABLE_CLOSE_CODE, "upstream unavailable"),
        );
      }),
    ).pipe(Effect.ignoreCause);
    return HttpServerResponse.empty();
  }

  yield* Effect.scoped(
    Effect.gen(function* () {
      const writeToPeer = yield* peerSocket.writer;
      const writeToUpstream = yield* upstream.value.writer;
      return yield* Effect.raceAll([
        pumpRawFrames(upstream.value, writeToPeer),
        pumpRawFrames(peerSocket, writeToUpstream),
        admitted.revoked,
      ]);
    }),
  ).pipe(
    Effect.onInterrupt(() => Effect.sync(() => transport.destroy())),
    Effect.ignoreCause,
  );
  return HttpServerResponse.empty();
});

const handlePeerFiles = Effect.fn("SurfaceHttp.peerFiles")(function* (
  surfaceService: SurfaceService.SurfaceService["Service"],
) {
  const admitted = yield* admitFullAccessPeerLink;
  if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
  const upstreamSessionId = admitted.params.get("sessionId")?.trim() ?? "";
  const fileName = admitted.params.get("fileName")?.trim() || "transfer.bin";
  const triggerPaste =
    admitted.params.get("paste") === "1" || admitted.params.get("paste") === "true";
  const remainingHops = parseHopIds(
    admitted.params.get("remainingHops") ?? admitted.params.get("hops"),
  );
  if (!upstreamSessionId) {
    return withLinkExpiry(refusal(400, "missing_session_id"), admitted.linkExpiresAt);
  }

  const body = yield* readBoundedBody(admitted.request, MAX_REMOTE_SURFACE_FILE_UPLOAD_BYTES);
  if (!body.ok) return withLinkExpiry(refusal(body.status, body.error), admitted.linkExpiresAt);

  const result = yield* surfaceService
    .stagePeerFile({
      remainingHops,
      upstreamSessionId,
      fileName,
      bytes: body.bytes,
      triggerPaste,
    })
    .pipe(Effect.result);

  return withLinkExpiry(
    result._tag === "Success"
      ? HttpServerResponse.jsonUnsafe(result.success, { headers: NO_STORE })
      : surfaceErrorResponse(result.failure),
    admitted.linkExpiresAt,
  );
});

export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const surfaceService = yield* SurfaceService.SurfaceService;
    yield* router.add("GET", REMOTE_SURFACE_STREAM_ROUTE, handleClientStream(surfaceService));
    yield* router.add("POST", REMOTE_SURFACE_WEBRTC_ROUTE, handleClientWebRtc(surfaceService));
    yield* router.add("POST", REMOTE_SURFACE_FILES_ROUTE, handleClientFiles(surfaceService));
    yield* router.add("GET", PEER_LINK_SURFACE_PEERS_ROUTE, handlePeerPeers(surfaceService));
    yield* router.add("POST", PEER_LINK_SURFACE_RPC_ROUTE, handlePeerRpc(surfaceService));
    yield* router.add("GET", PEER_LINK_SURFACE_STREAM_ROUTE, handlePeerStream(surfaceService));
    yield* router.add("POST", PEER_LINK_SURFACE_FILES_ROUTE, handlePeerFiles(surfaceService));
  }),
);

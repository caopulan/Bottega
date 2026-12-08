// @effect-diagnostics nodeBuiltinImport:off -- Direct Apple APNs HTTP/2 transport and ES256 P-256 JWT signing use Node built-ins.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp2 from "node:http2";
import { PRIVATE_PUSH_APNS_PAYLOAD_BYTES, type ApnsEnvironment } from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

const APNS_PRODUCTION_HOST = "https://api.push.apple.com";
const APNS_SANDBOX_HOST = "https://api.sandbox.push.apple.com";
// Apple rejects tokens older than 60 minutes and throttles refreshes faster than 20 minutes.
const APNS_JWT_MAX_AGE_SECONDS = 50 * 60;
const APNS_REQUEST_TIMEOUT_MS = 10_000;

const APNS_INVALID_TOKEN_REASONS = new Set([
  "BadDeviceToken",
  "Unregistered",
  "DeviceTokenNotForTopic",
  "TopicDisallowed",
]);

const APNS_TOKEN_REFRESH_REASONS = new Set(["ExpiredProviderToken", "InvalidProviderToken"]);

export type ApnsPushType = "widgets" | "liveactivity" | "alert";

export interface ApnsCredentials {
  readonly teamId: string;
  readonly keyId: string;
  readonly privateKeyPem: string;
  readonly keyFingerprint: string;
}

export interface ApnsRequest {
  readonly environment: ApnsEnvironment;
  readonly deviceToken: string;
  readonly pushType: ApnsPushType;
  readonly topic: string;
  readonly priority: 5 | 10;
  readonly expiration?: number;
  readonly collapseId?: string;
  readonly apnsId?: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface ApnsDeliveryResult {
  readonly ok: boolean;
  readonly status: number;
  readonly reason: string | null;
  readonly apnsId: string | null;
  readonly invalidToken: boolean;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
}

export interface ApnsHttp2TransportRequest {
  readonly authority: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
}

export interface ApnsHttp2TransportResponse {
  readonly status: number;
  readonly apnsId: string | null;
  readonly retryAfterSeconds: number | null;
  readonly bodyText: string;
}

export class ApnsKeyValidationError extends Schema.TaggedError<ApnsKeyValidationError>()(
  "ApnsKeyValidationError",
  {
    reason: Schema.Literals(["empty", "invalid_pem", "unsupported_key_type", "wrong_curve"]),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "empty":
        return "APNs private key (.p8) is empty.";
      case "invalid_pem":
        return "APNs private key must be a valid PKCS#8 PEM (.p8) file.";
      case "unsupported_key_type":
        return "APNs private key must be an elliptic-curve (EC) private key.";
      case "wrong_curve":
        return "APNs private key must use the P-256 (prime256v1) curve.";
    }
  }
}

export class ApnsTransportError extends Schema.TaggedError<ApnsTransportError>()(
  "ApnsTransportError",
  {
    environment: Schema.Literals(["sandbox", "production"]),
    reason: Schema.Literals(["timeout", "connection_failed", "not_processed", "payload_too_large"]),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "timeout":
        return `APNs ${this.environment} request timed out.`;
      case "not_processed":
        return `Apple APNs ${this.environment} did not process the request on this connection.`;
      case "connection_failed":
        return `Could not reach Apple APNs (${this.environment}).`;
      case "payload_too_large":
        return `APNs ${this.environment} payload exceeded the 4096-byte limit.`;
    }
  }
}

export class ApnsClient extends Context.Service<
  ApnsClient,
  {
    readonly send: (
      credentials: ApnsCredentials,
      request: ApnsRequest,
    ) => Effect.Effect<ApnsDeliveryResult, ApnsKeyValidationError | ApnsTransportError>;
    readonly invalidateJwtCache: Effect.Effect<void>;
    readonly closeSessions: Effect.Effect<void>;
  }
>()("bottega/privatePush/ApnsClient") {}

function toBase64Url(input: Uint8Array | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return buf.toString("base64url");
}

function normalizeApnsPrivateKeyPem(raw: string): string {
  return raw.replace(/\r\n/g, "\n").trim();
}

export function validateApnsPrivateKeyPem(
  rawPem: string,
): Effect.Effect<{ readonly pem: string; readonly fingerprint: string }, ApnsKeyValidationError> {
  return Effect.suspend(() => {
    const pem = normalizeApnsPrivateKeyPem(rawPem);
    if (pem.length === 0) {
      return Effect.fail(new ApnsKeyValidationError({ reason: "empty" }));
    }
    let key: NodeCrypto.KeyObject;
    try {
      key = NodeCrypto.createPrivateKey({ key: pem, format: "pem" });
    } catch {
      return Effect.fail(new ApnsKeyValidationError({ reason: "invalid_pem" }));
    }
    if (key.asymmetricKeyType !== "ec") {
      return Effect.fail(new ApnsKeyValidationError({ reason: "unsupported_key_type" }));
    }
    const details = key.asymmetricKeyDetails;
    if (details?.namedCurve !== "prime256v1") {
      return Effect.fail(new ApnsKeyValidationError({ reason: "wrong_curve" }));
    }
    const der = key.export({ type: "pkcs8", format: "der" });
    const fingerprint = NodeCrypto.createHash("sha256").update(der).digest("hex").slice(0, 16);
    return Effect.succeed({ pem, fingerprint });
  });
}

export function signApnsJwt(input: {
  readonly teamId: string;
  readonly keyId: string;
  readonly privateKeyPem: string;
  readonly issuedAtSeconds: number;
}): Effect.Effect<string, ApnsKeyValidationError> {
  return validateApnsPrivateKeyPem(input.privateKeyPem).pipe(
    Effect.map(({ pem }) => {
      const header = toBase64Url(JSON.stringify({ alg: "ES256", kid: input.keyId }));
      const claims = toBase64Url(
        JSON.stringify({ iss: input.teamId, iat: Math.floor(input.issuedAtSeconds) }),
      );
      const signingInput = `${header}.${claims}`;
      const signature = NodeCrypto.sign("sha256", Buffer.from(signingInput, "utf8"), {
        key: pem,
        dsaEncoding: "ieee-p1363",
      });
      return `${signingInput}.${toBase64Url(signature)}`;
    }),
  );
}

export function botApnsRequestId(messageKey: string, deviceId: string): string {
  const hash = NodeCrypto.createHash("sha256")
    .update(messageKey)
    .update("\0")
    .update(deviceId)
    .digest();
  hash[6] = (hash[6]! & 0x0f) | 0x80;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.toString("hex", 0, 16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function resolveApnsAuthority(environment: ApnsEnvironment): string {
  return environment === "sandbox" ? APNS_SANDBOX_HOST : APNS_PRODUCTION_HOST;
}

export function apnsTopicForPushType(bundleId: string, pushType: ApnsPushType): string {
  switch (pushType) {
    case "widgets":
      return `${bundleId}.push-type.widgets`;
    case "liveactivity":
      return `${bundleId}.push-type.liveactivity`;
    case "alert":
      return bundleId;
  }
}

export function buildWidgetRefreshPushPayload(): Record<string, unknown> {
  return {
    aps: {
      "content-changed": true,
    },
  };
}

export function buildLiveActivityUpdatePayload(input: {
  readonly timestampSeconds: number;
  readonly staleDateSeconds: number;
  readonly propsJson: string;
}): Record<string, unknown> {
  return {
    aps: {
      timestamp: Math.floor(input.timestampSeconds),
      event: "update",
      "stale-date": Math.floor(input.staleDateSeconds),
      "content-state": {
        name: "WorkspaceActivity",
        props: input.propsJson,
      },
    },
  };
}

export function buildLiveActivityEndPayload(input: {
  readonly timestampSeconds: number;
  readonly dismissalDateSeconds: number;
  readonly propsJson: string;
}): Record<string, unknown> {
  return {
    aps: {
      timestamp: Math.floor(input.timestampSeconds),
      event: "end",
      "dismissal-date": Math.floor(input.dismissalDateSeconds),
      "content-state": {
        name: "WorkspaceActivity",
        props: input.propsJson,
      },
    },
  };
}

function parseApnsReason(bodyText: string): string | null {
  if (!bodyText.trim()) return null;
  try {
    const parsed = JSON.parse(bodyText) as { readonly reason?: unknown };
    return typeof parsed.reason === "string" && parsed.reason.trim().length > 0
      ? parsed.reason.trim()
      : null;
  } catch {
    return null;
  }
}

function interpretApnsResponse(response: ApnsHttp2TransportResponse): ApnsDeliveryResult {
  const ok = response.status >= 200 && response.status < 300;
  const reason = ok ? null : parseApnsReason(response.bodyText);
  const invalidToken =
    response.status === 410 ||
    (response.status === 400 && reason !== null && APNS_INVALID_TOKEN_REASONS.has(reason));
  const retryable =
    response.status === 429 ||
    response.status >= 500 ||
    (response.status === 403 && reason !== null && APNS_TOKEN_REFRESH_REASONS.has(reason));
  const retryAfterMs =
    response.retryAfterSeconds !== null && Number.isFinite(response.retryAfterSeconds)
      ? Math.max(1_000, Math.round(response.retryAfterSeconds * 1_000))
      : response.status === 429
        ? 30_000
        : response.status >= 500
          ? 10_000
          : null;
  return {
    ok,
    status: response.status,
    reason,
    apnsId: response.apnsId,
    invalidToken,
    retryable,
    retryAfterMs,
  };
}

interface CachedJwt {
  readonly cacheKey: string;
  readonly token: string;
  readonly issuedAtSeconds: number;
}

export type ApnsTransport = {
  readonly request: (
    req: ApnsHttp2TransportRequest,
    environment: ApnsEnvironment,
  ) => Effect.Effect<ApnsHttp2TransportResponse, ApnsTransportError>;
  readonly close: Effect.Effect<void>;
};

interface PooledSession {
  readonly session: NodeHttp2.ClientHttp2Session;
  pendingRequests: number;
  lastUsedAt: number;
  lastAcceptedStream: number;
  probe?: Promise<boolean> | undefined;
}

function pingIdleSession(
  session: NodeHttp2.ClientHttp2Session,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    let finished = false;
    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      session.off("timeout", expired);
      if (!session.destroyed) session.setTimeout(0);
      resolve(ok);
    };
    const expired = () => done(false);
    try {
      session.setTimeout(timeoutMs, expired);
      if (!session.ping((error) => done(!error))) done(false);
    } catch {
      done(false);
    }
  });
}

export function makeNodeHttp2Transport({
  idleProbeAfterMs = 60_000,
  idleProbeTimeoutMs = 500,
} = {}): ApnsTransport {
  const sessions = new Map<string, PooledSession>();
  const live = new Set<NodeHttp2.ClientHttp2Session>();

  const forget = (authority: string, entry: PooledSession) => {
    if (sessions.get(authority) === entry) sessions.delete(authority);
  };
  const retire = (authority: string, entry: PooledSession) => {
    forget(authority, entry);
    entry.session.close();
  };
  const open = (authority: string): PooledSession => {
    const session = NodeHttp2.connect(authority);
    const entry: PooledSession = {
      session,
      pendingRequests: 0,
      lastUsedAt: performance.now(),
      lastAcceptedStream: Infinity,
    };
    session.on("error", () => forget(authority, entry));
    session.once("close", () => {
      forget(authority, entry);
      live.delete(session);
    });
    session.on("goaway", (_errorCode, lastStreamId) => {
      entry.lastAcceptedStream = Math.min(entry.lastAcceptedStream, lastStreamId);
      retire(authority, entry);
    });
    sessions.set(authority, entry);
    live.add(session);
    return entry;
  };
  const acquire = async (authority: string): Promise<PooledSession> => {
    const entry = sessions.get(authority);
    if (!entry || entry.session.closed || entry.session.destroyed) return open(authority);
    if (
      !entry.probe &&
      (entry.pendingRequests > 0 ||
        entry.session.connecting ||
        performance.now() - entry.lastUsedAt < idleProbeAfterMs)
    ) {
      return entry;
    }
    // An idle TCP mapping can disappear without closing Node's session. Probe before writing a POST.
    entry.probe ??= pingIdleSession(entry.session, idleProbeTimeoutMs).then((ok) => {
      entry.probe = undefined;
      if (ok) entry.lastUsedAt = performance.now();
      else {
        forget(authority, entry);
        entry.session.destroy();
      }
      return ok;
    });
    if ((await entry.probe) && sessions.get(authority) === entry) return entry;
    return sessions.get(authority) ?? open(authority);
  };

  const executeOnce: ApnsTransport["request"] = Effect.fn("ApnsClient.transportRequest")(
    function* (req, environment) {
      const previous = sessions.get(req.authority);
      const clock = yield* Clock.Clock;
      const entry = yield* Effect.tryPromise({
        try: () => acquire(req.authority),
        catch: (cause) => new ApnsTransportError({ environment, reason: "not_processed", cause }),
      });
      if (previous && previous !== entry) {
        yield* Effect.logInfo("Reopened APNs connection before sending").pipe(
          Effect.annotateLogs({ environment, apnsId: req.headers["apns-id"] }),
        );
      }
      return yield* Effect.callback<ApnsHttp2TransportResponse, ApnsTransportError>((resume) => {
        const { session } = entry;
        let stream: NodeHttp2.ClientHttp2Stream;
        try {
          stream = session.request({ ":method": "POST", ":path": req.path, ...req.headers });
        } catch (cause) {
          retire(req.authority, entry);
          resume(
            Effect.fail(new ApnsTransportError({ environment, reason: "not_processed", cause })),
          );
          return;
        }
        entry.pendingRequests++;
        let settled = false;
        let status = 0;
        let apnsId: string | null = null;
        let retryAfterSeconds: number | null = null;
        const chunks: Buffer[] = [];
        const settle = () => {
          if (settled) return false;
          settled = true;
          entry.pendingRequests--;
          entry.lastUsedAt = performance.now();
          return true;
        };
        const finish = (effect: Effect.Effect<ApnsHttp2TransportResponse, ApnsTransportError>) => {
          if (settle()) resume(effect);
        };
        const fail = (cause?: unknown) => {
          if (settled) return;
          if (status > 0) {
            finish(
              Effect.succeed({
                status,
                apnsId,
                retryAfterSeconds,
                bodyText: Buffer.concat(chunks).toString("utf8"),
              }),
            );
            return;
          }
          // RFC 9113 §8.7: only REFUSED_STREAM and stream IDs past GOAWAY are known unprocessed.
          const unprocessed =
            stream.id === undefined ||
            stream.id > entry.lastAcceptedStream ||
            stream.rstCode === NodeHttp2.constants.NGHTTP2_REFUSED_STREAM;
          retire(req.authority, entry);
          finish(
            Effect.fail(
              new ApnsTransportError({
                environment,
                reason: unprocessed ? "not_processed" : "connection_failed",
                cause,
              }),
            ),
          );
        };
        stream.setTimeout(APNS_REQUEST_TIMEOUT_MS, () => {
          if (settled) {
            stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
            return;
          }
          retire(req.authority, entry);
          finish(
            Effect.fail(
              new ApnsTransportError({
                environment,
                reason: stream.id === undefined ? "not_processed" : "timeout",
              }),
            ),
          );
          stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
        });
        stream.once("close", () => {
          fail();
        });
        stream.on("error", fail);
        stream.once("response", (headers) => {
          status = Number(headers[":status"]);
          const id = headers["apns-id"];
          apnsId = typeof id === "string" ? id : null;
          const wait = headers["retry-after"];
          if (typeof wait === "string") {
            const seconds = /^\d+$/.test(wait)
              ? Number(wait)
              : (Date.parse(wait) - clock.currentTimeMillisUnsafe()) / 1000;
            if (Number.isFinite(seconds)) retryAfterSeconds = Math.max(0, seconds);
          }
          if (status >= 200 && status < 300)
            finish(Effect.succeed({ status, apnsId, retryAfterSeconds, bodyText: "" }));
        });
        stream.on("data", (chunk: Buffer | string) => {
          if (!settled) chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
        });
        stream.once("end", () => {
          if (!status) return fail();
          finish(
            Effect.succeed({
              status,
              apnsId,
              retryAfterSeconds,
              bodyText: Buffer.concat(chunks).toString("utf8"),
            }),
          );
        });
        stream.end(req.body);
        return Effect.sync(() => {
          if (!settle()) return;
          stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
        });
      });
    },
  );

  const request: ApnsTransport["request"] = (req, environment) =>
    executeOnce(req, environment).pipe(
      Effect.catchIf(
        (error) => error.reason === "not_processed",
        () => executeOnce(req, environment),
      ),
    );
  const close = Effect.sync(() => {
    sessions.clear();
    for (const session of live) session.close();
  });
  return { request, close };
}

const encodeApnsPayload = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export const makeFromTransport = Effect.fn("ApnsClient.makeFromTransport")(function* (
  transport: ApnsTransport,
) {
  let cachedJwt: CachedJwt | null = null;

  const getJwt = Effect.fn("ApnsClient.getJwt")(function* (
    credentials: ApnsCredentials,
    forceRefresh: boolean,
  ) {
    const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
    const cacheKey = `${credentials.teamId}:${credentials.keyId}:${credentials.keyFingerprint}`;
    if (
      !forceRefresh &&
      cachedJwt !== null &&
      cachedJwt.cacheKey === cacheKey &&
      nowSeconds - cachedJwt.issuedAtSeconds < APNS_JWT_MAX_AGE_SECONDS
    ) {
      return cachedJwt.token;
    }
    const token = yield* signApnsJwt({
      teamId: credentials.teamId,
      keyId: credentials.keyId,
      privateKeyPem: credentials.privateKeyPem,
      issuedAtSeconds: nowSeconds,
    });
    cachedJwt = { cacheKey, token, issuedAtSeconds: nowSeconds };
    return token;
  });

  const dispatchOnce = Effect.fn("ApnsClient.dispatchOnce")(function* (
    credentials: ApnsCredentials,
    request: ApnsRequest,
    forceJwtRefresh: boolean,
  ) {
    const payloadJson = yield* encodeApnsPayload(request.payload).pipe(
      Effect.mapError(
        (cause) =>
          new ApnsTransportError({
            environment: request.environment,
            reason: "payload_too_large",
            cause,
          }),
      ),
    );
    const bodyBytes = new TextEncoder().encode(payloadJson);
    if (bodyBytes.byteLength > PRIVATE_PUSH_APNS_PAYLOAD_BYTES) {
      return yield* new ApnsTransportError({
        environment: request.environment,
        reason: "payload_too_large",
      });
    }
    const jwt = yield* getJwt(credentials, forceJwtRefresh);
    const headers: Record<string, string> = {
      authorization: `bearer ${jwt}`,
      "apns-push-type": request.pushType,
      "apns-topic": request.topic,
      "apns-priority": String(request.priority),
      "content-type": "application/json",
      "content-length": String(bodyBytes.byteLength),
    };
    if (request.apnsId) headers["apns-id"] = request.apnsId;
    if (request.expiration !== undefined) {
      headers["apns-expiration"] = String(Math.floor(request.expiration));
    }
    if (request.collapseId) {
      headers["apns-collapse-id"] = request.collapseId;
    }
    const raw = yield* transport.request(
      {
        authority: resolveApnsAuthority(request.environment),
        path: `/3/device/${encodeURIComponent(request.deviceToken)}`,
        headers,
        body: bodyBytes,
      },
      request.environment,
    );
    return interpretApnsResponse(raw);
  });

  const send: ApnsClient["Service"]["send"] = Effect.fn("ApnsClient.send")(
    function* (credentials, request) {
      const first = yield* dispatchOnce(credentials, request, false);
      if (first.status === 403 && first.reason === "ExpiredProviderToken") {
        cachedJwt = null;
        return yield* dispatchOnce(credentials, request, true);
      }
      if (first.status === 403 && first.reason === "InvalidProviderToken") {
        cachedJwt = null;
      }
      return first;
    },
  );

  yield* Effect.addFinalizer(() => transport.close);

  return ApnsClient.of({
    send,
    invalidateJwtCache: Effect.sync(() => {
      cachedJwt = null;
    }),
    closeSessions: transport.close,
  });
});

export const layer = Layer.effect(
  ApnsClient,
  Effect.suspend(() => makeFromTransport(makeNodeHttp2Transport())),
);

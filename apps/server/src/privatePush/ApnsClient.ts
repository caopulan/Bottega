// @effect-diagnostics nodeBuiltinImport:off -- Direct Apple APNs HTTP/2 transport and ES256 P-256 JWT signing use Node built-ins.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp2 from "node:http2";
import type { ApnsEnvironment } from "@t3tools/contracts";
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
const APNS_MAX_PAYLOAD_BYTES = 4096;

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
    reason: Schema.Literals(["timeout", "connection_failed", "payload_too_large"]),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "timeout":
        return `APNs ${this.environment} request timed out.`;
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
>()("t3/privatePush/ApnsClient") {}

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

export function buildLiveActivityStartPayload(input: {
  readonly timestampSeconds: number;
  readonly staleDateSeconds: number;
  readonly url: string;
  readonly propsJson: string;
  readonly alertTitle: string;
  readonly alertBody: string;
}): Record<string, unknown> {
  return {
    aps: {
      timestamp: Math.floor(input.timestampSeconds),
      event: "start",
      "stale-date": Math.floor(input.staleDateSeconds),
      "attributes-type": "LiveActivityAttributes",
      attributes: {
        url: input.url,
      },
      "content-state": {
        name: "WorkspaceActivity",
        props: input.propsJson,
      },
      alert: {
        title: input.alertTitle,
        body: input.alertBody,
        sound: "default",
      },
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

export function buildAttentionAlertPayload(input: {
  readonly title: string;
  readonly subtitle?: string;
  readonly body: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly deepLink: string;
}): Record<string, unknown> {
  return {
    aps: {
      alert: {
        title: input.title,
        ...(input.subtitle ? { subtitle: input.subtitle } : {}),
        body: input.body,
      },
      sound: "default",
      "interruption-level": "time-sensitive",
      "thread-id": `t3:${input.environmentId}:${input.threadId}`,
    },
    environmentId: input.environmentId,
    threadId: input.threadId,
    deepLink: input.deepLink,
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

function makeNodeHttp2Transport(): ApnsTransport {
  const sessions = new Map<string, NodeHttp2.ClientHttp2Session>();

  const dropSession = (authority: string, session?: NodeHttp2.ClientHttp2Session) => {
    const current = sessions.get(authority);
    if (session && current !== session) return;
    sessions.delete(authority);
    if (current && !current.closed) {
      current.destroy();
    }
  };

  const getSession = (authority: string): NodeHttp2.ClientHttp2Session => {
    const existing = sessions.get(authority);
    if (existing && !existing.closed && !existing.destroyed) {
      return existing;
    }
    const session = NodeHttp2.connect(authority);
    session.on("error", () => dropSession(authority, session));
    session.on("close", () => dropSession(authority, session));
    session.on("goaway", () => dropSession(authority, session));
    sessions.set(authority, session);
    return session;
  };

  const executeOnce = (
    req: ApnsHttp2TransportRequest,
    environment: ApnsEnvironment,
  ): Effect.Effect<ApnsHttp2TransportResponse, ApnsTransportError> =>
    Effect.callback((resume) => {
      let settled = false;
      const finish = (effect: Effect.Effect<ApnsHttp2TransportResponse, ApnsTransportError>) => {
        if (settled) return;
        settled = true;
        resume(effect);
      };

      let session: NodeHttp2.ClientHttp2Session;
      try {
        session = getSession(req.authority);
      } catch (cause) {
        finish(
          Effect.fail(new ApnsTransportError({ environment, reason: "connection_failed", cause })),
        );
        return;
      }

      const stream = session.request({
        ":method": "POST",
        ":path": req.path,
        ...req.headers,
      });

      let status = 0;
      let apnsId: string | null = null;
      let retryAfterSeconds: number | null = null;
      const chunks: Buffer[] = [];

      stream.setTimeout(APNS_REQUEST_TIMEOUT_MS, () => {
        stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
        dropSession(req.authority, session);
        finish(Effect.fail(new ApnsTransportError({ environment, reason: "timeout" })));
      });

      stream.on("response", (headers) => {
        const rawStatus = headers[":status"];
        status = typeof rawStatus === "number" ? rawStatus : Number(rawStatus ?? 0);
        const rawApnsId = headers["apns-id"];
        apnsId = typeof rawApnsId === "string" ? rawApnsId : null;
        const rawRetryAfter = headers["retry-after"];
        if (typeof rawRetryAfter === "string") {
          const parsed = Number(rawRetryAfter);
          if (Number.isFinite(parsed) && parsed > 0) {
            retryAfterSeconds = parsed;
          }
        }
      });

      stream.on("data", (chunk: Buffer | string) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
      });

      stream.on("end", () => {
        finish(
          Effect.succeed({
            status,
            apnsId,
            retryAfterSeconds,
            bodyText: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      });

      stream.on("error", (cause) => {
        dropSession(req.authority, session);
        finish(
          Effect.fail(new ApnsTransportError({ environment, reason: "connection_failed", cause })),
        );
      });

      stream.end(Buffer.from(req.body));

      return Effect.sync(() => {
        if (!stream.closed && !stream.destroyed) {
          stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
        }
      });
    });

  const request: ApnsTransport["request"] = (req, environment) =>
    executeOnce(req, environment).pipe(
      Effect.catchTags({
        ApnsTransportError: (error) =>
          error.reason === "connection_failed" ? executeOnce(req, environment) : Effect.fail(error),
      }),
    );

  const close = Effect.sync(() => {
    for (const [authority, session] of sessions) {
      sessions.delete(authority);
      if (!session.closed) {
        session.close();
      }
    }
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
    if (bodyBytes.byteLength > APNS_MAX_PAYLOAD_BYTES) {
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

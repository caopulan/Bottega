// @effect-diagnostics nodeBuiltinImport:off -- Generates ephemeral P-256 keys to verify APNs ES256 JWT signatures.
import * as NodeCrypto from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import * as ApnsClient from "./ApnsClient.ts";

function generateTestP256KeyPair() {
  const { privateKey, publicKey } = NodeCrypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  return {
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKey,
  };
}

describe("ApnsClient", () => {
  it.effect("validates P-256 PEM keys and rejects RSA or wrong curves", () =>
    Effect.gen(function* () {
      const p256 = generateTestP256KeyPair();
      const valid = yield* ApnsClient.validateApnsPrivateKeyPem(p256.privateKeyPem);
      expect(valid.fingerprint).toMatch(/^[0-9a-f]{16}$/);

      const emptyError = yield* Effect.flip(ApnsClient.validateApnsPrivateKeyPem("   "));
      expect(emptyError.reason).toBe("empty");

      const invalidError = yield* Effect.flip(ApnsClient.validateApnsPrivateKeyPem("not-a-pem"));
      expect(invalidError.reason).toBe("invalid_pem");

      const rsa = NodeCrypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
      const rsaError = yield* Effect.flip(
        ApnsClient.validateApnsPrivateKeyPem(
          rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        ),
      );
      expect(rsaError.reason).toBe("unsupported_key_type");

      const p384 = NodeCrypto.generateKeyPairSync("ec", { namedCurve: "secp384r1" });
      const p384Error = yield* Effect.flip(
        ApnsClient.validateApnsPrivateKeyPem(
          p384.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        ),
      );
      expect(p384Error.reason).toBe("wrong_curve");
    }),
  );

  it.effect("signs valid ES256 JWTs verifiable with the P-256 public key", () =>
    Effect.gen(function* () {
      const { privateKeyPem, publicKey } = generateTestP256KeyPair();
      const jwt = yield* ApnsClient.signApnsJwt({
        teamId: "TEAM123456",
        keyId: "KEY1234567",
        privateKeyPem,
        issuedAtSeconds: 1_750_000_000,
      });

      const parts = jwt.split(".");
      expect(parts).toHaveLength(3);
      const [headerB64, claimsB64, sigB64] = parts;
      const header = JSON.parse(Buffer.from(headerB64!, "base64url").toString("utf8"));
      const claims = JSON.parse(Buffer.from(claimsB64!, "base64url").toString("utf8"));
      expect(header).toEqual({ alg: "ES256", kid: "KEY1234567" });
      expect(claims).toEqual({ iss: "TEAM123456", iat: 1_750_000_000 });

      const verified = NodeCrypto.verify(
        "sha256",
        Buffer.from(`${headerB64}.${claimsB64}`, "utf8"),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(sigB64!, "base64url"),
      );
      expect(verified).toBe(true);
    }),
  );

  it.effect("caches JWTs, retries once on ExpiredProviderToken, and classifies APNs errors", () =>
    Effect.gen(function* () {
      const { privateKeyPem } = generateTestP256KeyPair();
      const { fingerprint } = yield* ApnsClient.validateApnsPrivateKeyPem(privateKeyPem);
      const credentials: ApnsClient.ApnsCredentials = {
        teamId: "TEAM123456",
        keyId: "KEY1234567",
        privateKeyPem,
        keyFingerprint: fingerprint,
      };

      const seenRequests: ApnsClient.ApnsHttp2TransportRequest[] = [];
      const responses: ApnsClient.ApnsHttp2TransportResponse[] = [
        { status: 200, apnsId: "apns-1", retryAfterSeconds: null, bodyText: "" },
        { status: 200, apnsId: "apns-2", retryAfterSeconds: null, bodyText: "" },
        {
          status: 403,
          apnsId: "apns-3",
          retryAfterSeconds: null,
          bodyText: JSON.stringify({ reason: "ExpiredProviderToken" }),
        },
        { status: 200, apnsId: "apns-4", retryAfterSeconds: null, bodyText: "" },
        {
          status: 410,
          apnsId: "apns-5",
          retryAfterSeconds: null,
          bodyText: JSON.stringify({ reason: "Unregistered" }),
        },
        {
          status: 429,
          apnsId: "apns-6",
          retryAfterSeconds: 45,
          bodyText: JSON.stringify({ reason: "TooManyRequests" }),
        },
      ];

      const client = yield* ApnsClient.makeFromTransport({
        request: (req) =>
          Effect.sync(() => {
            seenRequests.push(req);
            return responses.shift()!;
          }),
        close: Effect.void,
      });

      const widgetReq: ApnsClient.ApnsRequest = {
        environment: "sandbox",
        deviceToken: "a".repeat(64),
        pushType: "widgets",
        topic: ApnsClient.apnsTopicForPushType("ai.renaissancemind.bottega", "widgets"),
        priority: 5,
        collapseId: "t3-widget-refresh",
        payload: ApnsClient.buildWidgetRefreshPushPayload(),
      };

      const first = yield* client.send(credentials, widgetReq);
      expect(first.ok).toBe(true);
      expect(seenRequests[0]?.authority).toBe("https://api.sandbox.push.apple.com");
      expect(seenRequests[0]?.headers["apns-push-type"]).toBe("widgets");
      expect(seenRequests[0]?.headers["apns-topic"]).toBe(
        "ai.renaissancemind.bottega.push-type.widgets",
      );
      expect(JSON.parse(new TextDecoder().decode(seenRequests[0]!.body))).toEqual({
        aps: { "content-changed": true },
      });

      // Within 50 minutes, reuses the exact cached JWT.
      yield* TestClock.adjust("10 minutes");
      yield* client.send(credentials, widgetReq);
      expect(seenRequests[1]?.headers.authorization).toBe(seenRequests[0]?.headers.authorization);

      // On 403 ExpiredProviderToken, refreshes JWT and retries once automatically.
      yield* TestClock.adjust("5 seconds");
      const retried = yield* client.send(credentials, widgetReq);
      expect(retried.ok).toBe(true);
      expect(retried.apnsId).toBe("apns-4");
      expect(seenRequests[3]?.headers.authorization).not.toBe(
        seenRequests[2]?.headers.authorization,
      );

      // 410 Unregistered flags invalidToken so caller prunes the dead token.
      const unregistered = yield* client.send(credentials, widgetReq);
      expect(unregistered.ok).toBe(false);
      expect(unregistered.invalidToken).toBe(true);
      expect(unregistered.reason).toBe("Unregistered");

      // 429 TooManyRequests surfaces retryable + retryAfterMs.
      const throttled = yield* client.send(credentials, widgetReq);
      expect(throttled.ok).toBe(false);
      expect(throttled.retryable).toBe(true);
      expect(throttled.retryAfterMs).toBe(45_000);

      // Over-budget APNs payload (>4096 bytes) fails before hitting network.
      const tooLarge = yield* Effect.flip(
        client.send(credentials, {
          ...widgetReq,
          payload: { aps: { alert: "x".repeat(4200) } },
        }),
      );
      expect(tooLarge._tag).toBe("ApnsTransportError");
      if (tooLarge._tag === "ApnsTransportError") {
        expect(tooLarge.reason).toBe("payload_too_large");
      }
    }),
  );
});

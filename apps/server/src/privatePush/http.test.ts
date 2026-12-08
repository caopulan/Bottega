import {
  EnvironmentId,
  PrivatePushRpcError,
  type PrivateWidgetSnapshotResponse,
  type PrivateWidgetTokenUpdateInput,
} from "@renaissancemind/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpApi from "effect/http-api/HttpApi";

import { EnvironmentHttpApi } from "@renaissancemind/contracts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as PrivatePushHttp from "./http.ts";
import * as PrivatePushService from "./PrivatePushService.ts";

const sampleSnapshot: PrivateWidgetSnapshotResponse = {
  version: 1,
  environmentId: EnvironmentId.make("env-1"),
  environmentLabel: "MacBook Pro",
  generatedAt: 1_750_000_000_000,
  staleAfterMs: 600_000,
  workingCount: 2,
  attentionCount: 1,
  attention: [
    {
      threadId: "thread-1",
      title: "Approve release",
      project: "ShowAI",
      subStatus: "approval",
      failed: false,
      updatedAt: 1_750_000_000_000,
    },
  ],
  providers: [
    {
      name: "Claude",
      driver: "claudeAgent",
      detail: "Subscription remaining",
      expiresAt: 1_750_000_900_000,
      totalWindows: 1,
      windows: [
        { kind: "session", label: "5h session", remaining: 72, reset: "Next reset 3:00 PM" },
      ],
    },
  ],
};

function makeWebHandler() {
  const tokenUpdates: Array<{
    readonly deviceId: string;
    readonly input: PrivateWidgetTokenUpdateInput;
  }> = [];
  const snapshotCalls: Array<string | undefined> = [];

  const serviceLayer = Layer.succeed(PrivatePushService.PrivatePushService, {
    verifyWidgetSnapshotBearer: (token) =>
      Effect.succeed(
        token === "t3w1.valid.sig"
          ? { deviceId: "iphone-1", sessionId: null, version: 1, expiresAtMs: 9_999_999_999_999 }
          : null,
      ),
    getWidgetSnapshot: (deviceId) =>
      Effect.sync(() => {
        snapshotCalls.push(deviceId);
        return sampleSnapshot;
      }),
    updateWidgetTokenForDevice: (deviceId, input) =>
      Effect.sync(() => {
        tokenUpdates.push({ deviceId, input });
        return { ok: true };
      }),
    getStatus: Effect.fail(new PrivatePushRpcError({ code: "not_configured", message: "unused" })),
    saveConfig: () =>
      Effect.fail(new PrivatePushRpcError({ code: "not_configured", message: "unused" })),
    registerDevice: () =>
      Effect.fail(new PrivatePushRpcError({ code: "not_configured", message: "unused" })),
    unregisterDevice: () =>
      Effect.fail(new PrivatePushRpcError({ code: "not_configured", message: "unused" })),
    removeDevice: () =>
      Effect.fail(new PrivatePushRpcError({ code: "not_configured", message: "unused" })),
    sendTestPush: () =>
      Effect.fail(new PrivatePushRpcError({ code: "not_configured", message: "unused" })),
    syncNow: Effect.void,
    botMessageSubscriptions: Stream.empty,
    enqueueBotMessage: () => Effect.die("unused"),
    setMutedBot: () => Effect.die("unused"),
    setDeviceCategories: () => Effect.die("unused"),
    enqueueAlert: () => Effect.die("unused"),
    sendNotification: () => Effect.die("unused"),
    deliverPendingAlerts: Effect.die("unused"),
    waitForAlert: Effect.never,
  });

  const authLayer = Layer.succeed(EnvironmentAuth.EnvironmentAuth, {
    authenticateHttpRequest: () =>
      Effect.fail(new EnvironmentAuth.ServerAuthInvalidCredentialError({})),
  } as unknown as EnvironmentAuth.EnvironmentAuth["Service"]);

  const TestApi = HttpApi.make("environment").add(EnvironmentHttpApi.groups.privatePush);
  const appLayer = HttpApiBuilder.layer(TestApi).pipe(
    Layer.provide(PrivatePushHttp.layer as unknown as Layer.Layer<never, never, never>),
    Layer.provide(Layer.mergeAll(serviceLayer, authLayer)),
  );

  return {
    tokenUpdates,
    snapshotCalls,
    handler: HttpRouter.toWebHandler(appLayer as unknown as Layer.Layer<never>),
  };
}

describe("PrivatePush HTTP routes", () => {
  it("serves minimal widget snapshot with no-store headers and rejects invalid tokens", async () => {
    const { handler, snapshotCalls, tokenUpdates } = makeWebHandler();
    try {
      const unauth = await handler.handler(
        new Request("http://127.0.0.1/api/private-push/widget-snapshot"),
      );
      expect(unauth.status).toBe(401);

      const badToken = await handler.handler(
        new Request("http://127.0.0.1/api/private-push/widget-snapshot", {
          headers: { authorization: "Bearer t3w1.invalid.sig" },
        }),
      );
      expect(badToken.status).toBe(401);

      const ok = await handler.handler(
        new Request("http://127.0.0.1/api/private-push/widget-snapshot", {
          headers: { authorization: "Bearer t3w1.valid.sig" },
        }),
      );
      expect(ok.status).toBe(200);
      expect(ok.headers.get("cache-control")).toBe("private, no-store");
      expect(await ok.json()).toEqual(sampleSnapshot);
      expect(snapshotCalls).toEqual(["iphone-1"]);

      const rotate = await handler.handler(
        new Request("http://127.0.0.1/api/private-push/widget-token", {
          method: "POST",
          headers: {
            authorization: "Bearer t3w1.valid.sig",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            widgetPushToken: "ab".repeat(32),
            widgetKinds: ["WorkspaceStatus", "SubscriptionUsage"],
            apsEnvironment: "production",
            bundleId: "ai.renaissancemind.bottega",
          }),
        }),
      );
      expect(rotate.status).toBe(200);
      expect(tokenUpdates).toEqual([
        {
          deviceId: "iphone-1",
          input: {
            widgetPushToken: "ab".repeat(32),
            widgetKinds: ["WorkspaceStatus", "SubscriptionUsage"],
            apsEnvironment: "production",
            bundleId: "ai.renaissancemind.bottega",
          },
        },
      ]);
    } finally {
      await handler.dispose();
    }
  });
});

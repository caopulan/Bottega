import { AuthOrchestrationReadScope, EnvironmentHttpApi } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as HttpEffect from "effect/http/HttpEffect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import {
  annotateEnvironmentRequest,
  failEnvironmentAuthInvalid,
  failEnvironmentInternal,
  failEnvironmentInvalidRequest,
  failEnvironmentScopeRequired,
} from "../auth/http.ts";
import * as PrivatePushService from "./PrivatePushService.ts";

const NO_STORE_HEADERS = {
  "cache-control": "private, no-store",
  pragma: "no-cache",
} as const;

const appendNoStoreHeaders = HttpEffect.appendPreResponseHandler((_request, response) =>
  Effect.succeed(HttpServerResponse.setHeaders(response, NO_STORE_HEADERS)),
);

function extractBearerToken(authorization: string | undefined): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1] ?? null;
}

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "privatePush",
  Effect.fnUntraced(function* (handlers) {
    const privatePush = yield* PrivatePushService.PrivatePushService;
    const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;

    const authenticateWidgetRequest = Effect.fn("environment.privatePush.authenticate")(function* (
      allowSessionFallback: boolean,
    ) {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const bearer = extractBearerToken(request.headers.authorization);
      if (bearer?.startsWith("t3w1.")) {
        const verified = yield* privatePush.verifyWidgetSnapshotBearer(bearer);
        if (verified !== null) {
          return { kind: "widget_token" as const, deviceId: verified.deviceId };
        }
        return yield* failEnvironmentAuthInvalid("invalid_credential");
      }

      if (!allowSessionFallback) {
        return yield* failEnvironmentAuthInvalid(
          bearer ? "invalid_credential" : "missing_credential",
        );
      }

      const session = yield* serverAuth.authenticateHttpRequest(request).pipe(
        Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
          failEnvironmentAuthInvalid(
            EnvironmentAuth.serverAuthCredentialReason(error),
            EnvironmentAuth.serverAuthDpopFailureReason(error),
          ),
        ),
        Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
          failEnvironmentInternal("internal_error", error),
        ),
      );
      if (!session.scopes.includes(AuthOrchestrationReadScope)) {
        return yield* failEnvironmentScopeRequired(AuthOrchestrationReadScope);
      }
      return { kind: "session" as const, deviceId: undefined };
    });

    return handlers
      .handle(
        "widgetSnapshot",
        Effect.fn("environment.privatePush.widgetSnapshot")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* appendNoStoreHeaders;
          const caller = yield* authenticateWidgetRequest(true);
          return yield* privatePush
            .getWidgetSnapshot(caller.deviceId)
            .pipe(Effect.catch((cause) => failEnvironmentInternal("internal_error", cause)));
        }),
      )
      .handle(
        "updateWidgetToken",
        Effect.fn("environment.privatePush.updateWidgetToken")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* appendNoStoreHeaders;
          const caller = yield* authenticateWidgetRequest(false);
          if (caller.kind !== "widget_token") {
            return yield* failEnvironmentAuthInvalid("invalid_credential");
          }
          return yield* privatePush.updateWidgetTokenForDevice(caller.deviceId, args.payload).pipe(
            Effect.catchTags({
              PrivatePushRpcError: (error) =>
                error.code === "invalid_config"
                  ? failEnvironmentInvalidRequest("invalid_command")
                  : failEnvironmentInternal("internal_error", error),
            }),
          );
        }),
      );
  }),
);

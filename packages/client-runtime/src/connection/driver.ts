import { msg } from "gt-i18n";
import { translatableDetail } from "../errors/translatable.ts";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";

import type { ConnectionCatalogEntry, ConnectionRoute } from "./catalog.ts";
import type {
  ConnectionAttemptError,
  ConnectionAttemptStage,
  PreparedConnection,
} from "./model.ts";
import { ConnectionTransientError } from "./model.ts";
import {
  environmentMismatchError,
  isHostCredentialRefusal,
  mapRemoteEnvironmentError,
} from "./errors.ts";
import * as ConnectionResolver from "./resolver.ts";
import {
  connectionRouteId,
  connectionRoutes,
  isPairedTailnetRoute,
  routeEntry,
  routeHttpBaseUrl,
  routeKeepsItsHost,
  sendsTokenInClear,
  usableRoutes,
} from "./routes.ts";
import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as RpcSession from "../rpc/session.ts";
import type { EnvironmentId, ExecutionEnvironmentDescriptor } from "@renaissancemind/contracts";
import { fetchRemoteEnvironmentDescriptor } from "../environment/descriptor.ts";

export type ConnectionDriverProgress =
  | {
      readonly stage: "preparing";
    }
  | {
      readonly stage: Exclude<ConnectionAttemptStage, "preparing">;
      readonly prepared: PreparedConnection;
      readonly session?: RpcSession.RpcSession;
    };

export interface RouteConnection {
  readonly prepared: PreparedConnection;
  readonly session: RpcSession.RpcSession;
}

export type OpenPreparedRoute = Effect.Effect<RouteConnection, ConnectionAttemptError, Scope.Scope>;

export interface EnvironmentConnectionLease extends RouteConnection {
  /** Saved routes whose host refused this device's credential before another route connected. */
  readonly refusedRouteIds: ReadonlyArray<string>;
}

export type RouteCheck = "answered" | "silent" | "unchecked";
/**
 * "unprepared" means the route answered its check but could not be prepared;
 * "refused" means its host refused this device's credential.
 */
export type RoutePreflight = "ready" | "refused" | "unprepared" | "silent" | "unchecked";

const ROUTE_CHECK_TIMEOUT_MS = 2_500;
// Preferred direct routes share one head start, so a relay connection does not
// wait the full probe timeout for a LAN the device has already left. A route
// that misses it connects over relay, then upgrades with a second reconnect.
const ROUTE_CHECK_HEAD_START_MS = 500;
const TAILNET_HEAD_START_MS = 100;

type ShouldPrepare = (checkMs: number) => Effect.Effect<boolean>;
type DescriptorResult = Result.Result<ExecutionEnvironmentDescriptor, ConnectionAttemptError>;

export class ConnectionDriver extends Context.Service<
  ConnectionDriver,
  {
    readonly connect: (
      entry: ConnectionCatalogEntry,
      reportProgress: (progress: ConnectionDriverProgress) => Effect.Effect<void>,
    ) => Effect.Effect<EnvironmentConnectionLease, ConnectionAttemptError, Scope.Scope>;
    readonly preflight: (
      entry: ConnectionCatalogEntry,
      route: ConnectionRoute,
      onPrepared?: (open: OpenPreparedRoute) => void,
      shouldPrepare?: ShouldPrepare,
    ) => Effect.Effect<RoutePreflight>;
    /** Asks the host behind a live session to answer a fresh request on the session's own origin. */
    readonly checkHost: (prepared: PreparedConnection) => Effect.Effect<RouteCheck>;
  }
>()("@renaissancemind/client-runtime/connection/driver/ConnectionDriver") {}

export const connectOverRoutes = Effect.fn("ConnectionDriver.connectOverRoutes")(function* <R>(
  entry: ConnectionCatalogEntry,
  checkRoute: (route: ConnectionRoute, fullRead: boolean) => Effect.Effect<RouteCheck>,
  connectRoute: (
    route: ConnectionRoute,
  ) => Effect.Effect<RouteConnection, ConnectionAttemptError, R | Scope.Scope>,
) {
  const routes = usableRoutes(entry);
  const attemptScope = yield* Scope.Scope;
  let transient: ConnectionAttemptError | undefined;
  let blocked: ConnectionAttemptError | undefined;
  const refusedRouteIds: Array<string> = [];
  // Each route gets its own scope so a half-open session closes before the next try.
  const attempt = Effect.fnUntraced(function* (route: ConnectionRoute) {
    const routeScope = yield* Scope.fork(attemptScope);
    const result = yield* connectRoute(route).pipe(
      Scope.provide(routeScope),
      Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : Scope.close(routeScope, exit))),
      Effect.result,
    );
    if (result._tag === "Failure") {
      if (result.failure._tag === "ConnectionTransientError") transient ??= result.failure;
      else blocked ??= result.failure;
      if (isHostCredentialRefusal(result.failure))
        refusedRouteIds.push(connectionRouteId(route.target));
    }
    return result;
  });
  if (routes.length === 1) {
    const result = yield* attempt(routes[0]!);
    if (result._tag === "Failure") return yield* result.failure;
    return { ...result.success, refusedRouteIds };
  }
  const tailnetOnly = routes.every(isPairedTailnetRoute);
  const checks = yield* Effect.forEach(routes, (route) =>
    Effect.forkChild(checkRoute(route, tailnetOnly)),
  );
  const headStart = yield* Effect.forkChild(
    Effect.sleep(tailnetOnly ? TAILNET_HEAD_START_MS : ROUTE_CHECK_HEAD_START_MS),
  );
  const silent: Array<{ readonly route: ConnectionRoute; readonly index: number }> = [];
  for (const [index, route] of routes.entries()) {
    const check = yield* Effect.raceFirst(
      Fiber.join(checks[index]!),
      Fiber.join(headStart).pipe(Effect.as<RouteCheck>("silent")),
    );
    if (check === "silent") {
      silent.push({ route, index });
      continue;
    }
    const result = yield* attempt(route);
    if (result._tag === "Success") return { ...result.success, refusedRouteIds };
    // An incompatible server is the same server on every route.
    if (result.failure.reason === "unsupported") return yield* result.failure;
  }
  const stillSilent: typeof silent = [];
  while (silent.length > 0) {
    const { candidate, position, check } = yield* Effect.raceAllFirst(
      silent.map((candidate, position) =>
        Fiber.join(checks[candidate.index]!).pipe(
          Effect.map((check) => ({ candidate, position, check })),
        ),
      ),
    );
    silent.splice(position, 1);
    if (check === "silent") {
      stillSilent.push(candidate);
      continue;
    }
    const result = yield* attempt(candidate.route);
    if (result._tag === "Success") return { ...result.success, refusedRouteIds };
    if (result.failure.reason === "unsupported") return yield* result.failure;
  }
  stillSilent.sort((left, right) => left.index - right.index);
  for (const { route } of stillSilent) {
    // A route still silent after its whole check can hold the attempt open far
    // longer than the check did. Once another route failed in a way that
    // retries, the retry reaches it sooner than waiting here would.
    if (transient !== undefined) break;
    const result = yield* attempt(route);
    if (result._tag === "Success") return { ...result.success, refusedRouteIds };
    if (result.failure.reason === "unsupported") return yield* result.failure;
    // A route that never answered cannot explain why a host that answered refused.
    if (blocked !== undefined) transient = undefined;
  }
  return yield* (
    transient ??
    blocked ??
    new ConnectionTransientError({
      reason: "endpoint-unavailable",
      ...translatableDetail(
        msg("{host} did not answer on any saved route.", { host: entry.target.label }),
      ),
    })
  );
});

export const preflightRoute = Effect.fnUntraced(function* (
  check: Effect.Effect<RouteCheck>,
  prepare: Effect.Effect<unknown, ConnectionAttemptError>,
  shouldPrepare?: ShouldPrepare,
): Effect.fn.Return<RoutePreflight> {
  const [duration, result] = yield* Effect.timed(check);
  if (result !== "answered") return result;
  if (shouldPrepare && !(yield* shouldPrepare(Duration.toMillis(duration)))) return "unprepared";
  return yield* prepare.pipe(
    Effect.as<RoutePreflight>("ready"),
    Effect.catch((error) =>
      Effect.succeed<RoutePreflight>(isHostCredentialRefusal(error) ? "refused" : "unprepared"),
    ),
  );
});

/** @public */
export const make = Effect.gen(function* () {
  const resolver = yield* ConnectionResolver.ConnectionResolver;
  const sessions = yield* RpcSession.RpcSessionFactory;
  const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
  const httpClient = yield* HttpClient.HttpClient;
  const inFlightDescriptorChecks = new Map<
    string,
    Deferred.Deferred<DescriptorResult, "interrupted">
  >();

  const runDescriptorFetch = (
    httpBaseUrl: string,
    environmentId: EnvironmentId,
    fullRead: boolean,
  ): Effect.Effect<DescriptorResult> =>
    Effect.suspend(() => {
      const key = `${httpBaseUrl}\0${environmentId}`;
      const existing = inFlightDescriptorChecks.get(key);
      if (existing !== undefined) {
        return Deferred.await(existing).pipe(
          Effect.catch(() => runDescriptorFetch(httpBaseUrl, environmentId, fullRead)),
        );
      }
      return Effect.gen(function* () {
        const deferred = yield* Deferred.make<DescriptorResult, "interrupted">();
        inFlightDescriptorChecks.set(key, deferred);
        return yield* fetchRemoteEnvironmentDescriptor({
          httpBaseUrl,
          ...(fullRead ? {} : { timeoutMs: ROUTE_CHECK_TIMEOUT_MS }),
        }).pipe(
          Effect.mapError((error) => mapRemoteEnvironmentError(error)),
          Effect.filterOrFail(
            (descriptor) => descriptor.environmentId === environmentId,
            (descriptor) =>
              environmentMismatchError({
                expected: environmentId,
                actual: descriptor.environmentId,
              }),
          ),
          Effect.result,
          // A cached descriptor would answer for a host that cannot be reached.
          Effect.provideService(FetchHttpClient.RequestInit, { cache: "no-store" }),
          Effect.provideService(HttpClient.HttpClient, httpClient),
          Effect.onExit((exit) =>
            Effect.suspend(() => {
              if (inFlightDescriptorChecks.get(key) === deferred) {
                inFlightDescriptorChecks.delete(key);
              }
              return Exit.isSuccess(exit)
                ? Deferred.succeed(deferred, exit.value)
                : Deferred.fail(deferred, "interrupted" as const);
            }).pipe(Effect.asVoid),
          ),
        );
      });
    });

  // The descriptor is public, so this sends no credential to whatever
  // answers at a saved LAN address on a different network.
  const checkDescriptor = (
    httpBaseUrl: string,
    environmentId: EnvironmentId,
    keepsItsHost: boolean,
    onChecked?: (result: DescriptorResult) => void,
    fullRead = false,
  ) =>
    runDescriptorFetch(httpBaseUrl, environmentId, fullRead).pipe(
      // The connect this check leads to skips its own read. Every answer, even a
      // failure, replaces what an older check remembered.
      Effect.tap((result) =>
        remote.rememberCheckedDescriptor(httpBaseUrl, Result.getSuccess(result), keepsItsHost),
      ),
      Effect.map((result): RouteCheck => {
        onChecked?.(result);
        return Result.isSuccess(result) ? "answered" : "silent";
      }),
    );

  const checkRoute = (
    entry: ConnectionCatalogEntry,
    route: ConnectionRoute,
    onChecked: (result: DescriptorResult) => void,
    fullRead = false,
  ) => {
    const httpBaseUrl = routeHttpBaseUrl(route);
    if (httpBaseUrl === null) return Effect.succeed<RouteCheck>("unchecked");
    return checkDescriptor(
      httpBaseUrl,
      entry.target.environmentId,
      routeKeepsItsHost(route),
      onChecked,
      fullRead,
    ).pipe(
      Effect.withSpan("ConnectionDriver.checkRoute", {
        attributes: { "connection.target.kind": route.target._tag },
      }),
    );
  };

  const checkHost = (prepared: PreparedConnection) =>
    checkDescriptor(
      prepared.httpBaseUrl,
      prepared.environmentId,
      prepared.httpBaseUrl.startsWith("https:"),
    ).pipe(
      Effect.withSpan("ConnectionDriver.checkHost", {
        attributes: { "connection.target.kind": prepared.target._tag },
      }),
    );

  const openPrepared = Effect.fnUntraced(function* (
    prepared: PreparedConnection,
    reportProgress: (progress: ConnectionDriverProgress) => Effect.Effect<void>,
  ) {
    yield* reportProgress({ stage: "opening", prepared });
    const session = yield* sessions.connect(prepared);
    yield* reportProgress({ stage: "synchronizing", prepared, session });
    yield* session.ready;
    // The server closes a socket when its session expires, unless the same key renewed it.
    if (prepared.httpAuthorization?._tag === "Dpop") {
      yield* remote
        .renewDpopBeforeExpiry({
          expectedEnvironmentId: prepared.environmentId,
          expiresAtEpochMs: prepared.httpAuthorization.expiresAtEpochMs,
          ...(prepared.httpAuthorization.directConnection
            ? { directConnection: prepared.httpAuthorization.directConnection }
            : {}),
        })
        .pipe(
          Effect.catch((error) =>
            Effect.logWarning("Could not renew the connection's credential.", { error }),
          ),
          Effect.forkScoped,
        );
    }
    return { prepared, session } satisfies RouteConnection;
  });

  const connect = Effect.fn("ConnectionDriver.connect")(function* (
    entry: ConnectionCatalogEntry,
    reportProgress: (progress: ConnectionDriverProgress) => Effect.Effect<void>,
  ) {
    const target = entry.target;
    yield* Effect.annotateCurrentSpan({
      "connection.environment.id": target.environmentId,
      "connection.target.kind": target._tag,
      "connection.route.count": connectionRoutes(entry).length,
    });
    yield* reportProgress({ stage: "preparing" });
    // Scoped to this single connect attempt so plain HTTP routes skip the
    // immediate duplicate descriptor fetch without caching across attempts.
    const checked = new Map<ConnectionRoute, DescriptorResult>();
    return yield* connectOverRoutes(
      entry,
      (route, fullRead) =>
        checkRoute(
          entry,
          route,
          (result) => {
            // A full read has already spent the discovery budget. Only short
            // reachability probes get a second chance after a failure.
            if (fullRead || Result.isSuccess(result)) checked.set(route, result);
          },
          fullRead,
        ),
      Effect.fnUntraced(function* (route) {
        yield* reportProgress({ stage: "preparing" });
        const result = checked.get(route);
        checked.delete(route);
        if (result && Result.isFailure(result)) return yield* result.failure;
        const prepared = yield* resolver.prepare(
          routeEntry(entry, route),
          result ? { verifiedDescriptor: result.success } : undefined,
        );
        return yield* openPrepared(prepared, reportProgress);
      }),
    );
  });

  const preflight: ConnectionDriver["Service"]["preflight"] = (
    entry,
    route,
    onPrepared,
    shouldPrepare,
  ) => {
    let verifiedDescriptor: ExecutionEnvironmentDescriptor | undefined;
    return preflightRoute(
      sendsTokenInClear(connectionRoutes(entry), route)
        ? Effect.succeed("silent" as const)
        : checkRoute(entry, route, (result) => {
            if (Result.isSuccess(result)) verifiedDescriptor = result.success;
          }),
      Effect.suspend(() => {
        const descriptor = verifiedDescriptor;
        verifiedDescriptor = undefined;
        return resolver
          .prepare(
            routeEntry(entry, route),
            descriptor ? { verifiedDescriptor: descriptor } : undefined,
          )
          .pipe(
            Effect.tap((prepared) =>
              Effect.sync(() => onPrepared?.(openPrepared(prepared, () => Effect.void))),
            ),
          );
      }),
      shouldPrepare,
    ).pipe(Effect.withSpan("ConnectionDriver.preflight"));
  };

  return ConnectionDriver.of({ connect, preflight, checkHost });
});

export const layer = Layer.effect(ConnectionDriver, make);

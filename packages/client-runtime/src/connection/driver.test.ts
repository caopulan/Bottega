import { EnvironmentId, type ExecutionEnvironmentDescriptor } from "@renaissancemind/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as TestClock from "effect/testing/TestClock";

import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as RpcSession from "../rpc/session.ts";
import { BearerConnectionProfile, type ConnectionCatalogEntry } from "./catalog.ts";
import * as ConnectionDriver from "./driver.ts";
import {
  BearerConnectionTarget,
  ConnectionBlockedError,
  ConnectionTransientError,
  SshConnectionTarget,
  type PreparedConnection,
} from "./model.ts";
import * as ConnectionResolver from "./resolver.ts";

const sshTarget = (connectionId: string) =>
  new SshConnectionTarget({
    environmentId: EnvironmentId.make("environment-1"),
    label: "Test environment",
    connectionId,
  });

const ENTRY: ConnectionCatalogEntry = {
  target: sshTarget("ssh-first"),
  profile: Option.none(),
  enabled: true,
  alternateRoutes: [{ target: sshTarget("ssh-second"), profile: Option.none() }],
};

describe("ConnectionDriver", () => {
  it.effect("reports preparing before each route it prepares", () =>
    Effect.gen(function* () {
      const stages = yield* Ref.make<ReadonlyArray<string>>([]);
      const driver = yield* ConnectionDriver.make.pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.mock(ConnectionResolver.ConnectionResolver)({
              prepare: (entry) =>
                Effect.succeed({
                  environmentId: entry.target.environmentId,
                  label: entry.target.label,
                  httpBaseUrl: "http://127.0.0.1:1",
                  socketUrl: "ws://127.0.0.1:1/ws",
                  httpAuthorization: null,
                  target: entry.target,
                } satisfies PreparedConnection),
            }),
            Layer.mock(RpcSession.RpcSessionFactory)({
              connect: () =>
                Effect.fail(
                  new ConnectionTransientError({ reason: "transport", detail: "Socket closed." }),
                ),
            }),
            Layer.mock(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization)({}),
            // SSH routes have no HTTP check, so the driver never sends a request.
            FetchHttpClient.layer,
          ),
        ),
      );

      yield* driver
        .connect(ENTRY, (progress) => Ref.update(stages, (all) => [...all, progress.stage]))
        .pipe(Effect.scoped, Effect.flip);

      expect(yield* Ref.get(stages)).toEqual([
        "preparing",
        "preparing",
        "opening",
        "preparing",
        "opening",
      ]);
    }),
  );

  it.effect("a silent route's network failure does not hide an answered route's refusal", () =>
    Effect.gen(function* () {
      const refused = new ConnectionBlockedError({
        reason: "authentication",
        hop: "server",
        detail: "Session token revoked.",
      });
      const attempted: Array<string> = [];
      const error = yield* ConnectionDriver.connectOverRoutes(
        ENTRY,
        (route) =>
          Effect.succeed<ConnectionDriver.RouteCheck>(
            route.target === ENTRY.target ? "answered" : "silent",
          ),
        (route) => {
          attempted.push(route.target.label);
          return route.target === ENTRY.target
            ? Effect.fail(refused)
            : Effect.fail(
                new ConnectionTransientError({ reason: "transport", detail: "Timed out." }),
              );
        },
      ).pipe(Effect.scoped, Effect.flip);

      // A refusal does not retry, so the silent route still gets its chance to connect.
      expect(attempted).toHaveLength(2);
      expect(error).toBe(refused);
    }),
  );

  it.effect("connects over a late-answering route without waiting for still-silent routes", () =>
    Effect.gen(function* () {
      const environment = { environmentId: EnvironmentId.make("environment-1"), label: "Host" };
      const dead = new BearerConnectionTarget({ ...environment, connectionId: "dead-tailnet" });
      const slow = new BearerConnectionTarget({ ...environment, connectionId: "slow-lan" });
      const connection = {
        prepared: { target: slow } as PreparedConnection,
        session: {} as RpcSession.RpcSession,
      };
      let deadCheckInterrupted = false;
      const attempted: Array<string> = [];

      const fiber = yield* ConnectionDriver.connectOverRoutes(
        {
          target: dead,
          profile: Option.none(),
          enabled: true,
          alternateRoutes: [{ target: slow, profile: Option.none() }],
        },
        (route) =>
          route.target === dead
            ? Effect.sleep("2500 millis").pipe(
                Effect.as<ConnectionDriver.RouteCheck>("silent"),
                Effect.onInterrupt(() =>
                  Effect.sync(() => {
                    deadCheckInterrupted = true;
                  }),
                ),
              )
            : Effect.sleep("600 millis").pipe(Effect.as<ConnectionDriver.RouteCheck>("answered")),
        (route) => {
          attempted.push(route.target === dead ? "dead-tailnet" : "slow-lan");
          return Effect.succeed(connection);
        },
      ).pipe(Effect.scoped, Effect.forkChild);

      yield* TestClock.adjust("600 millis");

      const exit = fiber.pollUnsafe();
      expect(exit && Exit.isSuccess(exit) ? exit.value.prepared : undefined).toBe(
        connection.prepared,
      );
      expect(attempted).toEqual(["slow-lan"]);
      expect(deadCheckInterrupted).toBe(true);
    }),
  );

  it.effect(
    "preserves priority across already-answered late routes and drains after a late failure",
    () =>
      Effect.gen(function* () {
        const environment = { environmentId: EnvironmentId.make("environment-1"), label: "Host" };
        const firstLate = new BearerConnectionTarget({
          ...environment,
          connectionId: "first-late",
        });
        const secondLate = new BearerConnectionTarget({
          ...environment,
          connectionId: "second-late",
        });
        const stillSilent = new BearerConnectionTarget({
          ...environment,
          connectionId: "still-silent",
        });
        const unchecked = new BearerConnectionTarget({ ...environment, connectionId: "unchecked" });
        const connection = {
          prepared: { target: secondLate } as PreparedConnection,
          session: {} as RpcSession.RpcSession,
        };
        const attempted: Array<string> = [];

        const fiber = yield* ConnectionDriver.connectOverRoutes(
          {
            target: firstLate,
            profile: Option.none(),
            enabled: true,
            alternateRoutes: [
              { target: secondLate, profile: Option.none() },
              { target: stillSilent, profile: Option.none() },
              { target: unchecked, profile: Option.none() },
            ],
          },
          (route) => {
            if (route.target === unchecked)
              return Effect.succeed<ConnectionDriver.RouteCheck>("unchecked");
            if (route.target === firstLate)
              return Effect.sleep("600 millis").pipe(
                Effect.as<ConnectionDriver.RouteCheck>("answered"),
              );
            if (route.target === secondLate)
              return Effect.sleep("550 millis").pipe(
                Effect.as<ConnectionDriver.RouteCheck>("answered"),
              );
            return Effect.sleep("2500 millis").pipe(
              Effect.as<ConnectionDriver.RouteCheck>("silent"),
            );
          },
          (route) => {
            if (route.target === unchecked) {
              attempted.push("unchecked");
              return Effect.sleep("300 millis").pipe(
                Effect.andThen(
                  Effect.fail(
                    new ConnectionTransientError({
                      reason: "transport",
                      detail: "Unchecked route unavailable.",
                    }),
                  ),
                ),
              );
            }
            if (route.target === firstLate) {
              attempted.push("first-late");
              return Effect.fail(
                new ConnectionTransientError({
                  reason: "transport",
                  detail: "First route failed.",
                }),
              );
            }
            attempted.push("second-late");
            return Effect.succeed(connection);
          },
        ).pipe(Effect.scoped, Effect.forkChild);

        yield* TestClock.adjust("800 millis");

        const exit = fiber.pollUnsafe();
        expect(exit && Exit.isSuccess(exit) ? exit.value.prepared : undefined).toBe(
          connection.prepared,
        );
        expect(attempted).toEqual(["unchecked", "first-late", "second-late"]);
      }),
  );

  it.effect(
    "shares the descriptor deadline across paired routes without restarting silent reads",
    () =>
      Effect.gen(function* () {
        const environmentId = EnvironmentId.make("slow-remote");
        const route = (connectionId: string) => ({
          target: new BearerConnectionTarget({ environmentId, label: "Remote", connectionId }),
          profile: Option.some(
            new BearerConnectionProfile({
              environmentId,
              label: "Remote",
              connectionId,
              network: "tailscale",
              httpBaseUrl: `https://${connectionId}.example.test`,
              wsBaseUrl: `wss://${connectionId}.example.test/ws`,
            }),
          ),
        });
        let prepares = 0;
        let wrongHost = false;
        const fakeFetch: typeof fetch = (_, init) =>
          wrongHost
            ? Promise.resolve(
                Response.json({
                  environmentId: "different-remote",
                  label: "Other",
                  platform: { os: "darwin", arch: "arm64", machine: "laptop" },
                  serverVersion: "0.1.46",
                  orchestrationProtocolVersion: 2,
                  capabilities: { repositoryIdentity: true },
                }),
              )
            : new Promise((_, reject) => {
                init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
                  once: true,
                });
              });
        const driver = yield* ConnectionDriver.make.pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.mock(ConnectionResolver.ConnectionResolver)({
                prepare: () => {
                  prepares++;
                  return Effect.never;
                },
              }),
              Layer.mock(RpcSession.RpcSessionFactory)({}),
              Layer.mock(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization)({
                rememberCheckedDescriptor: () => Effect.void,
              }),
              FetchHttpClient.layer.pipe(
                Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fakeFetch)),
              ),
            ),
          ),
        );
        const connect = driver
          .connect(
            { ...route("first"), enabled: true, alternateRoutes: [route("other")] },
            () => Effect.void,
          )
          .pipe(Effect.scoped, Effect.flip);
        const result = yield* Effect.forkChild(connect);
        yield* TestClock.adjust("10 seconds");
        expect(prepares).toBe(0);
        const exit = result.pollUnsafe();
        expect(exit && Exit.isSuccess(exit) && exit.value.reason).toBe("timeout");
        wrongHost = true;
        expect((yield* connect).reason).toBe("configuration");
        expect(prepares).toBe(0);
      }),
  );

  it.effect(
    "forwards a plain HTTP route check descriptor once to prepare without cross-attempt caching",
    () =>
      Effect.gen(function* () {
        const environmentId = EnvironmentId.make("environment-plain-http");
        const httpBaseUrl = "http://100.83.192.74:3773";
        const wsBaseUrl = "ws://100.83.192.74:3773/ws";
        const descriptor: ExecutionEnvironmentDescriptor = {
          environmentId,
          label: "M4",
          platform: { os: "darwin", arch: "arm64", machine: "laptop" },
          serverVersion: "0.1.46",
          orchestrationProtocolVersion: 2,
          capabilities: { repositoryIdentity: true },
        };
        let descriptorFetches = 0;
        const seenVerified: Array<ExecutionEnvironmentDescriptor | undefined> = [];
        const rememberedFlags: Array<boolean> = [];
        const httpEntry: ConnectionCatalogEntry = {
          target: new BearerConnectionTarget({
            environmentId,
            label: "M4",
            connectionId: "tailscale-http",
          }),
          profile: Option.some(
            new BearerConnectionProfile({
              connectionId: "tailscale-http",
              environmentId,
              label: "M4",
              httpBaseUrl,
              wsBaseUrl,
              network: "tailscale",
            }),
          ),
          enabled: true,
          alternateRoutes: [{ target: sshTarget("ssh-fallback"), profile: Option.none() }],
        };
        const fakeFetch: typeof fetch = async () => {
          descriptorFetches++;
          return Response.json(descriptor);
        };
        const driver = yield* ConnectionDriver.make.pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.mock(ConnectionResolver.ConnectionResolver)({
                prepare: (entry, options) => {
                  seenVerified.push(options?.verifiedDescriptor);
                  return Effect.succeed({
                    environmentId: entry.target.environmentId,
                    label: entry.target.label,
                    httpBaseUrl,
                    socketUrl: wsBaseUrl,
                    httpAuthorization: null,
                    target: entry.target,
                  } satisfies PreparedConnection);
                },
              }),
              Layer.mock(RpcSession.RpcSessionFactory)({
                connect: () =>
                  Effect.succeed({
                    ready: Effect.void,
                  } as unknown as RpcSession.RpcSession),
              }),
              Layer.mock(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization)({
                rememberCheckedDescriptor: (_url, _descriptor, keepsItsHost) =>
                  Effect.sync(() => {
                    rememberedFlags.push(keepsItsHost);
                  }),
              }),
              FetchHttpClient.layer.pipe(
                Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fakeFetch)),
              ),
            ),
          ),
        );

        yield* driver.connect(httpEntry, () => Effect.void).pipe(Effect.scoped);
        yield* driver.connect(httpEntry, () => Effect.void).pipe(Effect.scoped);

        // Plain HTTP still passes keepsItsHost=false, fetches once per attempt, and forwards it to prepare.
        expect(rememberedFlags).toEqual([false, false]);
        expect(descriptorFetches).toBe(2);
        expect(seenVerified.map((d) => d?.environmentId)).toEqual([environmentId, environmentId]);

        const upgrades: ConnectionDriver.OpenPreparedRoute[] = [];
        expect(yield* driver.preflight(httpEntry, httpEntry, (open) => upgrades.push(open))).toBe(
          "ready",
        );
        expect(upgrades).toHaveLength(1);
        const upgrade = yield* Effect.scoped(upgrades[0]!);
        expect(upgrade.prepared.target).toBe(httpEntry.target);
        expect(descriptorFetches).toBe(3);
        expect(seenVerified).toHaveLength(3);
        expect(seenVerified[2]?.environmentId).toBe(environmentId);
      }),
  );

  it.effect("coalesces concurrent descriptor probes to the same host into one HTTP request", () =>
    Effect.gen(function* () {
      const environmentId = EnvironmentId.make("environment-coalesce");
      const httpBaseUrl = "https://same-host.example.test";
      const wsBaseUrl = "wss://same-host.example.test/ws";
      const descriptor: ExecutionEnvironmentDescriptor = {
        environmentId,
        label: "M1",
        platform: { os: "darwin", arch: "arm64", machine: "laptop" },
        serverVersion: "0.1.52",
        orchestrationProtocolVersion: 2,
        capabilities: { repositoryIdentity: true },
      };
      let descriptorFetches = 0;
      let resolveFetch: (() => void) | undefined;
      const fakeFetch: typeof fetch = () => {
        descriptorFetches++;
        return new Promise<Response>((resolve) => {
          resolveFetch = () => resolve(Response.json(descriptor));
        });
      };
      const route = (connectionId: string): ConnectionCatalogEntry => ({
        target: new BearerConnectionTarget({ environmentId, label: "M1", connectionId }),
        profile: Option.some(
          new BearerConnectionProfile({
            connectionId,
            environmentId,
            label: "M1",
            httpBaseUrl,
            wsBaseUrl,
            network: "tailscale",
          }),
        ),
        enabled: true,
      });
      const driver = yield* ConnectionDriver.make.pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.mock(ConnectionResolver.ConnectionResolver)({
              prepare: (entry) =>
                Effect.succeed({
                  environmentId: entry.target.environmentId,
                  label: entry.target.label,
                  httpBaseUrl,
                  socketUrl: wsBaseUrl,
                  httpAuthorization: null,
                  target: entry.target,
                } satisfies PreparedConnection),
            }),
            Layer.mock(RpcSession.RpcSessionFactory)({
              connect: () =>
                Effect.succeed({
                  ready: Effect.void,
                } as unknown as RpcSession.RpcSession),
            }),
            Layer.mock(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization)({
              rememberCheckedDescriptor: () => Effect.void,
            }),
            FetchHttpClient.layer.pipe(
              Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fakeFetch)),
            ),
          ),
        ),
      );

      const prepared: PreparedConnection = {
        environmentId,
        label: "M1",
        httpBaseUrl,
        socketUrl: wsBaseUrl,
        httpAuthorization: null,
        target: route("first").target,
      };
      const hostFiber = yield* Effect.forkChild(driver.checkHost(prepared));
      const connectFiber = yield* Effect.forkChild(
        driver
          .connect({ ...route("first"), alternateRoutes: [route("duplicate")] }, () => Effect.void)
          .pipe(Effect.scoped),
      );
      yield* Effect.yieldNow;
      yield* Effect.yieldNow;
      expect(descriptorFetches).toBe(1);
      resolveFetch?.();
      expect(yield* Fiber.join(hostFiber)).toBe("answered");
      const lease = yield* Fiber.join(connectFiber);
      expect(lease.prepared.environmentId).toBe(environmentId);
      expect(descriptorFetches).toBe(1);
    }),
  );
});

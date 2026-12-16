import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  PEER_LINK_SURFACE_PEERS_ROUTE,
  PEER_LINK_SURFACE_RPC_ROUTE,
  PeerLinkError,
  type PeerLinkSummary,
  RemoteSurfaceControlConflictError,
  RemoteSurfacePermissionDeniedError,
  ThreadId,
} from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as MacSurfaceHost from "./MacSurfaceHost.ts";
import * as SurfaceService from "./SurfaceService.ts";

const macA = EnvironmentId.make("env-mac-a");
const macB = EnvironmentId.make("env-mac-b");
const macC = EnvironmentId.make("env-mac-c");
const macReadOnly = EnvironmentId.make("env-mac-ro");
const thread1 = ThreadId.make("thread-surface-1");

function makeHostLayer(label: string, actionsLog: Array<string> = []) {
  return Layer.succeed(MacSurfaceHost.SurfaceHost, {
    hostPlatform: "darwin",
    supported: true,
    unavailableReason: undefined,
    permissions: Effect.succeed({
      screenRecording: "granted" as const,
      accessibility: "granted" as const,
      guiSessionAvailable: true,
    }),
    requestPermission: () => Effect.void,
    catalog: () =>
      Effect.succeed({
        permissions: {
          screenRecording: "granted" as const,
          accessibility: "granted" as const,
          guiSessionAvailable: true,
        },
        apps: [
          {
            appId: "com.tencent.xinWeChat",
            name: "WeChat",
            running: true,
            active: true,
            windowCount: 2,
          },
          {
            appId: "com.apple.Terminal",
            name: "Terminal",
            running: true,
            active: false,
            windowCount: 1,
          },
        ],
        windows: [
          {
            windowId: `${label}-win-1`,
            appId: "com.tencent.xinWeChat",
            appName: "WeChat",
            title: `WeChat Main (${label})`,
            role: "main" as const,
            modal: false,
            onScreen: true,
            bounds: { x: 0, y: 0, width: 1280, height: 800 },
            scaleFactor: 2,
          },
          {
            windowId: `${label}-win-2`,
            appId: "com.tencent.xinWeChat",
            appName: "WeChat",
            title: `WeChat Image (${label})`,
            role: "dialog" as const,
            modal: false,
            onScreen: true,
            bounds: { x: 80, y: 80, width: 800, height: 600 },
            scaleFactor: 2,
          },
        ],
        displays: [
          {
            displayId: `${label}-disp-1`,
            name: `${label} Retina Display`,
            width: 2880,
            height: 1800,
            scaleFactor: 2,
            isMain: true,
          },
        ],
      }),
    launchApp: (appId) => {
      actionsLog.push(`launch:${label}:${appId}`);
      return Effect.succeed({ appId, name: appId === "com.tencent.xinWeChat" ? "WeChat" : appId });
    },
    snapshot: () =>
      Effect.succeed({
        width: 1280,
        height: 800,
        pngBase64:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        windowTitle: `WeChat Main (${label})`,
        truncated: false,
        nodes: [
          {
            id: "@e1",
            parentId: null,
            role: "AXButton",
            title: "Send",
            enabled: true,
            focused: false,
            editable: false,
            bounds: { x: 0.85, y: 0.9, width: 0.1, height: 0.05 },
          },
        ],
      }),
    act: ({ action }) => {
      actionsLog.push(`act:${label}:${action.kind}`);
      return Effect.succeed({ ok: true, appliedMode: "ax" as const });
    },
    writeClipboard: () => Effect.succeed(true),
    stopAllStreams: Effect.sync(() => {
      actionsLog.push(`stopAll:${label}`);
    }),
    endpoint: Effect.succeed({
      httpOrigin: `http://127.0.0.1:49000`,
      wsOrigin: `ws://127.0.0.1:49000`,
      token: "helper-secret",
    }),
  });
}

function makePeerLinksLayer(
  links: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly url: string;
    readonly access: "full-access" | "read-only";
  }>,
) {
  const expiresAt = DateTime.makeUnsafe("2030-01-01T00:00:00.000Z");
  const linkedAt = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
  const summaries: ReadonlyArray<PeerLinkSummary> = links.map((entry) => ({
    environmentId: entry.environmentId,
    label: entry.label,
    urls: [entry.url],
    access: entry.access,
    linkedAt,
    expiresAt,
    lastReachedAt: linkedAt,
    lastError: null,
    status: "reachable" as const,
    capabilities: { repositoryIdentity: true, remoteSurfaces: true },
  }));

  return Layer.mock(PeerLinks.PeerLinks)({
    enabled: Effect.succeed(true),
    list: Effect.succeed(summaries),
    resolve: (envId) => {
      const found = links.find((entry) => entry.environmentId === envId);
      if (!found) {
        return Effect.fail(new PeerLinkError({ reason: "unknown_link", message: "Not linked" }));
      }
      return Effect.succeed({
        link: {
          environmentId: found.environmentId,
          label: found.label,
          urls: [found.url],
          access: found.access,
          linkedAt,
          expiresAt,
          lastReachedAt: linkedAt,
          lastError: null,
        },
        url: found.url,
        token: `token-for-${found.environmentId}`,
        capabilities: { repositoryIdentity: true, remoteSurfaces: true },
      });
    },
    recordOutcome: () => Effect.void,
  });
}

function buildNodeService(options: {
  readonly environmentId: EnvironmentId;
  readonly environmentName: string;
  readonly links?: Parameters<typeof makePeerLinksLayer>[0];
  readonly actionsLog?: Array<string>;
  readonly httpClient: HttpClient.HttpClient;
}) {
  const layer = SurfaceService.layer.pipe(
    Layer.provide(makeHostLayer(options.environmentName, options.actionsLog)),
    Layer.provide(makePeerLinksLayer(options.links ?? [])),
    Layer.provide(
      Layer.mock(ServerEnvironment.ServerEnvironment)({
        getEnvironmentId: Effect.succeed(options.environmentId),
      }),
    ),
    Layer.provide(
      ServerSettings.layerTest({
        environmentName: options.environmentName,
        linkedEnvironmentsEnabled: true,
      }),
    ),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, options.httpClient)),
    Layer.provide(
      ServerConfig.layerTest(process.cwd(), {
        prefix: `bottega-surface-test-${options.environmentId}-`,
      }),
    ),
    Layer.provide(NodeServices.layer),
  );
  return Effect.service(SurfaceService.SurfaceService).pipe(Effect.provide(layer));
}

describe("SurfaceService", () => {
  it.effect(
    "enforces Selected Apps allowlist policy and human control lease over agent actions",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const actionsLog: Array<string> = [];
          const noopHttp = HttpClient.make((request) =>
            Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response("{}", { status: 404 })),
            ),
          );
          const surfaces = yield* buildNodeService({
            environmentId: macA,
            environmentName: "MacBook Pro",
            actionsLog,
            httpClient: noopHttp,
          });

          yield* surfaces.configure({
            exposureMode: "allowlist",
            allowedAppIds: ["com.tencent.xinWeChat"],
            allowAgentInspect: true,
            allowAgentAct: false,
          });

          const catalog = yield* surfaces.catalog({});
          expect(catalog.displays).toEqual([]);
          expect(catalog.apps.map((app) => app.appId)).toEqual(["com.tencent.xinWeChat"]);

          const blockedTerminal = yield* Effect.flip(
            surfaces.open({
              target: { kind: "app", appId: "com.apple.Terminal" },
            }),
          );
          expect(blockedTerminal).toBeInstanceOf(RemoteSurfacePermissionDeniedError);

          const session = yield* surfaces.open({
            target: { kind: "app", appId: "com.tencent.xinWeChat" },
            threadId: thread1,
          });
          expect(session.windows).toHaveLength(2);
          expect(session.activeWindowId).toBe("MacBook Pro-win-1");

          const switched = yield* surfaces.selectWindow({
            sessionId: session.sessionId,
            windowId: "MacBook Pro-win-2",
          });
          expect(switched.activeWindowId).toBe("MacBook Pro-win-2");

          const inspectResult = yield* surfaces.snapshot({
            sessionId: session.sessionId,
            includeImage: true,
            includeAccessibility: true,
          });
          expect(inspectResult.accessibility?.nodes[0]?.id).toBe("@e1");

          const deniedByPolicy = yield* Effect.flip(
            surfaces.act(
              {
                sessionId: session.sessionId,
                action: { kind: "press", elementId: "@e1" },
              },
              { agentThreadId: thread1 },
            ),
          );
          expect(deniedByPolicy).toBeInstanceOf(RemoteSurfacePermissionDeniedError);

          yield* surfaces.configure({ allowAgentAct: true });
          yield* surfaces.noteHumanInput(session.sessionId, "viewer-human-1");

          const conflict = yield* Effect.flip(
            surfaces.act(
              {
                sessionId: session.sessionId,
                action: { kind: "press", elementId: "@e1" },
              },
              { agentThreadId: thread1 },
            ),
          );
          expect(conflict).toBeInstanceOf(RemoteSurfaceControlConflictError);

          yield* TestClock.adjust("7 seconds");
          const afterLease = yield* surfaces.act(
            {
              sessionId: session.sessionId,
              action: { kind: "press", elementId: "@e1" },
            },
            { agentThreadId: thread1 },
          );
          expect(afterLease.appliedMode).toBe("ax");

          yield* surfaces.configure({ stopAllSessions: true });
          const afterStop = yield* surfaces.state;
          expect(afterStop.sessions).toEqual([]);
        }),
      ),
  );

  it.effect(
    "discovers and relays remote app sessions across multi-hop full-access peer links (A -> B -> C)",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const nodes = new Map<string, SurfaceService.SurfaceService["Service"]>();
          const actionsLog: Array<string> = [];

          const meshHttp = HttpClient.make((request) =>
            Effect.gen(function* () {
              const parsed = new URL(request.url);
              const targetService = nodes.get(parsed.origin);
              if (!targetService) {
                return HttpClientResponse.fromWeb(
                  request,
                  new Response(JSON.stringify({ error: "Unknown host" }), { status: 502 }),
                );
              }

              if (parsed.pathname === PEER_LINK_SURFACE_PEERS_ROUTE) {
                const visited = (parsed.searchParams.get("visited") ?? "")
                  .split(",")
                  .filter(Boolean)
                  .map((id) => EnvironmentId.make(id));
                const hopsRemaining = Number(parsed.searchParams.get("hopsRemaining") ?? "3");
                const result = yield* targetService.peers({ visited, hopsRemaining });
                return HttpClientResponse.fromWeb(
                  request,
                  new Response(JSON.stringify(result), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                  }),
                );
              }

              if (
                parsed.pathname === PEER_LINK_SURFACE_RPC_ROUTE &&
                request.body._tag === "Uint8Array"
              ) {
                const bodyText = new TextDecoder().decode(request.body.body);
                const envelope = JSON.parse(bodyText) as SurfaceService.PeerSurfaceRpcEnvelope;
                const rpcResult = yield* targetService.handlePeerRpc(envelope);
                return HttpClientResponse.fromWeb(
                  request,
                  new Response(JSON.stringify(rpcResult), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                  }),
                );
              }

              return HttpClientResponse.fromWeb(
                request,
                new Response(JSON.stringify({ error: "Not found" }), { status: 404 }),
              );
            }).pipe(Effect.orDie),
          );

          const serviceC = yield* buildNodeService({
            environmentId: macC,
            environmentName: "Office Mac Studio",
            actionsLog,
            httpClient: meshHttp,
          });
          nodes.set("http://mac-c.local", serviceC);

          const serviceB = yield* buildNodeService({
            environmentId: macB,
            environmentName: "Home Mac mini",
            links: [
              {
                environmentId: macC,
                label: "Office Mac Studio",
                url: "http://mac-c.local",
                access: "full-access",
              },
            ],
            actionsLog,
            httpClient: meshHttp,
          });
          nodes.set("http://mac-b.local", serviceB);

          const serviceA = yield* buildNodeService({
            environmentId: macA,
            environmentName: "Laptop MacBook",
            links: [
              {
                environmentId: macB,
                label: "Home Mac mini",
                url: "http://mac-b.local",
                access: "full-access",
              },
              {
                environmentId: macReadOnly,
                label: "Read-Only Mac",
                url: "http://mac-ro.local",
                access: "read-only",
              },
            ],
            actionsLog,
            httpClient: meshHttp,
          });

          const discovered = yield* serviceA.peers();
          expect(
            discovered.peers.map((peer) => ({
              id: peer.environmentId,
              hops: peer.hopPath,
              supported: peer.supported,
              enabled: peer.enabled,
            })),
          ).toEqual([
            { id: macA, hops: [], supported: true, enabled: true },
            { id: macB, hops: [macB], supported: true, enabled: true },
            { id: macC, hops: [macB, macC], supported: true, enabled: true },
            { id: macReadOnly, hops: [macReadOnly], supported: false, enabled: false },
          ]);

          const catalogC = yield* serviceA.catalog({ targetEnvironmentId: macC });
          expect(catalogC.environmentId).toBe(macC);
          expect(catalogC.hopPath).toEqual([macB, macC]);
          expect(catalogC.windows[0]?.title).toBe("WeChat Main (Office Mac Studio)");

          const relayedSession = yield* serviceA.open({
            targetEnvironmentId: macC,
            target: { kind: "app", appId: "com.tencent.xinWeChat" },
            threadId: thread1,
          });
          expect(relayedSession.targetEnvironmentId).toBe(macC);
          expect(relayedSession.hopPath).toEqual([macB, macC]);
          expect(relayedSession.upstreamSessionId).toBeDefined();

          const stateC = yield* serviceC.state;
          expect(stateC.sessions).toHaveLength(1);

          yield* serviceA.close({ sessionId: relayedSession.sessionId });
          expect((yield* serviceA.state).sessions).toEqual([]);
          expect((yield* serviceC.state).sessions).toEqual([]);
        }),
      ),
  );
});

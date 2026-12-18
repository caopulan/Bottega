import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import {
  DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS,
  EnvironmentId,
  ProviderInstanceId,
  type RemoteSurfaceSession,
  RemoteSurfaceSessionId,
  ThreadId,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpSchema, McpServer } from "effect/ai";

import * as ServerConfig from "../config.ts";
import * as SurfaceService from "../surfaces/SurfaceService.ts";
import * as McpHttpServer from "./McpHttpServer.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as McpToolAccessTestkit from "./McpToolAccess.testkit.ts";

const localEnvId = EnvironmentId.make("env-surface-local");
const remoteEnvId = EnvironmentId.make("env-surface-studio");
const threadId = ThreadId.make("thread-surface-mcp-test");
const sessionId = RemoteSurfaceSessionId.make("surf-session-1");

const invocation = {
  environmentId: localEnvId,
  requestNamespace: "provider-session-surface-test",
  thread: {
    threadId,
    providerSessionId: "provider-session-surface-test",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set<McpInvocationContext.McpCapability>(["orchestration"]),
  issuedAt: 1,
};

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  clientCapabilities: {},
  clientInfo: { name: "mcp-surface-test", version: "1.0.0" },
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-surface-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});

describe("McpSurfaceToolkit", () => {
  it.effect(
    "registers the 5 remote_app_* tools, resolves machines by human label, and returns multimodal image snapshots",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const openCalls: Array<{
            readonly targetEnvironmentId?: EnvironmentId | undefined;
            readonly threadId?: ThreadId | undefined;
            readonly appId?: string | undefined;
          }> = [];
          const actCalls: Array<string> = [];
          let currentSessions: Array<RemoteSurfaceSession> = [];

          const mockSurfaceService = Layer.mock(SurfaceService.SurfaceService)({
            state: Effect.sync(() => ({
              environmentId: localEnvId,
              supported: true,
              hostPlatform: "darwin" as const,
              permissions: {
                screenRecording: "granted" as const,
                accessibility: "granted" as const,
                guiSessionAvailable: true,
              },
              policy: { ...DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS, allowAgentAct: true },
              sessions: currentSessions,
              revision: 1,
            })),
            peers: () =>
              Effect.succeed({
                localEnvironmentId: localEnvId,
                peers: [
                  {
                    environmentId: remoteEnvId,
                    label: "Office Mac Studio",
                    hopPath: [remoteEnvId],
                    hostPlatform: "darwin" as const,
                    reachable: true,
                    supported: true,
                    enabled: true,
                  },
                ],
              }),
            catalog: (input) =>
              Effect.succeed({
                environmentId: input.targetEnvironmentId ?? localEnvId,
                label:
                  input.targetEnvironmentId === remoteEnvId ? "Office Mac Studio" : "This machine",
                hopPath: input.targetEnvironmentId === remoteEnvId ? [remoteEnvId] : [],
                hostPlatform: "darwin" as const,
                supported: true,
                policy: { ...DEFAULT_REMOTE_SURFACE_POLICY_SETTINGS, allowAgentAct: true },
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
                    windowCount: 1,
                  },
                ],
                windows: [],
                displays: [
                  {
                    displayId: "main",
                    name: "Studio Display",
                    width: 2880,
                    height: 1620,
                    scaleFactor: 2,
                    isMain: true,
                  },
                ],
              }),
            open: (input) =>
              Effect.sync(() => {
                openCalls.push({
                  targetEnvironmentId: input.targetEnvironmentId,
                  threadId: input.threadId,
                  appId: input.target.kind === "app" ? input.target.appId : undefined,
                });
                const created: RemoteSurfaceSession = {
                  sessionId,
                  targetEnvironmentId: input.targetEnvironmentId ?? localEnvId,
                  targetEnvironmentLabel: "Office Mac Studio",
                  hopPath: input.targetEnvironmentId ? [input.targetEnvironmentId] : [],
                  target: input.target,
                  ...(input.threadId ? { threadId: input.threadId } : {}),
                  title: "WeChat",
                  status: "streaming",
                  permissions: {
                    screenRecording: "granted",
                    accessibility: "granted",
                    guiSessionAvailable: true,
                  },
                  activeWindowId: "win-1",
                  windows: [],
                  geometry: { width: 1280, height: 800, scaleFactor: 2, revision: 1 },
                  viewOnly: false,
                  inputMode: "hid",
                  controlGeneration: 1,
                  controller: { kind: "none" },
                  openedAt: "2026-12-16T00:00:00.000Z",
                  revealRevision: 1,
                  presentationHint: input.presentation ?? "panel",
                };
                currentSessions = [created];
                return created;
              }),
            snapshot: () =>
              Effect.succeed({
                session: currentSessions[0]!,
                snapshotId: "snap-1",
                capturedAt: "2026-12-16T00:00:01.000Z",
                image: {
                  mimeType: "image/png" as const,
                  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
                  width: 1280,
                  height: 800,
                },
                accessibility: {
                  windowTitle: "WeChat",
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
                      bounds: { x: 0.8, y: 0.9, width: 0.1, height: 0.05 },
                    },
                  ],
                },
              }),
            act: (input) =>
              Effect.sync(() => {
                actCalls.push(input.action.kind);
                return {
                  ok: true,
                  appliedMode: "ax" as const,
                  controlGeneration: 1,
                  geometryRevision: 1,
                };
              }),
            close: () =>
              Effect.sync(() => {
                currentSessions = [];
              }),
          });

          const layerTest = McpHttpServer.layerSurfaceToolkit.pipe(
            Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
            Layer.provideMerge(McpToolAccessTestkit.liveThreadsLayer),
            Layer.provideMerge(mockSurfaceService),
            Layer.provide(
              ServerConfig.layerTest(process.cwd(), {
                prefix: "bottega-mcp-surface-toolkit-test-",
              }),
            ),
            Layer.provide(NodeServices.layer),
          );

          const server = yield* Effect.service(McpServer.McpServer).pipe(Effect.provide(layerTest));
          expect(server.tools.map(({ tool }) => tool.name).toSorted()).toEqual([
            "remote_app_act",
            "remote_app_close",
            "remote_app_inspect",
            "remote_app_list",
            "remote_app_open",
          ]);

          const callTool = (name: string, args: Record<string, unknown>) =>
            server
              .callTool({ name, arguments: args })
              .pipe(
                Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
                Effect.provideService(McpSchema.McpServerClient, client),
                Effect.provide(layerTest),
              );

          const listed = yield* callTool("remote_app_list", {
            environmentId: "office mac studio",
          });
          expect(listed.isError).toBe(false);
          expect(listed.structuredContent).toMatchObject({
            environmentId: remoteEnvId,
            label: "Office Mac Studio",
            apps: [{ appId: "com.tencent.xinWeChat", name: "WeChat" }],
          });

          const opened = yield* callTool("remote_app_open", {
            environmentId: "Office Mac Studio",
            app: "WeChat",
          });
          expect(opened.isError).toBe(false);
          expect(openCalls).toEqual([
            {
              targetEnvironmentId: remoteEnvId,
              threadId,
              appId: "com.tencent.xinWeChat",
            },
          ]);

          const inspected = yield* callTool("remote_app_inspect", {});
          expect(inspected.isError).toBe(false);
          expect(inspected.content.map((block) => block.type)).toEqual(["text", "image"]);

          const acted = yield* callTool("remote_app_act", {
            action: "press",
            elementId: "@e1",
          });
          expect(acted.isError).toBe(false);
          expect(actCalls).toEqual(["press"]);

          const closed = yield* callTool("remote_app_close", {});
          expect(closed.isError).toBe(false);
          expect(currentSessions).toEqual([]);
        }),
      ),
  );
});

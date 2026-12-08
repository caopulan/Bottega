// @effect-diagnostics nodeBuiltinImport:off -- Exercises a real isolated streamable HTTP MCP endpoint.
import * as NodeHttp from "node:http";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { EventId, ProjectId, ProviderInstanceId, ThreadId } from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Store from "./BotStore.ts";
import * as Apps from "./BotConnectedApps.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Settings from "../serverSettings.ts";
import * as WorkspaceTest from "./testWorkspaceLayer.ts";
import * as Secrets from "../auth/ServerSecretStore.ts";
import * as Projection from "../orchestration-v2/ProjectionStore.ts";

const layer = Layer.mergeAll(Store.layer, Secrets.layer, Projection.layer).pipe(
  Layer.provideMerge(Layer.mergeAll(Sqlite.layerMemory, Settings.layerTest(), WorkspaceTest.layer)),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

it.live(
  "checks real MCP tools, denies read-scope writes, and executes a confirmed write exactly once",
  () =>
    Effect.gen(function* () {
      const calls: string[] = [];
      const host = yield* Effect.acquireRelease(
        Effect.promise(
          () =>
            new Promise<NodeHttp.Server>((resolve) => {
              const server = NodeHttp.createServer(async (req, res) => {
                if (req.method === "DELETE") {
                  res.writeHead(204).end();
                  return;
                }
                const chunks: Buffer[] = [];
                for await (const chunk of req) chunks.push(Buffer.from(chunk));
                const msg = JSON.parse(Buffer.concat(chunks).toString()) as {
                  id: number;
                  method: string;
                  params: { name?: string };
                };
                if (msg.method === "notifications/initialized") {
                  res.writeHead(202).end();
                  return;
                }
                const reply = (result: unknown) => {
                  res.writeHead(200, {
                    "content-type": "application/json",
                    "mcp-session-id": "isolated-fixture",
                  });
                  res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
                };
                if (msg.method === "initialize")
                  return reply({
                    protocolVersion: "2025-06-18",
                    capabilities: { tools: {} },
                    serverInfo: { name: "fixture", version: "1" },
                  });
                if (msg.method === "tools/list")
                  return reply({
                    tools: [
                      {
                        name: "read",
                        inputSchema: { type: "object" },
                        annotations: { readOnlyHint: true },
                      },
                      {
                        name: "write",
                        inputSchema: { type: "object" },
                        annotations: { readOnlyHint: false },
                      },
                    ],
                  });
                if (msg.method === "tools/call") {
                  calls.push(msg.params.name!);
                  return reply({ content: [{ type: "text", text: msg.params.name }] });
                }
                res.writeHead(400).end();
              });
              server.listen(0, "127.0.0.1", () => resolve(server));
            }),
        ),
        (server) =>
          Effect.promise(() => new Promise<void>((resolve) => server.close(() => resolve()))),
      );
      const address = host.address();
      assert.isOk(address && typeof address !== "string");
      const url = "http://127.0.0.1:" + (address as { port: number }).port + "/mcp";
      const store = yield* Store.BotStore;
      const projection = yield* Projection.ProjectionStoreV2;
      const apps = yield* Apps.make;
      const threadId = ThreadId.make("bot-home:connector-test");
      const projectId = ProjectId.make("scratch");
      const providerInstanceId = ProviderInstanceId.make("codex");
      const modelSelection = { instanceId: providerInstanceId, model: "test" };
      const now = yield* DateTime.now;
      yield* store.save({
        botId: "test",
        name: "Connector test",
        purpose: "",
        expectedRevision: 0,
        projectIds: [],
        modelSelection,
        runtimeMode: "approval-required",
        pinned: false,
        lifecycle: "active",
      });
      yield* store.sql`UPDATE bots SET home_thread_id=${threadId} WHERE id='test'`;
      yield* projection.apply({
        id: EventId.make("connector-test"),
        type: "thread.created",
        threadId,
        occurredAt: now,
        payload: {
          createdBy: "user",
          creationSource: "web",
          id: threadId,
          projectId,
          title: "Connector test",
          providerInstanceId,
          modelSelection,
          runtimeMode: "approval-required",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          activeProviderThreadId: null,
          lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
          forkedFrom: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          settledOverride: null,
          settledAt: null,
          lastVisitedAt: null,
          deletedAt: null,
        },
      });
      yield* apps.configure({
        botId: "test",
        appId: "github",
        expectedRevision: 0,
        scope: "read",
        endpoint: Redacted.make(url),
      });
      const list = yield* apps.check("test", "github");
      const binding = list.find((b) => b.appId === "github")!;
      assert.equal(binding.status, "connected");
      assert.deepEqual(
        (yield* apps.tools(threadId))[0]!.tools.map((t) => t.name),
        ["read"],
      );
      const read = { appId: "github" as const, name: "read", args: {}, requestId: "read" };
      const [r1, r2] = yield* Effect.all([apps.call(threadId, read), apps.call(threadId, read)], {
        concurrency: 2,
      });
      assert.equal(r1.state, "completed");
      assert.equal(r1.id, r2.id);
      const write = {
        appId: "github" as const,
        name: "write",
        args: { note: "local only" },
        requestId: "write",
      };
      assert.equal((yield* Effect.flip(apps.call(threadId, write)))._tag, "BotRequestError");
      assert.deepEqual(calls, ["read"]);
      yield* apps.configure({
        botId: "test",
        appId: "github",
        expectedRevision: binding.revision,
        scope: "write",
      });
      const writeList = yield* apps.check("test", "github");
      const pending = yield* apps.call(threadId, write);
      assert.equal(pending.state, "pending");
      assert.deepEqual(calls, ["read"]);
      const restarted = yield* Apps.make;
      const [a, b] = yield* Effect.all(
        [
          restarted.decide({ botId: "test", id: pending.id, approve: true }),
          restarted.decide({ botId: "test", id: pending.id, approve: true }),
        ],
        { concurrency: 2 },
      );
      assert.equal(a.state, "completed");
      assert.equal(b.state, "completed");
      assert.deepEqual(calls, ["read", "write"]);
      assert.equal((yield* apps.status(threadId, pending.id)).state, "completed");
      yield* apps.configure({
        botId: "test",
        appId: "github",
        expectedRevision: writeList.find((v) => v.appId === "github")!.revision,
        scope: null,
      });
      assert.equal(
        (yield* Effect.flip(apps.call(threadId, { ...read, requestId: "after-revoke" })))._tag,
        "BotRequestError",
      );
      assert.deepEqual(calls, ["read", "write"]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
);

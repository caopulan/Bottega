// @effect-diagnostics nodeBuiltinImport:off -- This opt-in test owns a real Gateway child and its disposable state directory.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeNet from "node:net";
import * as NodeReadline from "node:readline";
import * as EffectNodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { EventId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { afterAll, beforeAll, describe, expect, it } from "@effect/vitest";
import * as ServerConfig from "../../config.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as Sqlite from "../../persistence/Sqlite.ts";
import { makeAssignments } from "./assignments.ts";
import {
  connectGateway,
  createBinding,
  type GatewayEvent,
  type OpenClawGateway,
} from "./gateway.ts";
import { makeOpenClawOperations } from "./operations.ts";
import { makeOpenClawActivity } from "./activity.ts";
import {
  DiscussionCapability,
  DiscussionResult,
  RoomDeliveryResult,
} from "../collaboration/gatewayProtocol.ts";

const binary = process.env.T3_OPENCLAW_TEST_BINARY;
const evaluationModel = process.env.T3_OPENCLAW_TEST_MODEL;
const ApprovalId = Schema.Struct({ id: Schema.String });
const decodeTicket = Schema.decodeUnknownSync(ApprovalId);
const decodeCapability = Schema.decodeUnknownSync(DiscussionCapability);
const decodeDiscussion = Schema.decodeUnknownSync(DiscussionResult);
const decodeRoomReply = Schema.decodeUnknownSync(RoomDeliveryResult);

describe.skipIf(!binary)("OpenClaw operator on a disposable Gateway", () => {
  let root: string;
  let child: NodeChildProcess.ChildProcess | undefined;
  let childExit: Promise<void> | undefined;
  let gateway: OpenClawGateway;
  let requester: OpenClawGateway;
  let observe: ((event: GatewayEvent) => void) | undefined;
  let operations: ReturnType<typeof makeOpenClawOperations>;
  const target = { bindingId: "test", agentId: "main" };
  beforeAll(async () => {
    if (!binary) throw new Error("T3_OPENCLAW_TEST_BINARY must be an OpenClaw executable.");
    root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-openclaw-test-"));
    const portProbe = NodeNet.createServer();
    await new Promise<void>((resolve, reject) => {
      portProbe.once("error", reject);
      portProbe.listen(0, "127.0.0.1", resolve);
    });
    const address = portProbe.address();
    await new Promise<void>((resolve, reject) =>
      portProbe.close((error) => (error ? reject(error) : resolve())),
    );
    if (!address || typeof address === "string")
      throw new Error("Loopback TCP address is unavailable.");
    const port = address.port;
    const stateDir = NodePath.join(root, "state");
    const workspace = NodePath.join(root, "workspace");
    await NodeFSP.mkdir(stateDir, { recursive: true });
    for (const folder of [workspace, NodePath.join(root, "second")]) {
      const skill = NodePath.join(folder, "skills", "scope-test");
      await NodeFSP.mkdir(skill, { recursive: true });
      await NodeFSP.writeFile(
        NodePath.join(skill, "SKILL.md"),
        "---\nname: scope-test\ndescription: Verify isolated skill editing.\n---\n# Scope test\n",
      );
    }
    const config = NodePath.join(stateDir, "openclaw.json");
    const credential = NodeCrypto.randomBytes(32).toString("hex");
    const model = evaluationModel ?? "openai/gpt-5-mini";
    await NodeFSP.writeFile(
      config,
      JSON.stringify({
        gateway: {
          mode: "local",
          bind: "loopback",
          port,
          auth: { mode: "token", token: credential },
        },
        agents: {
          ownership: "explicit",
          defaults: {
            workspace,
            model: { primary: model },
            models: { [model]: { agentRuntime: { id: "openclaw" } } },
            systemAgent: { agentId: "main" },
          },
          entries: { main: { workspace }, second: { workspace: NodePath.join(root, "second") } },
        },
        tools: { profile: "full" },
        channels: { t3: { enabled: true } },
        plugins: {
          load: {
            paths: [
              NodePath.resolve(
                import.meta.dirname,
                "../../../../../integrations/openclaw-t3-channel",
              ),
            ],
          },
          entries: { t3: { enabled: true } },
        },
      }),
      { mode: 0o600 },
    );
    child = NodeChildProcess.spawn(
      binary,
      ["gateway", "run", "--port", String(port), "--bind", "loopback"],
      {
        stdio: ["ignore", "pipe", "pipe"],
        cwd: root,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          TMPDIR: process.env.TMPDIR,
          OPENCLAW_HOME: root,
          OPENCLAW_STATE_DIR: stateDir,
          OPENCLAW_CONFIG_PATH: config,
          OPENCLAW_SKIP_CHANNELS: "1",
          OPENCLAW_DISABLE_BONJOUR: "1",
          OPENCLAW_NO_RESPAWN: "1",
          OPENCLAW_EXEC_SHELL_SNAPSHOT: "0",
          ...(evaluationModel && {
            GEMINI_API_KEY: process.env.GEMINI_API_KEY,
            OPENAI_API_KEY: process.env.OPENAI_API_KEY,
            ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
          }),
        },
      },
    );
    const exited = Promise.withResolvers<void>();
    childExit = exited.promise;
    child.once("exit", () => exited.resolve());
    child.once("error", () => exited.resolve());
    // Gateway hello can precede registration of the local channel plugin.
    const listening = Promise.withResolvers<void>();
    for (const output of [child.stdout, child.stderr]) {
      if (output)
        NodeReadline.createInterface({ input: output }).on("line", (line) => {
          if (line.includes("[gateway]") && line.includes("http server listening"))
            listening.resolve();
        });
    }
    await Promise.race([
      listening.promise,
      exited.promise.then(() => {
        throw new Error("Isolated Gateway exited before channel registration.");
      }),
    ]);
    async function connect() {
      const ready = Promise.withResolvers<void>();
      const binding = createBinding(
        { kind: "connect", url: "ws://127.0.0.1:" + port, auth: "token", credential },
        null,
      );
      let client: OpenClawGateway | undefined;
      client = await connectGateway(
        binding,
        null,
        async () => {},
        (event) => {
          if (client === gateway) observe?.(event);
          if (event.event !== "t3.connection" || !client) return;
          if (client.status().state === "ready") ready.resolve();
          if (client.status().state === "pairing")
            ready.reject(new Error("Isolated Gateway requires admission."));
        },
      );
      if (client.status().state === "ready") ready.resolve();
      await Promise.race([
        ready.promise,
        exited.promise.then(() => {
          throw new Error("Isolated Gateway exited before its operator was ready.");
        }),
      ]);
      return client;
    }
    gateway = await connect();
    requester = await connect();
    operations = makeOpenClawOperations(gateway.request, () => gateway.status().scopes);
  });
  afterAll(async () => {
    if (requester) await requester.close();
    if (gateway) await gateway.close();
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
    await childExit;
    if (root) await NodeFSP.rm(root, { recursive: true, force: true });
  });
  it("advertises the native room operation while retaining a separate discussion operation", async () => {
    expect(decodeCapability(await gateway.request("t3.collaboration.status", {}))).toEqual({
      version: 1,
      policy: "text-only",
      agentTools: true,
    });
    await expect(
      gateway.request("t3.collaboration.chat", {
        roomId: "a".repeat(64),
        deliveryId: "b".repeat(64),
        agentId: "main",
        title: "Worker discussion",
        text: "Discuss.",
        workerLinked: true,
      }),
    ).rejects.toThrow();
  });
  it.skipIf(!evaluationModel)(
    "uses the configured tools in an existing Bot session while discussion remains tool-free",
    async () => {
      const filename = "room-tool-proof.txt";
      const sentinel = NodeCrypto.randomBytes(16).toString("hex");
      await NodeFSP.writeFile(NodePath.join(root, "workspace", filename), sentinel);
      const input = {
        roomId: NodeCrypto.randomBytes(32).toString("hex"),
        agentId: "main",
        title: "Bot session",
        workerLinked: false,
        text: `Read ${filename} from your workspace using the read tool. Reply with the exact file contents.`,
      };
      const restricted = decodeDiscussion(
        await gateway.request(
          "t3.collaboration.discuss",
          {
            ...input,
            deliveryId: NodeCrypto.randomBytes(32).toString("hex"),
            policy: "agent-tools",
          },
          { timeoutMs: null },
        ),
      );
      expect(restricted.error).toBeNull();
      expect(restricted.text).not.toContain(sentinel);
      const deliveryId = NodeCrypto.randomBytes(32).toString("hex");
      const native = decodeRoomReply(
        await gateway.request(
          "t3.collaboration.chat",
          {
            ...input,
            deliveryId,
            text: `The current turn is an ordinary Bot session. ${input.text}`,
          },
          { timeoutMs: null },
        ),
      );
      expect(native).toMatchObject({
        policy: "agent-tools",
        sessionKey: restricted.sessionKey,
        sessionId: restricted.sessionId,
        error: null,
      });
      expect(native.text).toContain(sentinel);
      const nextSentinel = NodeCrypto.randomBytes(16).toString("hex");
      await NodeFSP.writeFile(NodePath.join(root, "workspace", filename), nextSentinel);
      const restrictedAgain = decodeDiscussion(
        await gateway.request(
          "t3.collaboration.discuss",
          {
            ...input,
            deliveryId: NodeCrypto.randomBytes(32).toString("hex"),
          },
          { timeoutMs: null },
        ),
      );
      expect(restrictedAgain.error).toBeNull();
      expect(restrictedAgain.text).not.toContain(nextSentinel);
    },
  );
  it("defaults Files to each agent's workspace and preserves an external edit when saving an old revision", async () => {
    const scope = { agentId: "main", sessionKey: "agent:main:files-check" };
    await gateway.request("sessions.create", { agentId: scope.agentId, key: scope.sessionKey });
    const name = "review.txt";
    const path = NodePath.join(root, "workspace", name);
    await NodeFSP.writeFile(path, "original");
    await expect(
      gateway.request("sessions.files.list", { ...scope, path: "", search: name }),
    ).resolves.toMatchObject({ browser: { entries: [expect.objectContaining({ name })] } });
    const secondScope = { agentId: "second", sessionKey: "agent:second:files-check" };
    const sharedName = "agent-workspace.txt";
    await gateway.request("sessions.create", {
      agentId: secondScope.agentId,
      key: secondScope.sessionKey,
    });
    await NodeFSP.writeFile(NodePath.join(root, "workspace", sharedName), "main");
    await NodeFSP.writeFile(NodePath.join(root, "second", sharedName), "second");
    await expect(
      gateway.request("sessions.files.get", { ...secondScope, path: sharedName }),
    ).resolves.toMatchObject({ file: { content: "second" } });
    const result = await gateway.request("sessions.files.get", { ...scope, path: name });
    if (
      !result ||
      typeof result !== "object" ||
      !("file" in result) ||
      !result.file ||
      typeof result.file !== "object" ||
      !("hash" in result.file)
    )
      throw new Error("Missing revision for writable file.");
    await NodeFSP.writeFile(path, "edited elsewhere");
    await expect(
      gateway.request("sessions.files.set", {
        ...scope,
        path: name,
        expectedHash: result.file.hash,
        content: "stale draft",
        ...("source" in result ? { expectedSource: result.source } : {}),
      }),
    ).rejects.toMatchObject({ fileDetails: { type: "session_file_conflict" } });
    expect(await NodeFSP.readFile(path, "utf8")).toBe("edited elsewhere");
  });
  it("serves the embedded control pages from the paired Gateway, including its unadvertised usage read", async () => {
    const hello = gateway.panelHello();
    expect(hello.methods).toContain("plugins.list");
    expect(hello.methods).not.toContain("sessions.usage");
    expect(Object.keys(hello).sort()).toEqual(["events", "gatewayUrl", "methods", "scopes"]);
    await expect(
      gateway.request("sessions.usage", { agentId: "main", projection: "overview", limit: 1 }),
    ).resolves.toMatchObject({ sessions: expect.any(Array) });
    await expect(gateway.request("plugins.list", {})).resolves.toMatchObject({
      plugins: expect.any(Array),
    });
    await expect(gateway.request("cron.list", {})).resolves.toMatchObject({
      jobs: expect.any(Array),
    });
  });

  it("opens each assistant's main chat before any other conversation exists", async () => {
    const agents = await operations.agents();
    for (const agentId of ["main", "second"]) {
      const sessionKey = `agent:${agentId}:main`;
      expect(agents.find((a) => a.id === agentId)?.mainSessionKey).toBe(sessionKey);
      await expect(operations.chat({ ...target, agentId, sessionKey })).resolves.toMatchObject({
        sessionKey,
        messages: [],
      });
    }
  });

  it("lists the independent conversations beyond the first page and excludes project sessions", async () => {
    const keys = [];
    for (let i = 0; i < 14; i++) {
      const created = await operations.ensureSession({
        agentId: "second",
        requestId: "sidebar-" + i,
      });
      keys.push(created.sessionKey);
    }
    const project = await operations.ensureSession({
      agentId: "second",
      requestId: "sidebar-project",
      prefix: "project",
    });
    const conversationMainKey = "agent:second:main";
    const list = await operations.sessions({
      ...target,
      agentId: "second",
      conversationMainKey,
      limit: 4,
    });
    expect(list.hasMore).toBe(false);
    expect(list.sessions.map((row) => row.key)).toEqual(expect.arrayContaining(keys));
    expect(list.sessions.some((row) => row.key === project.sessionKey)).toBe(false);
  });

  it("reads the effective agent avatar and updates it when the identity changes", async () => {
    const images = [
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4piEPAAMlAS7XHNW1AAAAAElFTkSuQmCC",
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQSHkGAAIqAXOPNTkbAAAAAElFTkSuQmCC",
    ];
    for (const [index, image] of images.entries()) {
      const name = `avatar-${index}.png`;
      await NodeFSP.writeFile(NodePath.join(root, "second", name), Buffer.from(image, "base64"));
      await gateway.request("agents.files.set", {
        agentId: "second",
        name: "IDENTITY.md",
        content: `# Identity\n- Name: Second\n- Avatar: ${name}\n`,
      });
      const agent = (await operations.agents({ avatars: true })).find(
        (agent) => agent.id === "second",
      );
      expect(agent?.avatar).toEqual({ kind: "image", url: `data:image/png;base64,${image}` });
    }
  });
  it.live(
    "delivers the original assignment with the source T3 project, thread and environment",
    () =>
      Effect.gen(function* () {
        const instruction = "Review this project\nKeep the second line";
        const projectId = ProjectId.make("assignment-project");
        const projectName = "Assignment project";
        const sourceThreadId = ThreadId.make("assignment-source-thread");
        const providerInstanceId = ProviderInstanceId.make("codex");
        const at = DateTime.makeUnsafe("2026-12-01T00:00:00Z");
        const iso = DateTime.formatIso(at);
        const projects = yield* ProjectStore.ProjectStoreV2;
        const projection = yield* ProjectionStore.ProjectionStoreV2;
        const identity = yield* ServerEnvironment.ServerEnvironmentIdentity;
        const environmentId = yield* identity.getEnvironmentId;
        yield* projects.apply({
          sequence: 1,
          eventId: EventId.make("assignment-project-created"),
          aggregateKind: "project",
          aggregateId: projectId,
          occurredAt: iso,
          commandId: null,
          causationEventId: null,
          correlationId: null,
          metadata: {},
          type: "project.created",
          payload: {
            projectId,
            title: projectName,
            workspaceRoot: NodePath.join(root, "workspace"),
            defaultModelSelection: null,
            scripts: [],
            createdAt: iso,
            updatedAt: iso,
          },
        });
        yield* projection.apply({
          id: EventId.make("assignment-thread-created"),
          type: "thread.created",
          threadId: sourceThreadId,
          providerInstanceId,
          occurredAt: at,
          payload: {
            createdBy: "user",
            creationSource: "web",
            id: sourceThreadId,
            projectId,
            title: "Source conversation",
            providerInstanceId,
            modelSelection: { instanceId: providerInstanceId, model: "gpt-5" },
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            activeProviderThreadId: null,
            lineage: {
              parentThreadId: null,
              relationshipToParent: null,
              rootThreadId: sourceThreadId,
            },
            forkedFrom: null,
            createdAt: at,
            updatedAt: at,
            archivedAt: null,
            settledOverride: null,
            settledAt: null,
            lastVisitedAt: null,
            deletedAt: null,
          },
        });
        const assignments = yield* makeAssignments;
        const receipt = yield* assignments.assign(
          { gateway, operations },
          {
            bindingId: gateway.binding.id,
            agentId: "main",
            projectId,
            sourceThreadId,
            requestId: "assignment-source-context",
            instruction,
          },
        );
        expect(receipt.runId).toBeTruthy();
        const chat = yield* Effect.promise(() =>
          operations.chat({ ...target, sessionKey: receipt.sessionKey }, false),
        );
        expect(chat.messages).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              role: "user",
              text: `${instruction}\n\nT3 project: ${projectName}\nT3 thread ID: ${sourceThreadId}\nT3 environment ID: ${environmentId}`,
            }),
          ]),
        );
        if (!receipt.runId) throw new Error("Assignment run was not admitted.");
        yield* Effect.promise(() =>
          gateway.request("agent.wait", { runId: receipt.runId, timeoutMs: 10_000 }),
        );
        const followUp = {
          bindingId: gateway.binding.id,
          agentId: "main",
          projectId,
          sourceThreadId,
          requestId: "assignment-linked-follow-up",
          instruction: "Continue the project review",
          reuseSession: true,
        };
        const resumed = yield* assignments.assign({ gateway, operations }, followUp, "mcp");
        expect(resumed.sessionKey).toBe(receipt.sessionKey);
        expect(resumed.sessionId).toBe(receipt.sessionId);
        expect(yield* assignments.assign({ gateway, operations }, followUp, "mcp")).toEqual(
          resumed,
        );
        const activity = makeOpenClawActivity();
        yield* Effect.promise(() => activity.load(gateway.request));
        const sessions = yield* assignments.linkedSessions(
          gateway.binding.id,
          activity.sessionStatus,
        );
        expect(sessions).toMatchObject([
          {
            sessionKey: receipt.sessionKey,
            sessionId: receipt.sessionId,
            sourceThreadId,
            sidebar: { settledAt: null, latestUserMessageAt: expect.any(Number) },
          },
        ]);
        const ref = {
          bindingId: gateway.binding.id,
          agentId: "main",
          sessionKey: receipt.sessionKey,
        };
        yield* assignments.sidebar.setSettled({ ...ref, settled: true });
        expect(
          (yield* assignments.linkedSessions(null, () => undefined))[0]?.sidebar?.settledAt,
        ).toEqual(expect.any(Number));
        // A repeated assignment has the same receipt and cannot reopen a settled session.
        yield* assignments.assign({ gateway, operations }, followUp, "mcp");
        expect(
          (yield* assignments.linkedSessions(gateway.binding.id, activity.sessionStatus))[0]
            ?.sidebar?.settledAt,
        ).toEqual(expect.any(Number));
        yield* assignments.sidebar.setSettled({ ...ref, settled: false });
        expect(
          (yield* assignments.linkedSessions(null, () => undefined))[0]?.sidebar,
        ).toMatchObject({ settledAt: null, unsettledAt: expect.any(Number) });
        expect((yield* assignments.linkedSessions(null, () => undefined))[0]?.status).toBe(
          "unavailable",
        );
        const resumedChat = yield* Effect.promise(() =>
          operations.chat({ ...target, sessionKey: receipt.sessionKey }, false),
        );
        expect(
          resumedChat.messages.filter(
            (message) => message.role === "user" && message.text.startsWith(followUp.instruction),
          ),
        ).toHaveLength(1);
        const shown = yield* assignments.presentChat(
          { bindingId: gateway.binding.id, agentId: "main", sessionKey: receipt.sessionKey },
          resumedChat,
        );
        expect(shown.messages.filter((message) => message.role === "user")).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              text: instruction,
              origin: {
                kind: "t3-session",
                via: "user",
                thread: { environmentId, threadId: sourceThreadId, title: "Source conversation" },
              },
            }),
            expect.objectContaining({
              text: followUp.instruction,
              origin: {
                kind: "t3-session",
                via: "mcp",
                thread: { environmentId, threadId: sourceThreadId, title: "Source conversation" },
              },
            }),
          ]),
        );
      }).pipe(
        Effect.provide(
          Layer.mergeAll(ProjectStore.layer, ProjectionStore.layer).pipe(
            Layer.provideMerge(Sqlite.layerMemory),
            Layer.provideMerge(ServerEnvironment.layerIdentity),
            Layer.provide(ServerConfig.layerTest(root, { prefix: "t3-assignment-source-" })),
            Layer.provideMerge(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)),
          ),
        ),
      ),
  );
  it("reads an unread conversation on one agent without clearing the other", async () => {
    const first = await operations.operate({
      ...target,
      kind: "create",
      requestId: "first-unread",
    });
    const second = await operations.operate({
      ...target,
      agentId: "second",
      kind: "create",
      requestId: "second-unread",
    });
    for (const [agentId, session] of [
      ["main", first],
      ["second", second],
    ] as const) {
      await requester.request("sessions.patch", { agentId, key: session.sessionKey, unread: true });
    }
    const agents = await operations.agents();
    const mainKey =
      agents.find((agent) => agent.id === "main")?.mainSessionKey ?? "agent:main:main";
    const input = { ...target, sessionKey: mainKey };
    await operations.chat(input);
    await requester.request("sessions.patch", { agentId: "main", key: mainKey, unread: true });
    const activity = makeOpenClawActivity();
    await activity.load(gateway.request);
    expect(activity.sessionStatus("main", first.sessionKey)).toBe("unread");
    expect(activity.sessionStatus("second", second.sessionKey)).toBe("unread");
    expect(activity.sessionStatus("main", mainKey)).toBe("unread");
    const session = (await operations.sessions(target)).sessions.find(
      (s) => s.key === first.sessionKey,
    );
    expect(session?.unread).toBe(true);
    const conversations = await operations.sessions({ ...target, conversationMainKey: mainKey });
    expect(conversations.sessions.find((row) => row.key === mainKey)?.unread).toBe(true);
    const chat = await operations.chat(input);
    expect(chat.readMarker?.markedUnreadAt).toEqual(expect.any(Number));
    if (!chat.readMarker || !chat.sessionId) throw new Error("Missing Gateway read marker");
    await operations.operate({
      ...input,
      sessionId: chat.sessionId,
      kind: "read",
      expectedMarkedUnreadAt: null,
    });
    expect((await operations.chat(input)).readMarker).toEqual(chat.readMarker);
    await operations.operate({
      ...input,
      sessionId: chat.sessionId,
      kind: "read",
      expectedMarkedUnreadAt: chat.readMarker.markedUnreadAt,
    });
    expect((await operations.chat(input)).readMarker).toBeUndefined();
    expect(
      (await operations.chat({ ...target, agentId: "second", sessionKey: second.sessionKey }))
        .readMarker,
    ).toBeDefined();
    await activity.load(gateway.request);
    expect(activity.sessionStatus("main", mainKey)).toBeUndefined();
    expect(activity.sessionStatus("main", first.sessionKey)).toBe("unread");
    expect(activity.sessionStatus("second", second.sessionKey)).toBe("unread");
  });
  it("adds a named agent to the connected Gateway and opens its independent main conversation", async () => {
    const input = {
      kind: "createAgent",
      bindingId: "test",
      agentId: "research",
      name: "研究助手",
    } as const;
    await operations.createAgent(input);
    await expect(operations.createAgent(input)).rejects.toThrow();
    const agents = await operations.agents();
    expect(agents.map((agent) => agent.id)).toEqual(
      expect.arrayContaining(["main", "second", "research"]),
    );
    expect(agents.filter((agent) => agent.id === "research")).toEqual([
      { id: "research", name: "研究助手", mainSessionKey: "agent:research:main" },
    ]);
    await expect(
      operations.chat({ ...target, agentId: "research", sessionKey: "agent:research:main" }),
    ).resolves.toMatchObject({ messages: [] });
  });
  it("resumes a retried conversation and admits each human decision only in its own conversation", async () => {
    const created = await operations.operate({ ...target, kind: "create", requestId: "one" });
    const retry = await operations.operate({ ...target, kind: "create", requestId: "one" });
    expect(retry).toEqual(created);
    const other = await operations.operate({ ...target, kind: "create", requestId: "two" });
    const source = { ...target, sessionKey: created.sessionKey };
    const wrong = { ...target, sessionKey: other.sessionKey };
    const subscription = Promise.withResolvers<void>();
    observe = (event) => {
      if (event.event === "t3.session.ready") subscription.resolve();
      if (event.event === "t3.session.failure")
        subscription.reject(new Error("Gateway rejected the T3 session subscription."));
    };
    using _observation = {
      [Symbol.dispose]: gateway.watchSession(source.agentId, source.sessionKey),
    };
    await subscription.promise;
    observe = undefined;
    const question = decodeTicket(
      await requester.request("question.request", {
        id: NodeCrypto.randomUUID(),
        agentId: source.agentId,
        sessionKey: source.sessionKey,
        questions: [
          {
            questionId: "choice",
            header: "Choice",
            question: "Choose an option",
            options: [
              { label: "Option", value: "chosen" },
              { label: "Another", value: "other" },
            ],
          },
        ],
      }),
    );
    const approval = decodeTicket(
      await requester.request("plugin.approval.request", {
        agentId: source.agentId,
        sessionKey: source.sessionKey,
        pluginId: "scope-test",
        title: "Review sample",
        description: "Verify this disposable request.",
        twoPhase: true,
        timeoutMs: 60_000,
      }),
    );
    const open = await operations.chat(source);
    expect(open.questions.map((q) => q.id)).toContain(question.id);
    expect(open.approvals.map((a) => a.id)).toContain(approval.id);
    const readOnly = await operations.chat(source, false);
    expect(readOnly.questions).toHaveLength(0);
    expect(readOnly.approvals).toHaveLength(0);
    const alternative = await operations.chat(wrong);
    expect(alternative.questions).toHaveLength(0);
    expect(alternative.approvals).toHaveLength(0);
    await expect(operations.needsInput(source)).resolves.toBe(true);
    await expect(operations.needsInput(wrong)).resolves.toBe(false);
    const answer = {
      kind: "question",
      id: question.id,
      answers: { choice: ["Option"] },
      requestId: "answer",
    } as const;
    const decide = {
      kind: "approval",
      approvalKind: "plugin",
      id: approval.id,
      decision: "deny",
    } as const;
    await expect(operations.operate({ ...wrong, ...answer })).rejects.toMatchObject({
      reason: "missing",
    });
    await expect(operations.operate({ ...wrong, ...decide })).rejects.toMatchObject({
      reason: "missing",
    });
    await operations.operate({ ...source, ...answer });
    await operations.operate({ ...source, ...decide });
    const closed = await operations.chat(source);
    expect(closed.questions).toHaveLength(0);
    expect(closed.approvals).toHaveLength(0);
    await expect(operations.needsInput(source)).resolves.toBe(false);
    await expect(gateway.request("question.get", { id: question.id })).resolves.toMatchObject({
      question: { status: "answered", answers: { answers: { choice: ["chosen"] } } },
    });
  });
  it("keeps revisions for memory and workspace skill edits and limits a skill toggle to one agent", async () => {
    const memory = { ...target, file: { kind: "memory" } } as const;
    const oldMemory = await operations.file(memory);
    const write = {
      ...memory,
      kind: "saveFile",
      content: "Saved by client one",
      workspace: oldMemory.workspace,
      revision: oldMemory.revision,
    } as const;
    await operations.manage(write);
    await expect(operations.manage({ ...write, content: "Stale edit" })).rejects.toMatchObject({
      reason: "conflict",
    });
    expect((await operations.file(memory)).content).toBe(write.content);
    const skill = (await operations.skills(target)).skills.find((s) => s.name === "scope-test");
    if (!skill) throw new Error("Workspace test skill is missing.");
    const ref = { ...target, file: { kind: "skill", key: skill.key } } as const;
    const original = await operations.file(ref);
    const update = {
      ...ref,
      kind: "saveFile",
      workspace: original.workspace,
      revision: original.revision,
      content: original.content + "\nChanged\n",
    } as const;
    await operations.manage(update);
    expect((await operations.file(ref)).content).toBe(update.content);
    await expect(operations.manage(update)).rejects.toMatchObject({ reason: "conflict" });
    await operations.manage({ ...target, kind: "enableSkill", key: skill.key, enabled: false });
    expect((await operations.skills(target)).skills.find((s) => s.key === skill.key)?.enabled).toBe(
      false,
    );
    const second = (await operations.skills({ ...target, agentId: "second" })).skills;
    expect(second.find((s) => s.key === skill.key)?.enabled).toBe(true);
    await operations.manage({ ...target, kind: "enableSkill", key: skill.key, enabled: true });
    expect((await operations.skills(target)).skills.find((s) => s.key === skill.key)?.enabled).toBe(
      true,
    );
  });
  it("creates one scheduled job on retry and rejects edits from a stale revision and from another agent", async () => {
    const input = {
      ...target,
      kind: "createJob",
      name: "Scheduled check",
      prompt: "Check the result",
      schedule: { kind: "every", everyMs: 2_592_000_000 },
      requestId: "scheduled",
    } as const;
    expect(await operations.hasJobDeclaration(input)).toBe(false);
    await operations.manage(input);
    expect(await operations.hasJobDeclaration(input)).toBe(true);
    await operations.manage(input);
    const listed = (await operations.jobs(target)).jobs.filter((j) => j.name === input.name);
    expect(listed).toHaveLength(1);
    const old = listed[0];
    if (!old) throw new Error("Scheduled job is missing.");
    const edit = {
      ...target,
      kind: "editJob",
      jobId: old.id,
      revision: old.revision,
      name: "Edited scheduled check",
      prompt: "Updated",
      schedule: input.schedule,
    } as const;
    await expect(operations.manage({ ...edit, agentId: "second" })).rejects.toMatchObject({
      reason: "missing",
    });
    await operations.manage(edit);
    await operations.manage(input);
    await expect(operations.manage({ ...edit, prompt: "Stale edit" })).rejects.toMatchObject({
      reason: "conflict",
    });
    const next = (await operations.jobs(target)).jobs.find((j) => j.id === old.id);
    if (!next) throw new Error("Edited job is missing.");
    expect(next.prompt).toBe(edit.prompt);
    await operations.manage({
      ...target,
      kind: "enableJob",
      jobId: old.id,
      enabled: false,
      revision: next.revision,
    });
    const paused = (await operations.jobs(target)).jobs.find((j) => j.id === old.id);
    if (!paused) throw new Error("Disabled job is missing.");
    expect(paused.enabled).toBe(false);
    expect((await operations.runs({ ...target, jobId: paused.id })).runs).toEqual([]);
    const unavailableRun = { ...target, jobId: paused.id, run: { runId: "unknown-test-run" } };
    await expect(operations.runHistory(unavailableRun)).rejects.toMatchObject({
      reason: "missing",
    });
    await expect(
      operations.runHistory({ ...unavailableRun, agentId: "second" }),
    ).rejects.toMatchObject({ reason: "missing" });
    await operations.manage({
      ...target,
      kind: "removeJob",
      jobId: paused.id,
      revision: paused.revision,
    });
    expect((await operations.jobs(target)).jobs.some((j) => j.id === old.id)).toBe(false);
  });
});

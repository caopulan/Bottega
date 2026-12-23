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
import {
  EnvironmentId,
  EventId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { afterAll, beforeAll, describe, expect, it } from "@effect/vitest";
import * as ServerConfig from "../../config.ts";
import * as DocumentText from "../../provider/DocumentText.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as Sqlite from "../../persistence/Sqlite.ts";
import { makeAssignments } from "./assignments.ts";
import { makeChatOutbox } from "./chatOutbox.ts";
import { createPendingAttachmentId } from "../../attachmentStore.ts";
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

const binary = process.env.BOTTEGA_OPENCLAW_TEST_BINARY;
const evaluationModel = process.env.BOTTEGA_OPENCLAW_TEST_MODEL;
const ApprovalId = Schema.Struct({ id: Schema.String });
const decodeAgentSkillConfig = Schema.decodeUnknownSync(
  Schema.Struct({
    config: Schema.Struct({
      agents: Schema.Struct({
        entries: Schema.Record(
          Schema.String,
          Schema.Struct({ skills: Schema.optionalKey(Schema.Array(Schema.String)) }),
        ),
      }),
    }),
  }),
);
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
  let observeLog: ((line: string) => void) | undefined;
  let operations: ReturnType<typeof makeOpenClawOperations>;
  const target = { bindingId: "test", agentId: "main" };
  beforeAll(async () => {
    if (!binary) throw new Error("BOTTEGA_OPENCLAW_TEST_BINARY must be an OpenClaw executable.");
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
          entries: {
            main: { workspace },
            second: { workspace: NodePath.join(root, "second"), name: "Second" },
          },
        },
        tools: { profile: "full" },
        channels: { t3: { enabled: true } },
        plugins: {
          load: {
            paths: [
              NodePath.resolve(
                import.meta.dirname,
                "../../../../../integrations/openclaw-bottega-channel",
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
          observeLog?.(line);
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
  it("admits worker-linked local chats with agent tools and advertises tool-free discussion", async () => {
    expect(decodeCapability(await gateway.request("bottega.collaboration.status", {}))).toEqual({
      version: 1,
      policy: "text-only",
      agentTools: true,
      uploads: true,
      stop: true,
    });
    const chat = {
      roomId: "a".repeat(64),
      deliveryId: "b".repeat(64),
      agentId: "main",
      title: "Worker discussion",
      text: "Discuss.",
    };
    await expect(
      gateway.request("bottega.collaboration.chat", { ...chat, workerLinked: "true" }),
    ).rejects.toThrow();
    const worktree = await NodeFSP.realpath(await NodeFSP.mkdtemp(NodePath.join(root, "worker-")));
    await operations.ensureSession({
      agentId: chat.agentId,
      prefix: "project",
      requestId: chat.deliveryId,
      sessionKey: `agent:main:t3:group:${chat.roomId}`,
      cwd: worktree,
    });
    const reply = decodeRoomReply(
      await gateway.request("bottega.collaboration.chat", { ...chat, workerLinked: true }),
    );
    expect(
      await gateway.request("sessions.describe", { agentId: "main", key: reply.sessionKey }),
    ).toMatchObject({ session: { chatType: "direct", spawnedCwd: worktree } });
    expect(reply).toMatchObject({
      policy: "agent-tools",
      agentId: chat.agentId,
      sessionKey: `agent:main:t3:group:${chat.roomId}`,
      sessionId: expect.any(String),
    });
    if (!evaluationModel) {
      expect(reply.error).toEqual(expect.stringMatching(/model|api key|auth|sign in|login/i));
      expect(reply.error).not.toBe(
        "The Agent could not complete the Bottega turn. Check model authentication and session state in OpenClaw.",
      );
    }
  });
  it("fences a stopped room delivery across retries and rejects malformed media before dispatch", async () => {
    const target = { roomId: "c".repeat(64), deliveryId: "d".repeat(64), agentId: "main" };
    expect(await gateway.request("bottega.collaboration.stop", target)).toMatchObject({
      stopped: true,
    });
    expect(await gateway.request("bottega.collaboration.stop", target)).toMatchObject({
      stopped: true,
    });
    await expect(
      gateway.request("bottega.collaboration.chat", {
        ...target,
        title: "Stop",
        text: "First message",
        workerLinked: false,
      }),
    ).rejects.toThrow();
    await expect(
      gateway.request("bottega.collaboration.chat", {
        ...target,
        deliveryId: "e".repeat(64),
        title: "Image",
        text: "Read image",
        workerLinked: false,
        attachments: [{ type: "image", fileName: "one.png", mimeType: "image/png", content: "$$" }],
      }),
    ).rejects.toThrow();
  });
  it.skipIf(Boolean(evaluationModel))(
    "delivers room image bytes to the isolated Gateway and stops that active delivery",
    async () => {
      const bytes = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2xUAAAAASUVORK5CYII=",
        "base64",
      );
      const target = { roomId: "f".repeat(64), deliveryId: "7".repeat(64), agentId: "main" };
      const mediaDirectory = NodePath.join(root, "state", "media", "inbound");
      await NodeFSP.mkdir(mediaDirectory, { recursive: true });
      const controller = new AbortController();
      const fileArrival = (async () => {
        for await (const entry of NodeFSP.watch(mediaDirectory, { signal: controller.signal })) {
          if (entry.filename && !entry.filename.startsWith(".") && entry.filename.endsWith(".png"))
            return entry.filename;
        }
        throw new Error("No room image was received");
      })();
      const run = gateway
        .request("bottega.collaboration.chat", {
          ...target,
          title: "Room image",
          workerLinked: false,
          text: "Review this image.",
          attachments: [
            {
              type: "image",
              fileName: "room-proof.png",
              mimeType: "image/png",
              content: bytes.toString("base64"),
            },
          ],
        })
        .then(
          (value) => value,
          (cause: unknown) => ({ cause }),
        );
      try {
        const observed = await Promise.race([
          fileArrival,
          run.then((cause) => {
            throw new Error("Room ended before receiving image", { cause });
          }),
        ]);
        const stopping = await gateway.request("bottega.collaboration.stop", target);
        expect(stopping).toMatchObject({ stopped: true });
        expect(await NodeFSP.readFile(NodePath.join(mediaDirectory, observed))).toEqual(bytes);
        expect(await run).toMatchObject({
          stopped: true,
          sessionKey: `agent:main:t3:group:${target.roomId}`,
        });
        expect(await gateway.request("bottega.collaboration.progress", target)).toBe(null);
      } finally {
        controller.abort();
      }
    },
  );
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
          "bottega.collaboration.discuss",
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
          "bottega.collaboration.chat",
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
          "bottega.collaboration.discuss",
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
    expect(agents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "main", name: "OpenClaw" }),
        expect.objectContaining({ id: "second", name: "Second" }),
      ]),
    );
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
    const initialAvatar = await operations.agentAvatar("second");
    const images = [
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4piEPAAMlAS7XHNW1AAAAAElFTkSuQmCC",
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQSHkGAAIqAXOPNTkbAAAAAElFTkSuQmCC",
    ];
    const name = "current-avatar.png";
    const at = NodePath.join(root, "second", name);
    for (const [index, image] of images.entries()) {
      await NodeFSP.writeFile(at, Buffer.from(image, "base64"));
      if (index === 0) {
        await gateway.request("agents.files.set", {
          agentId: "second",
          name: "IDENTITY.md",
          content: `# Identity\n- Name: Second\n- Avatar: ${name}\n`,
        });
      }
      const expected = { kind: "image", url: `data:image/png;base64,${image}` };
      expect(await operations.agentAvatar("second")).toEqual(expected);
      const agent = (await operations.agents({ avatars: true })).find(
        (agent) => agent.id === "second",
      );
      expect(agent?.avatar).toEqual(expected);
    }
    await gateway.request("agents.files.set", {
      agentId: "second",
      name: "IDENTITY.md",
      content: "# Identity\n- Name: Second\n",
    });
    expect(await operations.agentAvatar("second")).toEqual(initialAvatar);
  });
  it.live("binds a project on the Gateway and keeps a remote project as native context", () =>
    Effect.gen(function* () {
      const projectId = ProjectId.make("native-project");
      const projectTitle = "Flight planner";
      const workspaceRoot = NodePath.join(
        yield* Effect.promise(() => NodeFSP.realpath(root)),
        "flight-planner",
      );
      yield* Effect.promise(() => NodeFSP.mkdir(workspaceRoot));
      const projects = yield* ProjectStore.ProjectStoreV2;
      const iso = DateTime.formatIso(DateTime.makeUnsafe("2026-12-01T00:00:00Z"));
      yield* projects.apply({
        sequence: 1,
        eventId: EventId.make("native-project-created"),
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
          title: projectTitle,
          workspaceRoot,
          defaultModelSelection: null,
          scripts: [],
          createdAt: iso,
          updatedAt: iso,
        },
      });
      const work = yield* makeAssignments;
      const active = { gateway, operations };
      const agent = { agentId: "main", bindingId: gateway.binding.id };
      const input = {
        ...agent,
        kind: "create" as const,
        requestId: "native-local",
        project: { projectId, workspaceRoot: "/ignored/client/path" },
      };
      const first = yield* work.createProjectSession(active, input);
      expect(yield* work.createProjectSession(active, input)).toEqual(first);
      const ref = { ...agent, sessionKey: first.sessionKey };
      const describe = (key: string) =>
        Effect.promise(() => gateway.request("sessions.describe", { agentId: agent.agentId, key }));
      const local = yield* describe(first.sessionKey);
      expect(local).toMatchObject({
        session: {
          sessionId: first.sessionId,
          spawnedCwd: workspaceRoot,
          chatType: "direct",
          isMain: false,
        },
      });
      yield* Effect.promise(async () => {
        const name = "MEMORY.md";
        await NodeFSP.writeFile(NodePath.join(workspaceRoot, name), "Project notes");
        await NodeFSP.writeFile(NodePath.join(root, "workspace", name), "Assistant memory");
        await expect(
          gateway.request("sessions.files.get", {
            agentId: agent.agentId,
            sessionKey: first.sessionKey,
            path: name,
          }),
        ).resolves.toMatchObject({ file: { content: "Project notes" } });
        await expect(
          operations.file({ ...agent, file: { kind: "memory" } }),
        ).resolves.toMatchObject({ content: "Assistant memory" });
      });
      yield* work.sidebar.setTitle(ref, "Prepare for takeoff", "manual");
      yield* work.sidebar.setSettled({ ...ref, settled: true });
      const fork = yield* Effect.promise(() =>
        operations.operate({ ...ref, kind: "fork", requestId: "native-local-fork" }),
      );
      expect(fork.sessionKey).toMatch(/^agent:main:t3-project-/);
      yield* work.forkProjectSession({
        ...ref,
        parentSessionKey: first.sessionKey,
        sessionKey: fork.sessionKey,
        sessionId: fork.sessionId,
        title: "Flight plan review",
      });
      expect(yield* describe(fork.sessionKey)).toMatchObject({
        session: { spawnedCwd: workspaceRoot },
      });
      const fallback = yield* Effect.promise(() =>
        operations.ensureSession({
          agentId: agent.agentId,
          prefix: "project",
          requestId: "missing-project-directory",
          cwd: NodePath.join(root, "missing-project-directory"),
        }),
      );
      expect(fallback.cwdBound).toBe(false);
      expect(yield* describe(fallback.sessionKey)).toMatchObject({
        session: { chatType: "direct" },
      });
      const remoteId = EnvironmentId.make("remote-host");
      const remote = yield* work.createProjectSession(active, {
        ...input,
        requestId: "native-remote",
        project: {
          projectId,
          environmentId: remoteId,
          title: projectTitle,
          hostLabel: "Build machine",
          workspaceRoot,
        },
      });
      expect(yield* describe(remote.sessionKey)).not.toMatchObject({
        session: { spawnedCwd: workspaceRoot },
      });
      const linked = yield* work.linkedSessions(gateway.binding.id, () => undefined);
      expect(linked).toHaveLength(3);
      expect(linked).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            sessionKey: first.sessionKey,
            title: "Prepare for takeoff",
            sidebar: expect.objectContaining({ settledAt: expect.any(Number) }),
          }),
          expect.objectContaining({
            sessionKey: fork.sessionKey,
            title: "Flight plan review",
            projectId,
          }),
          expect.objectContaining({
            sessionKey: remote.sessionKey,
            projectEnvironmentId: remoteId,
            projectId,
            sourceThreadId: null,
          }),
        ]),
      );
      const send = {
        ...agent,
        kind: "send" as const,
        sessionKey: remote.sessionKey,
        requestId: "remote-message",
        text: "Review the plan",
      };
      const prepared = yield* work.prepareProjectSend(send);
      expect(prepared.text).toBe(send.text);
      expect(prepared).toMatchObject({
        workContext: {
          workspace: workspaceRoot,
          title: projectTitle,
          detail: { environmentId: remoteId, projectId },
        },
      });
      expect(yield* work.prepareProjectSend({ ...send, text: "/status" })).not.toHaveProperty(
        "workContext",
      );
      const sent = yield* Effect.promise(() => operations.operate(prepared));
      yield* Effect.promise(() =>
        gateway.request("agent.wait", { runId: sent.runId, timeoutMs: 10_000 }),
      );
      const history = yield* Effect.promise(() =>
        gateway.request("chat.history", { sessionKey: remote.sessionKey, limit: 10 }),
      );
      expect(history).toMatchObject({
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: "user",
            __openclaw: expect.objectContaining({
              workContext: expect.objectContaining({
                snapshot: expect.objectContaining({
                  page: "Bottega project",
                  workspace: workspaceRoot,
                }),
              }),
            }),
          }),
        ]),
      });
      const chat = yield* Effect.promise(() =>
        operations.chat({ ...agent, sessionKey: remote.sessionKey }, false),
      );
      expect(chat.messages.find((item) => item.role === "user")?.text).toBe(send.text);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(ProjectStore.layer, ProjectionStore.layer, DocumentText.layer).pipe(
          Layer.provideMerge(Sqlite.layerMemory),
          Layer.provideMerge(ServerEnvironment.layerIdentity),
          Layer.provideMerge(ServerConfig.layerTest(root, { prefix: "t3-native-project-" })),
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)),
        ),
      ),
    ),
  );
  it.live(
    "delivers the original assignment with the source Bottega project, thread and environment",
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
              text: `${instruction}\n\nBottega project: ${projectName}\nBottega thread ID: ${sourceThreadId}\nBottega environment ID: ${environmentId}`,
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
        const config = yield* ServerConfig.ServerConfig;
        const imageOperations = makeOpenClawOperations(gateway.request, () => gateway.scopes, {
          attachmentsDir: config.attachmentsDir,
          supports: gateway.supports,
        });
        const image = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2xUAAAAASUVORK5CYII=",
          "base64",
        );
        const pendingId = createPendingAttachmentId("png");
        const inputPath = NodePath.join(config.attachmentsDir, pendingId + ".png");
        yield* Effect.promise(() => NodeFSP.mkdir(config.attachmentsDir, { recursive: true }));
        yield* Effect.promise(() => NodeFSP.writeFile(inputPath, image));
        const file = {
          type: "image" as const,
          id: pendingId,
          mimeType: "image/png",
          name: "source-screen.png",
          sizeBytes: image.byteLength,
        };
        const withImage = {
          ...followUp,
          instruction: "Review the screenshot from this thread",
          requestId: "source-image-request",
          attachments: [file],
        };
        const active = { gateway, operations: imageOperations };
        const imageReceipt = yield* assignments.assign(active, withImage, "user");
        expect(imageReceipt.sessionKey).toBe(receipt.sessionKey);
        expect(imageReceipt.runId).toBeTruthy();
        yield* Effect.promise(() => NodeFSP.rm(inputPath));
        expect(yield* assignments.assign(active, withImage, "user")).toEqual(imageReceipt);
        const cards = yield* assignments.source(active, { threadId: sourceThreadId });
        expect(cards.items.find((item) => item.runId === imageReceipt.runId)).toMatchObject({
          agentId: "main",
          bindingId: gateway.binding.id,
          sessionKey: receipt.sessionKey,
          title: withImage.instruction,
        });
        if (!imageReceipt.runId) throw new Error("Missing project attachment run");
        yield* Effect.promise(() =>
          gateway.request("agent.wait", { runId: imageReceipt.runId, timeoutMs: 10_000 }),
        );
        const received = yield* Effect.promise(() =>
          imageOperations.chat({ ...target, sessionKey: receipt.sessionKey }, false),
        );
        const linked = yield* assignments.presentChat(
          { bindingId: gateway.binding.id, agentId: "main", sessionKey: receipt.sessionKey },
          received,
        );
        const posts = linked.messages.filter(
          (m) => m.role === "user" && m.text.includes(withImage.instruction),
        );
        expect(posts).toHaveLength(1);
        const post = posts[0]!;
        const presented = post.presentation?.kind === "content" ? post.presentation.parts : [];
        expect(post.origin).toMatchObject({
          kind: "t3-session",
          via: "user",
          thread: { environmentId, threadId: sourceThreadId },
        });
        expect(presented.some((part) => part.type === "image")).toBe(true);
        const wrongSource = yield* Effect.flip(
          assignments.assign(
            active,
            { ...withImage, sourceThreadId: ThreadId.make("not-a-project-thread") },
            "user",
          ),
        );
        expect(wrongSource).toMatchObject({ reason: "missing" });
      }).pipe(
        Effect.provide(
          Layer.mergeAll(ProjectStore.layer, ProjectionStore.layer, DocumentText.layer).pipe(
            Layer.provideMerge(Sqlite.layerMemory),
            Layer.provideMerge(ServerEnvironment.layerIdentity),
            Layer.provideMerge(ServerConfig.layerTest(root, { prefix: "t3-assignment-source-" })),
            Layer.provideMerge(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)),
          ),
        ),
      ),
  );
  it.live(
    "retains attachment-only queued drafts, order and revisions across clients and retries",
    () =>
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        const native = makeOpenClawOperations(gateway.request, () => gateway.scopes, {
          attachmentsDir: config.attachmentsDir,
          supports: gateway.supports,
        });
        const active = { gateway, operations: native };
        const target = yield* Effect.promise(async () => {
          const fresh = await native.operate({
            kind: "create",
            bindingId: gateway.binding.id,
            agentId: "main",
            requestId: "t3-queue-control-test",
          });
          if (!fresh.sessionId) throw new Error("Expected an identified Gateway conversation");
          return {
            bindingId: gateway.binding.id,
            agentId: "main",
            sessionKey: fresh.sessionKey,
            sessionId: fresh.sessionId,
          };
        });
        const path = NodePath.join(config.attachmentsDir);
        const upload = createPendingAttachmentId("txt");
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(path, upload + ".txt"), "queue"),
        );
        const attach = {
          type: "file" as const,
          id: upload,
          name: "note.txt",
          mimeType: "text/plain",
          sizeBytes: 5,
        };
        const queued = yield* makeChatOutbox;
        const add = {
          ...target,
          kind: "outbox" as const,
          change: {
            action: "enqueue" as const,
            requestId: "first",
            text: "",
            attachments: [attach],
          },
        };
        yield* queued.change(active, add);
        yield* Effect.promise(() => NodeFSP.unlink(NodePath.join(path, upload + ".txt")));
        yield* queued.change(active, add);
        yield* queued.change(active, {
          ...target,
          kind: "outbox",
          change: { action: "enqueue", requestId: "second", text: "other" },
        });
        expect((yield* queued.listing(target)).map((r) => r.id)).toEqual(["first", "second"]);
        yield* queued.change(active, {
          ...target,
          kind: "outbox",
          change: { action: "earlier", itemId: "second", revision: 0 },
        });
        const ordered = yield* queued.listing(target);
        expect(ordered.map((r) => r.id)).toEqual(["second", "first"]);
        const stale = yield* Effect.result(
          queued.change(active, {
            ...target,
            kind: "outbox",
            change: { action: "edit", itemId: "first", revision: 0, text: "stale" },
          }),
        );
        expect(stale._tag).toBe("Failure");
        yield* queued.change(active, {
          ...target,
          kind: "outbox",
          change: {
            action: "edit",
            itemId: "first",
            revision: ordered[1]!.revision,
            text: "see note",
          },
        });
        const [second, first] = yield* (yield* makeChatOutbox).listing(target);
        expect(first).toMatchObject({
          id: "first",
          text: "see note",
          attachments: [{ name: "note.txt" }],
        });
        expect(first!.attachments[0]!.id).not.toBe(upload);
        yield* queued.change(active, {
          ...target,
          kind: "outbox",
          change: { action: "remove", itemId: "second", revision: second!.revision },
        });
        expect((yield* queued.listing(target)).map((r) => r.id)).toEqual(["first"]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(Sqlite.layerMemory, DocumentText.layer).pipe(
            Layer.provideMerge(ServerConfig.layerTest(root, { prefix: "t3-claw-queue-" })),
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
        subscription.reject(new Error("Gateway rejected the Bottega session subscription."));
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
        allowedDecisions: ["allow-once", "deny"],
        twoPhase: true,
        timeoutMs: 60_000,
      }),
    );
    const open = await operations.chat(source);
    expect(open.questions.map((q) => q.id)).toContain(question.id);
    expect(open.approvals.find((a) => a.id === approval.id)).toMatchObject({
      title: "Review sample",
      description: "Verify this disposable request.",
      expiresAtMs: expect.any(Number),
      allowedDecisions: ["allow-once", "deny"],
    });
    await expect(
      operations.operate({
        ...source,
        kind: "approval",
        approvalKind: "plugin",
        id: approval.id,
        decision: "allow-always",
      }),
    ).rejects.toMatchObject({ reason: "forbidden" });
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
    await expect(
      operations.operate({ ...source, ...decide, sessionId: NodeCrypto.randomUUID() }),
    ).rejects.toThrow();
    await operations.operate({ ...source, ...answer });
    expect(open.sessionId).toBeTruthy();
    await operations.operate({ ...source, ...decide, sessionId: open.sessionId! });
    const closed = await operations.chat(source);
    expect(closed.questions).toHaveLength(0);
    expect(closed.approvals).toHaveLength(0);
    await expect(operations.needsInput(source)).resolves.toBe(false);
    await expect(gateway.request("question.get", { id: question.id })).resolves.toMatchObject({
      question: { status: "answered", answers: { answers: { choice: ["chosen"] } } },
    });
  });
  it("denies a native command request and clears its independent chat's attention", async () => {
    const chat = await operations.operate({
      ...target,
      kind: "create",
      requestId: "exec-decision",
    });
    const source = {
      ...target,
      sessionKey: chat.sessionKey,
      ...(chat.sessionId && { sessionId: chat.sessionId }),
    };
    const command = "echo disposable-check";
    const ticket = decodeTicket(
      await requester.request("exec.approval.request", {
        agentId: target.agentId,
        sessionKey: source.sessionKey,
        sessionId: chat.sessionId,
        command,
        host: "gateway",
        cwd: root,
        warningText: "Confirm the command.",
        unavailableDecisions: ["allow-always"],
        timeoutMs: 60_000,
        twoPhase: true,
      }),
    );
    const opened = await operations.chat(source);
    expect(opened.approvals.find((a) => a.id === ticket.id)).toMatchObject({
      kind: "exec",
      host: "gateway",
      cwd: root,
      command,
      warning: "Confirm the command.",
      allowedDecisions: ["allow-once", "deny"],
    });
    expect((await operations.pendingSessions()).get(source.agentId)?.has(source.sessionKey)).toBe(
      true,
    );
    await operations.operate({
      ...source,
      kind: "approval",
      id: ticket.id,
      approvalKind: "exec",
      decision: "deny",
    });
    expect((await operations.chat(source)).approvals).toHaveLength(0);
    expect(
      (await operations.pendingSessions()).get(source.agentId)?.has(source.sessionKey),
    ).not.toBe(true);
  });
  it("round trips forms and cancels a pending question without submitting partial answers", async () => {
    const chat = await operations.operate({ ...target, kind: "create", requestId: "form-check" });
    const source = {
      ...target,
      sessionKey: chat.sessionKey,
      ...(chat.sessionId && { sessionId: chat.sessionId }),
    };
    const ask = () =>
      requester
        .request("question.request", {
          id: NodeCrypto.randomUUID(),
          agentId: source.agentId,
          sessionKey: source.sessionKey,
          questions: [
            {
              questionId: "list",
              header: "Cities",
              question: "Enter cities",
              options: [{ label: "Shanghai", value: "sh", description: "China" }],
              defaultAnswers: ["sh"],
              presentation: "form",
              isOther: true,
              multiSelect: true,
              answerFormat: "lines",
            },
          ],
        })
        .then(decodeTicket);
    const first = await ask();
    const question = (await operations.chat(source)).questions.find((q) => q.id === first.id);
    expect(question).toMatchObject({
      expiresAtMs: expect.any(Number),
      prompts: [
        {
          presentation: "form",
          answerFormat: "lines",
          optionDescriptions: ["China"],
          defaultAnswers: ["Shanghai"],
        },
      ],
    });
    expect((await operations.pendingSessions()).get(source.agentId)?.has(source.sessionKey)).toBe(
      true,
    );
    await operations.operate({
      ...source,
      id: first.id,
      kind: "question",
      requestId: NodeCrypto.randomUUID(),
      answers: { list: ["Shanghai", "Hangzhou"] },
    });
    await expect(gateway.request("question.get", { id: first.id })).resolves.toMatchObject({
      question: { status: "answered", answers: { answers: { list: ["sh", "Hangzhou"] } } },
    });
    const second = await ask();
    await operations.operate({ ...source, id: second.id, kind: "cancelQuestion" });
    await expect(gateway.request("question.get", { id: second.id })).resolves.toMatchObject({
      question: { status: "cancelled" },
    });
    await expect(operations.needsInput(source)).resolves.toBe(false);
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
  it("creates a named assistant with an emoji and saves its role without replacing workspace content", async () => {
    const agent = { bindingId: target.bindingId, agentId: "qa-role-author" };
    await operations.createAgent({
      ...agent,
      kind: "createAgent",
      name: "QA Author",
      emoji: "✍️",
      model: evaluationModel ?? "openai/gpt-5-mini",
    });
    const scope = (await operations.agents({ avatars: true })).find(
      (row) => row.id === agent.agentId,
    );
    expect(scope?.name).toBe("QA Author");
    expect(scope?.avatar).toMatchObject({ kind: "text", text: "✍️" });
    const original = await gateway.request("agents.files.get", {
      agentId: agent.agentId,
      name: "SOUL.md",
    });
    const file = Schema.Struct({
      file: Schema.Struct({ content: Schema.optionalKey(Schema.String) }),
    });
    const originalText = Schema.decodeUnknownSync(file)(original).file.content?.trimEnd() ?? "";
    const role = "Review documents and cite sources.";
    await operations.manage({ ...agent, kind: "initializeRole", role });
    await operations.manage({ ...agent, kind: "initializeRole", role });
    const updated = Schema.decodeUnknownSync(file)(
      await gateway.request("agents.files.get", { agentId: agent.agentId, name: "SOUL.md" }),
    );
    expect(updated.file.content?.startsWith(originalText)).toBe(true);
    expect(updated.file.content?.split(role)).toHaveLength(2);
  });
  it("keeps room operations available after a new bot's config reloads", async () => {
    const agentId = "reload-proof";
    const reloaded = Promise.withResolvers<void>();
    observeLog = (line) => {
      if (line.includes("config hot reload applied") && line.includes(agentId)) reloaded.resolve();
    };
    try {
      await operations.createAgent({
        ...target,
        kind: "createAgent",
        agentId,
        name: "Reload proof",
      });
      await Promise.race([
        reloaded.promise,
        childExit?.then(() => {
          throw new Error("Gateway exited before applying the new bot");
        }),
      ]);
      expect(await gateway.request("bottega.collaboration.status", {})).toMatchObject({
        version: 1,
      });
    } finally {
      observeLog = undefined;
    }
  });
  it("restores the inherited skill selection without changing another agent", async () => {
    const id = { ...target, agentId: "second" };
    const list = await operations.skills(id);
    const skill = list.skills.find((s) => s.name === "scope-test");
    if (!skill) throw new Error("The isolated workspace skill is missing.");
    await operations.manage({ ...id, kind: "enableSkill", key: skill.key, enabled: false });
    expect((await operations.skills(id)).skills.find((s) => s.key === skill.key)?.enabled).toBe(
      false,
    );
    await operations.manage({ ...id, kind: "inheritSkills" });
    await operations.manage({ ...id, kind: "inheritSkills" });
    expect((await operations.skills(id)).skills.find((s) => s.key === skill.key)?.enabled).toBe(
      true,
    );
    const cfg = decodeAgentSkillConfig(await gateway.request("config.get", {}));
    expect(cfg.config.agents.entries.second).not.toHaveProperty("skills");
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

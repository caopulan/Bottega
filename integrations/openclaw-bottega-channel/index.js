import {
  discussionAttachments,
  discussionPreview,
  discussionTurnError,
} from "./replyProjection.js";
import { injectBotOrigin } from "./botOriginHook.js";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  defineChannelPluginEntry,
  createChatChannelPlugin,
  createChannelPluginBase,
} from "openclaw/plugin-sdk/channel-core";
import { saveMediaBuffer } from "openclaw/plugin-sdk/media-store";
import { listAgentIds } from "openclaw/plugin-sdk/agent-scope-runtime";
import { buildAgentSessionKey, buildAgentMainSessionKey } from "openclaw/plugin-sdk/routing";

const channelId = "t3";
const supportedVersion = "2026.12.2";
const protocol = Object.freeze({
  version: 1,
  policy: "text-only",
  agentTools: true,
  uploads: true,
  stop: true,
});
const hex = /^[a-f0-9]{64}$/;
const agentPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const maxText = 48_000;
let runtime;
const inFlight = new Map();
const accountIds = (cfg) => listAgentIds(cfg);
const enabled = (cfg) => cfg.channels?.t3?.enabled === true;
const resolveAccount = (cfg, accountId) => ({
  accountId: accountId ?? accountIds(cfg)[0] ?? "main",
  enabled: enabled(cfg),
});

const channel = createChatChannelPlugin({
  base: createChannelPluginBase({
    id: channelId,
    meta: {
      label: "Bottega Collaboration",
      selectionLabel: "Bottega Collaboration",
      blurb: "OpenClaw chat sessions and Worker discussions",
    },
    capabilities: {
      chatTypes: ["group"],
      media: true,
      nativeCommands: false,
      blockStreaming: false,
    },
    config: {
      listAccountIds: accountIds,
      resolveAccount,
      defaultAccountId: (cfg) => accountIds(cfg)[0] ?? "main",
      isEnabled: (account) => account.enabled,
      isConfigured: (account) => account.enabled,
      inspectAccount: (cfg, accountId) => ({
        accountId: resolveAccount(cfg, accountId).accountId,
        enabled: enabled(cfg),
        configured: enabled(cfg),
      }),
    },
    groups: {
      resolveRequireMention: () => true,
    },
  }),
});

// OpenClaw Gateway frames are limited to 25 MiB including the room prompt and base64 envelope.
const maxUploadBytes = ((25 * 1024 * 1024 - 512 * 1024) * 3) / 4;

function verifiedAttachments(files) {
  if (files === undefined) return undefined;
  if (!Array.isArray(files) || files.length > 100) throw new Error("Invalid room attachments.");
  let total = 0;
  return files.map((file) => {
    if (
      !file ||
      !["image", "file"].includes(file.type) ||
      typeof file.fileName !== "string" ||
      !file.fileName.trim() ||
      file.fileName.length > 255 ||
      typeof file.mimeType !== "string" ||
      file.mimeType.length > 100 ||
      typeof file.content !== "string" ||
      !file.content.length ||
      file.content.length > Math.ceil(maxUploadBytes / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(file.content)
    )
      throw new Error("Invalid room attachment.");
    total += Buffer.byteLength(file.content, "base64");
    if (total > maxUploadBytes) throw new Error("Room attachments exceed the Gateway frame limit.");
    return {
      type: file.type,
      mimeType: file.mimeType,
      fileName: file.fileName,
      content: file.content,
    };
  });
}

function validate(params, policy) {
  if (
    !params ||
    !hex.test(params.deliveryId ?? "") ||
    !hex.test(params.roomId ?? "") ||
    !agentPattern.test(params.agentId ?? "") ||
    typeof params.title !== "string" ||
    params.title.length > 200 ||
    typeof params.text !== "string" ||
    params.text.length > maxText ||
    typeof params.workerLinked !== "boolean"
  ) {
    throw new Error("Invalid Bottega discussion request.");
  }
  return {
    deliveryId: params.deliveryId,
    roomId: params.roomId,
    agentId: params.agentId,
    title: params.title,
    text: params.text,
    workerLinked: params.workerLinked,
    ...(params.attachments !== undefined && {
      attachments: verifiedAttachments(params.attachments),
    }),
    ...(policy === "agent-tools" && { policy }),
  };
}

function parseText(text, workerLinked) {
  const value = text.trim();
  if (!workerLinked) return { text: value.slice(0, 32_000), proposal: null };
  try {
    const parsed = JSON.parse(value.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    if (
      parsed &&
      typeof parsed.reply === "string" &&
      (parsed.proposal === null || typeof parsed.proposal === "string")
    ) {
      return {
        text: parsed.reply.slice(0, 32_000),
        proposal: parsed.proposal?.trim().slice(0, 16_000) || null,
      };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return { text: value.slice(0, 32_000), proposal: null };
}

function ensureAvailable() {
  if (!runtime || runtime.version !== supportedVersion)
    throw new Error(`Bottega discussion channel requires verified OpenClaw ${supportedVersion}.`);
  const cfg = runtime.config.current();
  if (
    !enabled(cfg) ||
    typeof runtime.channel.inbound.dispatch !== "function" ||
    typeof runtime.channel.inbound.buildContext !== "function"
  ) {
    throw new Error("Enable the Bottega collaboration channel in OpenClaw.");
  }
  return cfg;
}

async function assertRoomRuntime(cfg, agentId, sessionKey, policy) {
  const entry = await runtime.agent.session.getSessionEntryAsync({ agentId, sessionKey });
  if (entry?.status === "running" || entry?.status === "queued") {
    throw new Error("The Bottega Bot session is busy.");
  }
  if (policy === "agent-tools") return;
  if (
    entry?.acp ||
    entry?.acpSessionBinding ||
    Object.keys(entry?.cliSessionBindings ?? {}).length > 0 ||
    entry?.pluginOwnerId
  ) {
    throw new Error("External harness sessions cannot receive automated Bottega discussion input.");
  }
  if (entry?.goal) {
    throw new Error("The Bottega discussion session has an independent Goal.");
  }
  const selected = runtime.modelConfig.resolveDefaultModelForAgent({ cfg, agentId });
  const provider = entry?.providerOverride ?? selected?.provider;
  const modelId = entry?.modelOverride ?? selected?.model;
  if (!provider || !modelId) throw new Error("No verified model selection for this Agent.");
  const effective =
    entry?.agentRuntimeOverride ??
    runtime.modelConfig.resolveModelRuntimePolicy({
      config: cfg,
      provider,
      modelId,
      agentId,
      sessionKey,
    }).policy?.id;
  if (effective !== "openclaw" && effective !== "codex") {
    throw new Error(
      "Select an explicit supported OpenClaw or Codex runtime for tool-disabled Bottega discussions.",
    );
  }
  // An automatic fallback to a different, unverified harness is not allowed.
  const configured = [cfg.agents?.entries?.[agentId]?.model, cfg.agents?.defaults?.model];
  if (
    configured.some(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        Array.isArray(entry.fallbacks) &&
        entry.fallbacks.length,
    )
  ) {
    throw new Error(
      "Bottega discussion requires a model route without automatic fallback to an unverified runtime.",
    );
  }
}

async function runRoom(input, policy, assertCurrent, onProgress, onTool, abortSignal) {
  const cfg = ensureAvailable();
  if (!accountIds(cfg).includes(input.agentId))
    throw new Error("The selected native agent is unavailable.");
  if (cfg.broadcast?.[`t3:${input.roomId}`])
    throw new Error("Bottega collaboration rooms cannot use Gateway broadcast rounds.");
  const sessionKey = buildAgentSessionKey({
    agentId: input.agentId,
    channel: channelId,
    accountId: input.agentId,
    peer: { kind: "group", id: input.roomId },
    groupScope: "per-group",
  });
  if (sessionKey !== `agent:${input.agentId}:t3:group:${input.roomId}`)
    throw new Error("Unexpected Bottega session route.");
  await assertRoomRuntime(cfg, input.agentId, sessionKey, policy);
  assertCurrent?.();
  const route = {
    agentId: input.agentId,
    accountId: input.agentId,
    channel: channelId,
    sessionKey,
    mainSessionKey: buildAgentMainSessionKey({ agentId: input.agentId, mainKey: "main" }),
    lastRoutePolicy: "session",
    groupScope: "per-group",
    matchedBy: "binding.account",
  };
  const senderId = "t3-collaboration";
  const access = await runtime.channel.inbound.ingress.resolveStable({
    channelId,
    accountId: input.agentId,
    identity: { key: "t3-collaboration-sender", entryIdPrefix: "t3-entry" },
    subject: { stableId: senderId },
    conversation: { kind: "group", id: input.roomId },
    contextBinding: {
      agentId: route.agentId,
      sessionKey,
      nativeChannelId: input.roomId,
      messageId: input.deliveryId,
      inboundEventKind: "user_request",
    },
    mentionFacts: { canDetectMention: true, wasMentioned: true },
    groupPolicy: "allowlist",
    groupAllowFrom: [senderId],
    policy: { activation: { requireMention: true, allowTextCommands: false } },
  });
  assertCurrent?.();
  if (access.ingress.admission !== "dispatch")
    throw new Error("OpenClaw rejected the Bottega discussion input.");
  const instruction = input.workerLinked
    ? "\nFor a linked Worker, return a JSON object with reply (string for the room) and proposal (a suggested next instruction for the Worker, or null). Do not attempt to run or dispatch anything yourself."
    : "\nReply with discussion text only.";
  const body =
    policy === "agent-tools"
      ? input.text
      : `Bottega discussion (no tools, no execution authority).${instruction}\n\n${input.text}`;
  const media = [];
  for (const file of input.attachments ?? []) {
    abortSignal.throwIfAborted();
    const bytes = Buffer.from(file.content, "base64");
    const saved = await saveMediaBuffer(
      bytes,
      file.mimeType,
      "inbound",
      maxUploadBytes,
      NodePath.basename(file.fileName),
    );
    media.push({
      path: saved.path,
      contentType: saved.contentType ?? file.mimeType,
      fileName: NodePath.basename(file.fileName),
      sizeBytes: bytes.length,
    });
  }
  const ctxPayload = runtime.channel.inbound.buildContext({
    channelIngress: access,
    ...(media.length && { media }),
    channel: channelId,
    accountId: input.agentId,
    messageId: input.deliveryId,
    messageIdFull: input.deliveryId,
    timestamp: Date.now(),
    from: `t3:${input.roomId}`,
    sender: { id: senderId, name: "Bottega collaboration" },
    conversation: {
      kind: "group",
      id: input.roomId,
      label: input.title,
      nativeChannelId: input.roomId,
    },
    route: { agentId: route.agentId, accountId: route.accountId, routeSessionKey: sessionKey },
    reply: {
      to: `t3:${input.roomId}`,
      originatingTo: `t3:${input.roomId}`,
      replyToId: input.deliveryId,
    },
    message: { body, bodyForAgent: body, rawBody: body, commandBody: "" },
    access: {
      commands: { authorized: false },
      mentions: { canDetectMention: true, wasMentioned: true },
    },
    extra: { GroupSubject: input.title },
  });
  const parts = [];
  const errors = [];
  const attachments = new Map();
  let preview = "";
  let terminalOutcome;
  await assertRoomRuntime(cfg, input.agentId, sessionKey, policy);
  assertCurrent?.();
  const outcome = await runtime.channel.inbound.dispatch({
    cfg,
    channel: channelId,
    accountId: input.agentId,
    route,
    ctxPayload,
    delivery: {
      deliver: async (payload) => {
        if (payload.isError === true) {
          if (typeof payload.text === "string" && payload.text.trim()) errors.push(payload.text);
          return;
        }
        if (typeof payload.text === "string" && payload.text.trim()) parts.push(payload.text);
        for (const part of discussionAttachments(payload))
          if (attachments.size < 32) attachments.set(part.reference.url, part);
      },
      onError: (error) => {
        throw error;
      },
    },
    replyOptions: {
      ...(policy === "text-only" && { disableTools: true, toolsAllow: [] }),
      runId: input.deliveryId,
      abortSignal,
      onToolStart: (item) => {
        onTool(typeof item.name === "string" ? item.name.slice(0, 128) : undefined);
        return false;
      },
      onPartialReply: (payload) => {
        if (typeof payload.text === "string") preview = payload.text.slice(0, maxText);
        else if (typeof payload.delta === "string")
          preview = (payload.replace ? payload.delta : preview + payload.delta).slice(0, maxText);
        onProgress(discussionPreview(preview, input.workerLinked));
        // The preview is provisional; still let the native delivery publish its final reply.
        return false;
      },
      onAgentRunTerminalOutcome: (outcome) => {
        terminalOutcome = outcome;
      },
    },
    record: {
      onRecordError: (error) => {
        throw error;
      },
    },
  });
  if (!outcome.dispatched) throw new Error("The native OpenClaw discussion was not dispatched.");
  const entry = await runtime.agent.session.getSessionEntryAsync({
    agentId: input.agentId,
    sessionKey,
  });
  const completed =
    terminalOutcome === "completed" &&
    (parts.length > 0 || attachments.size > 0 || errors.length === 0);
  return {
    policy,
    agentId: input.agentId,
    sessionKey,
    sessionId: entry?.sessionId ?? null,
    ...(completed ? parseText(parts.join("\n"), input.workerLinked) : { text: "", proposal: null }),
    ...(completed && attachments.size && { attachments: [...attachments.values()] }),
    error: completed ? null : discussionTurnError(entry, input.deliveryId, errors),
  };
}

async function deliverRoom(raw, policy, assertCurrent) {
  const input = validate(raw, policy);
  ensureAvailable();
  const signature = NodeCrypto.createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const pending = inFlight.get(input.deliveryId);
  if (pending) {
    if (pending.signature !== signature) throw new Error("Conflicting Bottega delivery id.");
    return pending.result;
  }
  if (
    [...inFlight.values()].some(
      ({ progress }) => progress.roomId === input.roomId && progress.agentId === input.agentId,
    )
  ) {
    throw new Error("The Bottega Bot session is busy.");
  }
  const controller = new AbortController();
  const progress = {
    canStop: true,
    startedAt: Date.now(),
    activityAt: Date.now(),
    deliveryId: input.deliveryId,
    roomId: input.roomId,
    agentId: input.agentId,
    text: "",
  };
  const result = (async () => {
    const directory = NodePath.join(runtime.state.resolveStateDir(), "t3-collaboration-deliveries");
    await NodeFSP.mkdir(directory, { recursive: true, mode: 0o700 });
    const file = NodePath.join(directory, `${input.deliveryId}.json`);
    assertCurrent?.();
    let handle;
    try {
      handle = await NodeFSP.open(file, "wx", 0o600);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const saved = JSON.parse(await NodeFSP.readFile(file, "utf8"));
      if (saved.cancelled?.roomId === input.roomId && saved.cancelled.agentId === input.agentId)
        throw new Error("The room run was stopped.", { cause: error });
      if (saved.signature !== signature)
        throw new Error("Conflicting Bottega delivery id.", { cause: error });
      if (saved.result) return saved.result;
      throw new Error(
        "The previous Bottega delivery outcome is unknown; send a new message intentionally.",
        { cause: error },
      );
    }
    try {
      await handle.writeFile(JSON.stringify({ signature }));
    } finally {
      await handle.close();
    }
    const assertRunning = () => {
      assertCurrent?.();
      controller.signal.throwIfAborted();
    };
    let value;
    try {
      value = await runRoom(
        input,
        policy,
        assertRunning,
        (text) => {
          progress.text = text;
          progress.activityAt = Date.now();
          delete progress.tool;
        },
        (tool) => {
          progress.activityAt = Date.now();
          progress.tool = tool;
        },
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    }
    if (controller.signal.aborted) {
      value = {
        policy,
        agentId: input.agentId,
        sessionKey: `agent:${input.agentId}:t3:group:${input.roomId}`,
        sessionId: value?.sessionId ?? null,
        text: progress.text,
        proposal: null,
        error: null,
        stopped: true,
      };
    }
    const temporary = `${file}.tmp`;
    await NodeFSP.writeFile(temporary, JSON.stringify({ signature, result: value }), {
      mode: 0o600,
    });
    await NodeFSP.rename(temporary, file);
    return value;
  })();
  inFlight.set(input.deliveryId, { signature, result, progress, controller });
  try {
    return await result;
  } finally {
    inFlight.delete(input.deliveryId);
  }
}

async function stopRoom(params, assertCurrent) {
  ensureAvailable();
  if (
    !params ||
    !hex.test(params.deliveryId ?? "") ||
    !hex.test(params.roomId ?? "") ||
    !agentPattern.test(params.agentId ?? "")
  )
    throw new Error("Invalid Bottega stop target.");
  const item = inFlight.get(params.deliveryId);
  if (item) {
    if (item.progress.roomId !== params.roomId || item.progress.agentId !== params.agentId)
      throw new Error("The Bottega room run belongs to another participant.");
    assertCurrent?.();
    item.controller.abort();
    return { stopped: true, text: item.progress.text };
  }
  const directory = NodePath.join(runtime.state.resolveStateDir(), "t3-collaboration-deliveries");
  await NodeFSP.mkdir(directory, { recursive: true, mode: 0o700 });
  const path = NodePath.join(directory, params.deliveryId + ".json");
  assertCurrent?.();
  try {
    await NodeFSP.writeFile(
      path,
      JSON.stringify({ cancelled: { roomId: params.roomId, agentId: params.agentId } }),
      { flag: "wx", mode: 0o600 },
    );
    return { stopped: true };
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const active = inFlight.get(params.deliveryId);
    if (
      active &&
      active.progress.roomId === params.roomId &&
      active.progress.agentId === params.agentId
    ) {
      assertCurrent?.();
      active.controller.abort();
      return { stopped: true, text: active.progress.text };
    }
    const saved = JSON.parse(await NodeFSP.readFile(path, "utf8"));
    if (
      saved.result?.stopped &&
      saved.result.agentId === params.agentId &&
      saved.result.sessionKey === `agent:${params.agentId}:t3:group:${params.roomId}`
    )
      return { stopped: true, text: saved.result.text };
    return {
      stopped:
        saved.cancelled?.roomId === params.roomId && saved.cancelled.agentId === params.agentId,
    };
  }
}

export default defineChannelPluginEntry({
  id: "t3",
  name: "Bottega Collaboration",
  description: "OpenClaw chat sessions and tool-disabled Worker/peer discussions",
  plugin: channel,
  setRuntime(value) {
    runtime = value;
  },
  registerFull(api) {
    if (typeof api.on === "function") {
      api.on("before_tool_call", (event, ctx) => injectBotOrigin(event, ctx));
    }
    api.registerGatewayMethod(
      "bottega.collaboration.status",
      () => {
        ensureAvailable();
        return protocol;
      },
      { scope: "operator.read" },
    );
    api.registerGatewayMethod(
      "bottega.collaboration.progress",
      ({ params }) => {
        ensureAvailable();
        if (
          !params ||
          !hex.test(params.deliveryId ?? "") ||
          !hex.test(params.roomId ?? "") ||
          !agentPattern.test(params.agentId ?? "")
        )
          throw new Error("Invalid Bottega progress target.");
        const value = inFlight.get(params.deliveryId)?.progress;
        return value?.roomId === params.roomId && value?.agentId === params.agentId ? value : null;
      },
      { scope: "operator.write" },
    );
    api.registerGatewayMethod(
      "bottega.collaboration.stop",
      ({ params, assertHandlerCurrent }) => stopRoom(params, assertHandlerCurrent),
      {
        scope: "operator.write",
      },
    );
    api.registerGatewayMethod(
      "bottega.collaboration.discuss",
      ({ params, assertHandlerCurrent }) => deliverRoom(params, "text-only", assertHandlerCurrent),
      { scope: "operator.write" },
    );
    api.registerGatewayMethod(
      "bottega.collaboration.chat",
      ({ params, assertHandlerCurrent }) =>
        deliverRoom(params, "agent-tools", assertHandlerCurrent),
      { scope: "operator.write" },
    );
  },
});

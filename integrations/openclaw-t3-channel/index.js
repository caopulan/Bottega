import { discussionPreview, discussionAttachments } from "./replyProjection.js";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  defineChannelPluginEntry,
  createChatChannelPlugin,
  createChannelPluginBase,
} from "openclaw/plugin-sdk/channel-core";
import { listAgentIds } from "openclaw/plugin-sdk/agent-scope-runtime";
import { buildAgentSessionKey, buildAgentMainSessionKey } from "openclaw/plugin-sdk/routing";

const channelId = "t3";
const supportedVersion = "2026.12.2";
const protocol = Object.freeze({ version: 1, policy: "text-only", agentTools: true });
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
      label: "T3 Collaboration",
      selectionLabel: "T3 Collaboration",
      blurb: "Native Bot sessions and Worker discussions",
    },
    capabilities: {
      chatTypes: ["group"],
      media: false,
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
    typeof params.workerLinked !== "boolean" ||
    (policy === "agent-tools" && params.workerLinked)
  ) {
    throw new Error("Invalid T3 discussion request.");
  }
  return {
    deliveryId: params.deliveryId,
    roomId: params.roomId,
    agentId: params.agentId,
    title: params.title,
    text: params.text,
    workerLinked: params.workerLinked,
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
    throw new Error(`T3 discussion channel requires verified OpenClaw ${supportedVersion}.`);
  const cfg = runtime.config.current();
  if (
    !enabled(cfg) ||
    typeof runtime.channel.inbound.dispatch !== "function" ||
    typeof runtime.channel.inbound.buildContext !== "function"
  ) {
    throw new Error("Enable the T3 collaboration channel in OpenClaw.");
  }
  return cfg;
}

async function assertRoomRuntime(cfg, agentId, sessionKey, policy) {
  const entry = await runtime.agent.session.getSessionEntryAsync({ agentId, sessionKey });
  if (entry?.status === "running" || entry?.status === "queued") {
    throw new Error("The T3 Bot session is busy.");
  }
  if (policy === "agent-tools") return;
  if (
    entry?.acp ||
    entry?.acpSessionBinding ||
    Object.keys(entry?.cliSessionBindings ?? {}).length > 0 ||
    entry?.pluginOwnerId
  ) {
    throw new Error("External harness sessions cannot receive automated T3 discussion input.");
  }
  if (entry?.goal) {
    throw new Error("The T3 discussion session has an independent Goal.");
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
      "Select an explicit supported OpenClaw or Codex runtime for tool-disabled T3 discussions.",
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
      "T3 discussion requires a model route without automatic fallback to an unverified runtime.",
    );
  }
}

async function runRoom(input, policy, assertCurrent, onProgress) {
  const cfg = ensureAvailable();
  if (!accountIds(cfg).includes(input.agentId))
    throw new Error("The selected native agent is unavailable.");
  if (cfg.broadcast?.[`t3:${input.roomId}`])
    throw new Error("T3 collaboration rooms cannot use Gateway broadcast rounds.");
  const sessionKey = buildAgentSessionKey({
    agentId: input.agentId,
    channel: channelId,
    accountId: input.agentId,
    peer: { kind: "group", id: input.roomId },
    groupScope: "per-group",
  });
  if (sessionKey !== `agent:${input.agentId}:t3:group:${input.roomId}`)
    throw new Error("Unexpected T3 session route.");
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
    throw new Error("OpenClaw rejected the T3 discussion input.");
  const instruction = input.workerLinked
    ? "\nFor a linked Worker, return a JSON object with reply (string for the room) and proposal (the next instruction for T3 to dispatch automatically, or null). Do not attempt to run or dispatch anything yourself."
    : "\nReply with discussion text only.";
  const body =
    policy === "agent-tools"
      ? `T3 Bot session. Use the Agent's configured tools and normal permission policy.\n\n${input.text}`
      : `T3 discussion (no tools, no execution authority).${instruction}\n\n${input.text}`;
  const ctxPayload = runtime.channel.inbound.buildContext({
    channelIngress: access,
    channel: channelId,
    accountId: input.agentId,
    messageId: input.deliveryId,
    messageIdFull: input.deliveryId,
    timestamp: Date.now(),
    from: `t3:${input.roomId}`,
    sender: { id: senderId, name: "T3 collaboration" },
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
  const completed = terminalOutcome === "completed";
  return {
    policy,
    agentId: input.agentId,
    sessionKey,
    sessionId: entry?.sessionId ?? null,
    ...(completed ? parseText(parts.join("\n"), input.workerLinked) : { text: "", proposal: null }),
    ...(completed && attachments.size && { attachments: [...attachments.values()] }),
    error: completed
      ? null
      : "The Agent could not complete the T3 turn. Check model authentication and session state in OpenClaw.",
  };
}

async function deliverRoom(raw, policy, assertCurrent) {
  const input = validate(raw, policy);
  ensureAvailable();
  const signature = NodeCrypto.createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const pending = inFlight.get(input.deliveryId);
  if (pending) {
    if (pending.signature !== signature) throw new Error("Conflicting T3 delivery id.");
    return pending.result;
  }
  if (
    [...inFlight.values()].some(
      ({ progress }) => progress.roomId === input.roomId && progress.agentId === input.agentId,
    )
  ) {
    throw new Error("The T3 Bot session is busy.");
  }
  const progress = {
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
      if (saved.signature !== signature)
        throw new Error("Conflicting T3 delivery id.", { cause: error });
      if (saved.result) return saved.result;
      throw new Error(
        "The previous T3 delivery outcome is unknown; send a new message intentionally.",
        { cause: error },
      );
    }
    try {
      await handle.writeFile(JSON.stringify({ signature }));
    } finally {
      await handle.close();
    }
    const value = await runRoom(input, policy, assertCurrent, (text) => {
      progress.text = text;
    });
    const temporary = `${file}.tmp`;
    await NodeFSP.writeFile(temporary, JSON.stringify({ signature, result: value }), {
      mode: 0o600,
    });
    await NodeFSP.rename(temporary, file);
    return value;
  })();
  inFlight.set(input.deliveryId, { signature, result, progress });
  try {
    return await result;
  } finally {
    inFlight.delete(input.deliveryId);
  }
}

export default defineChannelPluginEntry({
  id: "t3",
  name: "T3 Collaboration",
  description: "Native Bot sessions and tool-disabled Worker/peer discussions",
  plugin: channel,
  setRuntime(value) {
    runtime = value;
  },
  registerFull(api) {
    api.registerGatewayMethod(
      "t3.collaboration.status",
      () => {
        ensureAvailable();
        return protocol;
      },
      { scope: "operator.read" },
    );
    api.registerGatewayMethod(
      "t3.collaboration.progress",
      ({ params }) => {
        ensureAvailable();
        if (
          !params ||
          !hex.test(params.deliveryId ?? "") ||
          !hex.test(params.roomId ?? "") ||
          !agentPattern.test(params.agentId ?? "")
        )
          throw new Error("Invalid T3 progress target.");
        const value = inFlight.get(params.deliveryId)?.progress;
        return value?.roomId === params.roomId && value?.agentId === params.agentId ? value : null;
      },
      { scope: "operator.write" },
    );
    api.registerGatewayMethod(
      "t3.collaboration.discuss",
      ({ params, assertHandlerCurrent }) => deliverRoom(params, "text-only", assertHandlerCurrent),
      { scope: "operator.write" },
    );
    api.registerGatewayMethod(
      "t3.collaboration.chat",
      ({ params, assertHandlerCurrent }) =>
        deliverRoom(params, "agent-tools", assertHandlerCurrent),
      { scope: "operator.write" },
    );
  },
});

import type { PrivateBotPushAvatar } from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { BotMainMessage } from "../../privatePush/BotMainMessage.ts";
import type { ActiveGateway } from "./assignments.ts";
import type { GatewayEvent } from "./gateway.ts";
import { isVisibleOpenClawSessionKey } from "./threadNotifications.ts";
import { projectOpenClawTranscript } from "./transcript.ts";
import { integer, text } from "./wire.ts";

const eventTarget = {
  sessionKey: Schema.String,
  agentId: text,
  sessionId: text,
  session: Schema.optional(Schema.NullOr(Schema.Struct({ agentId: text, sessionId: text }))),
  ts: integer,
};
const decodeFinalFrame = Schema.decodeUnknownOption(
  Schema.Struct({
    ...eventTarget,
    state: Schema.Literal("final"),
    runId: Schema.String,
    message: Schema.Unknown,
    stopReason: text,
  }),
);
const decodeLifecycle = Schema.decodeUnknownOption(
  Schema.Struct({
    ...eventTarget,
    phase: Schema.Literals(["start", "end"]),
    runId: Schema.String,
  }),
);
const decodePosted = Schema.decodeUnknownOption(
  Schema.Struct({
    ...eventTarget,
    messageId: text,
    runId: text,
    message: Schema.Unknown,
  }),
);
const decodeAssistant = Schema.decodeUnknownOption(
  Schema.Struct({
    role: Schema.Literal("assistant"),
    phase: text,
    stopReason: text,
    runId: text,
    __openclaw: Schema.optional(Schema.Struct({ runId: text })),
  }),
);

type Agent = Awaited<ReturnType<ActiveGateway["operations"]["agents"]>>[number];
type MessageEvent = ReturnType<typeof readMessageEvent>;
export function readMessageEvent(event: GatewayEvent) {
  if (event.event === "sessions.changed") {
    const frame = Option.getOrUndefined(decodeLifecycle(event.payload));
    if (
      !frame ||
      (frame.sessionId &&
        frame.session?.sessionId &&
        frame.sessionId !== frame.session.sessionId) ||
      (frame.agentId && frame.session?.agentId && frame.agentId !== frame.session.agentId)
    )
      return null;
    const target = {
      agentId: frame.agentId ?? frame.session?.agentId,
      sessionKey: frame.sessionKey,
      sessionId: frame.sessionId ?? frame.session?.sessionId ?? null,
      runId: frame.runId,
      at: frame.ts,
    };
    return frame.phase === "start"
      ? { kind: "started" as const, ...target }
      : { kind: "completed" as const, publication: "sessions.changed" as const, ...target };
  }
  if (event.event === "chat") {
    const frame = Option.getOrUndefined(decodeFinalFrame(event.payload));
    if (
      !frame ||
      frame.runId.startsWith("inject-") ||
      (frame.stopReason && !["stop", "end_turn", "stop_sequence"].includes(frame.stopReason))
    )
      return null;
    const message = Option.getOrUndefined(decodeAssistant(frame.message));
    if (
      !message ||
      (message.runId && message.runId !== frame.runId) ||
      (message.__openclaw?.runId && message.__openclaw.runId !== frame.runId) ||
      message.phase === "commentary" ||
      message.phase === "partial_answer" ||
      (message.stopReason && !["stop", "end_turn", "stop_sequence"].includes(message.stopReason))
    )
      return null;
    return {
      kind: "final-frame" as const,
      agentId: frame.agentId,
      sessionKey: frame.sessionKey,
      sessionId: frame.sessionId ?? null,
      runId: frame.runId,
      at: frame.ts,
    };
  }
  if (event.event !== "session.message") return null;
  const posted = Option.getOrUndefined(decodePosted(event.payload));
  if (!posted || posted.runId) return null;
  const message = Option.getOrUndefined(decodeAssistant(posted.message));
  // A run's terminal receipt decides whether its reply is visible, including heartbeat acknowledgements.
  if (
    !message ||
    message.runId ||
    message.__openclaw?.runId ||
    message.phase === "commentary" ||
    message.phase === "partial_answer" ||
    (message.stopReason && !["stop", "end_turn", "stop_sequence"].includes(message.stopReason))
  )
    return null;
  return {
    kind: "posted" as const,
    agentId: posted.agentId ?? posted.session?.agentId,
    sessionKey: posted.sessionKey,
    messageId: posted.messageId,
    message: posted.message,
    at: posted.ts,
  };
}

export function mainMessageAgent(agents: readonly Agent[], event: NonNullable<MessageEvent>) {
  const matches = agents.filter(
    (agent) =>
      isVisibleOpenClawSessionKey(agent, event.sessionKey) &&
      (!event.agentId || event.agentId === agent.id),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

type ReceiptEvent = Omit<
  Extract<NonNullable<MessageEvent>, { kind: "completed" }>,
  "publication"
> & {
  readonly publication: "chat.final" | "sessions.changed";
};

type ResolvedMessage =
  | Extract<NonNullable<MessageEvent>, { kind: "posted" }>
  | (ReceiptEvent & {
      result: Awaited<ReturnType<ActiveGateway["operations"]["runResult"]>>;
    });

export function trackMainMessageRuns() {
  const starts = new Map<string, string>();
  const sent = new Map<string, true>();
  const key = (bindingId: string, agentId: string, event: { sessionKey: string; runId: string }) =>
    JSON.stringify([bindingId, agentId, event.sessionKey, event.runId]);
  const remember = <V>(map: Map<string, V>, id: string, v: V) => {
    map.delete(id);
    map.set(id, v);
    if (map.size > 512) {
      const first = map.keys().next();
      if (!first.done) map.delete(first.value);
    }
  };
  const candidate = (
    bindingId: string,
    agentId: string,
    event: NonNullable<MessageEvent>,
  ): ReceiptEvent | Extract<NonNullable<MessageEvent>, { kind: "posted" }> | null => {
    if (event.kind === "posted") return event;
    const id = key(bindingId, agentId, event);
    if (event.kind === "started") {
      if (event.sessionId) remember(starts, id, event.sessionId);
      return null;
    }
    if (event.kind === "completed") {
      starts.delete(id);
      return event;
    }
    // chat.final has no session id on current Gateways and can also represent a UI-only publication.
    const sessionId = starts.get(id);
    if (!sessionId || (event.sessionId && event.sessionId !== sessionId)) return null;
    return { ...event, kind: "completed", publication: "chat.final", sessionId };
  };
  return {
    candidate,
    wasSent: (bindingId: string, agentId: string, event: ReceiptEvent) =>
      sent.has(key(bindingId, agentId, event)),
    markSent: (bindingId: string, agentId: string, event: ReceiptEvent) =>
      remember(sent, key(bindingId, agentId, event), true),
    clear: () => {
      starts.clear();
      sent.clear();
    },
  };
}

export function openClawMainMessage(
  bindingId: string,
  agent: Agent,
  event: ResolvedMessage,
  receivedAt: number,
  avatar: PrivateBotPushAvatar,
): BotMainMessage | null {
  let messageId: string;
  let preview: string;
  let createdAt = event.at ?? receivedAt;
  if (event.kind === "completed") {
    if (event.result.status !== "done") return null;
    preview = event.result.preview.trim();
    messageId = "run:" + event.runId;
  } else {
    const rows = projectOpenClawTranscript({ messages: [event.message] }, 2000);
    const visible = rows.filter(
      (row) =>
        row.role === "assistant" && (!row.presentation || row.presentation.kind === "content"),
    );
    const first = visible[0];
    if (!first || rows.some((row) => row.role === "tool")) return null;
    preview = visible
      .map((row) => row.text.trim())
      .filter(Boolean)
      .join("\n");
    messageId = "message:" + (event.messageId ?? first.id);
    createdAt = first.at || createdAt;
  }
  if (!preview || /^(?:NO_REPLY|HEARTBEAT_OK)$/i.test(preview)) return null;
  return {
    target: { kind: "openclaw", bindingId, agentId: agent.id, sessionKey: event.sessionKey },
    messageId,
    title: agent.name,
    text: preview,
    createdAt,
    avatar,
  };
}

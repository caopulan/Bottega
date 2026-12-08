import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { BotMainMessage } from "../../privatePush/BotMainMessage.ts";
import type { ActiveGateway } from "./assignments.ts";
import type { GatewayEvent } from "./gateway.ts";
import { projectOpenClawTranscript } from "./transcript.ts";
import { integer, text } from "./wire.ts";

const eventTarget = {
  sessionKey: Schema.String,
  agentId: text,
  session: Schema.optional(Schema.NullOr(Schema.Struct({ agentId: text, sessionId: text }))),
  ts: integer,
};
const decodeCompleted = Schema.decodeUnknownOption(
  Schema.Struct({
    ...eventTarget,
    phase: Schema.Literal("end"),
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
    const completed = Option.getOrUndefined(decodeCompleted(event.payload));
    if (!completed) return null;
    return {
      kind: "completed" as const,
      agentId: completed.agentId ?? completed.session?.agentId,
      sessionKey: completed.sessionKey,
      sessionId: completed.session?.sessionId ?? null,
      runId: completed.runId,
      at: completed.ts,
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
      agent.mainSessionKey === event.sessionKey && (!event.agentId || event.agentId === agent.id),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

type ResolvedMessage =
  | Extract<NonNullable<MessageEvent>, { kind: "posted" }>
  | (Extract<NonNullable<MessageEvent>, { kind: "completed" }> & {
      result: Awaited<ReturnType<ActiveGateway["operations"]["runResult"]>>;
    });
export function openClawMainMessage(
  bindingId: string,
  agent: Agent,
  event: ResolvedMessage,
  receivedAt: number,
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
    ...(agent.avatar?.kind === "text" && { avatar: agent.avatar }),
  };
}

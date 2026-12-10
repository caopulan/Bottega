import { expect, it } from "@effect/vitest";
import {
  mainMessageAgent,
  openClawMainMessage,
  readMessageEvent,
  trackMainMessageRuns,
} from "./mainMessages.ts";

const agent = {
  id: "ash",
  name: "Ash",
  mainSessionKey: "agent:ash:desk",
  avatar: { kind: "text", text: "🌱" },
} as const;
const completed = (sessionKey: string, agentId?: string) => {
  const event = readMessageEvent({
    event: "sessions.changed",
    payload: {
      phase: "end",
      sessionKey,
      agentId,
      runId: "run-a",
      ts: 1000,
      session: { sessionId: "session-a" },
    },
  });
  if (event?.kind !== "completed") throw new Error("Expected a terminal publication");
  return event;
};

it("matches Bottega-visible bot and project conversations while ignoring internal and group sessions", () => {
  const independentChat = `agent:ash:t3-chat-${"a".repeat(64)}`;
  const projectSession = `agent:ash:t3-project-${"b".repeat(64)}`;
  expect(mainMessageAgent([agent], completed("agent:ash:desk"))?.id).toBe("ash");
  expect(mainMessageAgent([agent], completed(independentChat))?.id).toBe("ash");
  expect(mainMessageAgent([agent], completed(projectSession))?.id).toBe("ash");
  expect(mainMessageAgent([agent], completed("agent:ash:main"))).toBeUndefined();
  expect(mainMessageAgent([agent], completed("agent:ash:t3:group:room"))).toBeUndefined();
  expect(mainMessageAgent([agent], completed("agent:ash:cron:job-1"))).toBeUndefined();
  expect(mainMessageAgent([agent], completed("agent:ash:hook:abc"))).toBeUndefined();
  expect(mainMessageAgent([agent], completed("agent:ash:subagent:sub-1"))).toBeUndefined();
  expect(
    mainMessageAgent([agent], completed(`agent:ash:t3-skills-${"c".repeat(64)}`)),
  ).toBeUndefined();
  expect(
    mainMessageAgent([agent], completed(`agent:lily:t3-chat-${"a".repeat(64)}`)),
  ).toBeUndefined();
  const global = [
    { ...agent, mainSessionKey: "global" },
    { ...agent, id: "lily", mainSessionKey: "global" },
  ];
  expect(mainMessageAgent(global, completed("global", "lily"))?.id).toBe("lily");
  expect(mainMessageAgent(global, completed("global"))).toBeUndefined();

  const chatReply = openClawMainMessage(
    "mac",
    agent,
    { ...completed(independentChat), result: { status: "done" as const, preview: "Done!" } },
    9999,
    agent.avatar,
  );
  expect(chatReply?.target).toEqual({
    kind: "openclaw",
    bindingId: "mac",
    agentId: "ash",
    sessionKey: independentChat,
  });
});

it("uses only a visible successful receipt from the named run", () => {
  const event = completed(agent.mainSessionKey, agent.id);
  const result = openClawMainMessage(
    "mac",
    agent,
    { ...event, result: { status: "done" as const, preview: "Here is your report" } },
    9999,
    agent.avatar,
  );
  expect(result).toEqual({
    target: {
      kind: "openclaw",
      bindingId: "mac",
      agentId: "ash",
      sessionKey: agent.mainSessionKey,
    },
    messageId: "run:run-a",
    title: "Ash",
    text: "Here is your report",
    avatar: agent.avatar,
    createdAt: 1000,
  });
  for (const [status, preview] of [
    ["done", ""],
    ["failed", "details"],
    ["running", "progress"],
  ] as const) {
    expect(
      openClawMainMessage("mac", agent, { ...event, result: { status, preview } }, 9999, {
        kind: "none",
      }),
    ).toBeNull();
  }
});

it("accepts independently posted visible assistant messages once and ignores run fragments", () => {
  const frame = (message: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    readMessageEvent({
      event: "session.message",
      payload: {
        sessionKey: agent.mainSessionKey,
        agentId: agent.id,
        messageId: "posted",
        message: { role: "assistant", timestamp: 2000, ...message },
        ...extra,
      },
    });
  for (const candidate of [
    frame({ role: "user", text: "user message" }),
    frame({ phase: "commentary", text: "working" }),
    frame({ role: "tool", text: "tool output" }),
    frame({ content: "reply", __openclaw: { runId: "run-a" } }),
    frame({ content: "awaiting result", stopReason: "toolUse" }),
    frame({ content: "reply" }, { runId: "run-a" }),
  ])
    expect(candidate).toBeNull();
  const direct = (message: Record<string, unknown>) => {
    const event = frame(message);
    if (event?.kind !== "posted") throw new Error("Expected a standalone publication");
    return openClawMainMessage("mac", agent, event, 9999, { kind: "none" });
  };
  const visible = direct({ content: [{ type: "image", filename: "sketch.png" }] });
  expect(visible?.text).toContain("sketch.png");
  expect(visible?.messageId).toBe("message:posted");
  expect(visible?.createdAt).toBe(2000);
  expect(direct({ content: "NO_REPLY" })).toBeNull();
  expect(direct({ content: [{ type: "thinking", thinking: "private reasoning" }] })).toBeNull();
});

it("takes the terminal session binding from either Gateway projection and rejects discrepant owners", () => {
  const payload = { phase: "end", runId: "r", sessionKey: "global", sessionId: "s", agentId: "a" };
  expect(readMessageEvent({ event: "sessions.changed", payload })).toMatchObject({
    sessionId: "s",
    agentId: "a",
  });
  expect(
    readMessageEvent({
      event: "sessions.changed",
      payload: { ...payload, session: { sessionId: "other" } },
    }),
  ).toBeNull();
  expect(
    readMessageEvent({
      event: "sessions.changed",
      payload: { ...payload, session: { agentId: "other" } },
    }),
  ).toBeNull();
});

it("never substitutes a roster avatar for the avatar attached to this reply", () => {
  const current = { kind: "image", jpegBase64: "aW1hZ2U=" } as const;
  const reply = {
    ...completed(agent.mainSessionKey, agent.id),
    result: { status: "done", preview: "Ready" },
  } as const;
  expect(openClawMainMessage("mac", agent, reply, 2000, current)?.avatar).toEqual(current);
  expect(openClawMainMessage("mac", agent, reply, 2000, { kind: "none" })?.avatar).toEqual({
    kind: "none",
  });
});

it("only accelerates a matching started main run and deduplicates its durable end", () => {
  const runs = trackMainMessageRuns();
  const target = { sessionKey: agent.mainSessionKey, agentId: agent.id, runId: "run-a" };
  const frame = readMessageEvent({
    event: "chat",
    payload: { ...target, state: "final", message: { role: "assistant", content: "Only a hint" } },
  });
  const start = readMessageEvent({
    event: "sessions.changed",
    payload: { ...target, phase: "start", sessionId: "session-a" },
  });
  if (frame?.kind !== "final-frame" || start?.kind !== "started")
    throw new Error("Expected terminal and lifecycle frames");
  expect(runs.candidate("binding", agent.id, frame)).toBeNull();
  runs.candidate("binding", agent.id, start);
  expect(runs.candidate("another-binding", agent.id, frame)).toBeNull();
  expect(runs.candidate("binding", "another-agent", frame)).toBeNull();
  expect(runs.candidate("binding", agent.id, { ...frame, runId: "wrong-run" })).toBeNull();
  expect(
    runs.candidate("binding", agent.id, { ...frame, sessionId: "different-incarnation" }),
  ).toBeNull();
  const early = runs.candidate("binding", agent.id, frame);
  expect(early).toMatchObject({
    kind: "completed",
    publication: "chat.final",
    sessionId: "session-a",
    runId: "run-a",
  });
  if (early?.kind !== "completed") throw new Error("Expected an early receipt candidate");
  const end = completed(agent.mainSessionKey, agent.id);
  expect(runs.wasSent("binding", agent.id, end)).toBe(false);
  runs.markSent("binding", agent.id, early);
  expect(runs.wasSent("binding", agent.id, end)).toBe(true);
  runs.candidate("binding", agent.id, end);
  expect(runs.candidate("binding", agent.id, frame)).toBeNull();
  expect(
    readMessageEvent({
      event: "chat",
      payload: {
        ...target,
        runId: "inject-post",
        state: "final",
        message: { role: "assistant", content: "posted" },
      },
    }),
  ).toBeNull();
  expect(
    readMessageEvent({
      event: "chat",
      payload: { ...target, state: "delta", message: { role: "assistant", content: "stream" } },
    }),
  ).toBeNull();
});

import { expect, it } from "@effect/vitest";
import { mainMessageAgent, openClawMainMessage, readMessageEvent } from "./mainMessages.ts";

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

it("matches the configured main conversation and disambiguates agents that use the same global key", () => {
  expect(mainMessageAgent([agent], completed("agent:ash:desk"))?.id).toBe("ash");
  expect(mainMessageAgent([agent], completed("agent:ash:main"))).toBeUndefined();
  expect(mainMessageAgent([agent], completed("agent:ash:t3:group:room"))).toBeUndefined();
  const global = [
    { ...agent, mainSessionKey: "global" },
    { ...agent, id: "lily", mainSessionKey: "global" },
  ];
  expect(mainMessageAgent(global, completed("global", "lily"))?.id).toBe("lily");
  expect(mainMessageAgent(global, completed("global"))).toBeUndefined();
});

it("uses only a visible successful receipt from the named run", () => {
  const event = completed(agent.mainSessionKey, agent.id);
  const result = openClawMainMessage(
    "mac",
    agent,
    { ...event, result: { status: "done" as const, preview: "Here is your report" } },
    9999,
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
      openClawMainMessage("mac", agent, { ...event, result: { status, preview } }, 9999),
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
    return openClawMainMessage("mac", agent, event, 9999);
  };
  const visible = direct({ content: [{ type: "image", filename: "sketch.png" }] });
  expect(visible?.text).toContain("sketch.png");
  expect(visible?.messageId).toBe("message:posted");
  expect(visible?.createdAt).toBe(2000);
  expect(direct({ content: "NO_REPLY" })).toBeNull();
  expect(direct({ content: [{ type: "thinking", thinking: "private reasoning" }] })).toBeNull();
});

import { expect, it } from "@effect/vitest";
import type { OpenClawChat } from "@t3tools/contracts";
import { reduceOpenClawChat } from "./openClawChat.ts";

it("keeps interleaved runs separate and restores the Gateway snapshot after reconnect", () => {
  const history: typeof OpenClawChat.Type = {
    sessionKey: "agent:main:work",
    sessionId: "session",
    messages: [],
    activeRunIds: [],
    active: false,
    liveReplies: [],
    earlier: null,
    questions: [],
    approvals: [],
  };
  const first = reduceOpenClawChat(history, {
    kind: "progress",
    runId: "one",
    text: "hello",
    replace: false,
  });
  const second = reduceOpenClawChat(first, {
    kind: "progress",
    runId: "two",
    text: "world",
    replace: false,
  });
  const continued = reduceOpenClawChat(second, {
    kind: "progress",
    runId: "one",
    text: " again",
    replace: false,
  });
  expect(continued?.liveReplies).toEqual([
    { runId: "one", text: "hello again" },
    { runId: "two", text: "world" },
  ]);
  expect(reduceOpenClawChat(continued, { kind: "snapshot", chat: history })).toBe(history);
});

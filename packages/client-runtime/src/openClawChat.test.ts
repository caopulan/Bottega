import { expect, it } from "@effect/vitest";
import type { OpenClawChat } from "@t3tools/contracts";
import { editOpenClawDraft, prepareOpenClawDraft, reduceOpenClawChat } from "./openClawChat.ts";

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

it("requires a new session to be accepted before sending an offline draft", () => {
  const offline = editOpenClawDraft(null, {
    text: "first line",
    sessionId: null,
    requestId: "first",
  });
  const reconnected = { sessionId: "replacement" };
  expect(prepareOpenClawDraft(offline, undefined)).toBeNull();
  expect(prepareOpenClawDraft(offline, reconnected)).toEqual({ kind: "review" });
  const edit = { text: "two lines", ...reconnected, requestId: "edit" };
  const revised = editOpenClawDraft(offline, edit);
  expect(prepareOpenClawDraft(revised, reconnected)).toEqual({ kind: "review" });

  const approved = { ...edit, requestId: "accepted" };
  const repeatedInput = editOpenClawDraft(approved, { ...approved, requestId: "unused" });
  const message = { kind: "send", ...approved };
  expect(prepareOpenClawDraft(approved, reconnected)).toEqual(message);
  expect(prepareOpenClawDraft(repeatedInput, reconnected)).toEqual(message);
  expect(prepareOpenClawDraft(approved, { sessionId: "another" })).toEqual({ kind: "review" });
  expect(editOpenClawDraft(approved, { ...approved, text: "" })).toBeNull();
});

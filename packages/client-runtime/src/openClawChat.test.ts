import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ThreadId,
  type OpenClawChat,
  type OpenClawChatMessage,
} from "@t3tools/contracts";
import { AtomRegistry } from "effect/reactivity";
import { mFallback } from "gt-i18n";
import { openClawHistoryRows } from "./openClawTranscript.ts";
import {
  editOpenClawDraft,
  makeOpenClawComposerRequests,
  openClawChatDraft,
  openClawDirectMessage,
  openClawDirectoryRows,
  openClawMainSessionKey,
  openClawSessionRows,
  prepareOpenClawDraft,
  reduceOpenClawChat,
} from "./openClawChat.ts";

it("retries the same Bot draft with its original admission id and prevents duplicate in-flight sends", () => {
  const requests = makeOpenClawComposerRequests();
  let counter = 0;
  const id = () => String(++counter);
  const first = requests.begin("source", "review", id);
  expect(first).toBe("1");
  expect(requests.begin("source", "review", id)).toBeNull();
  requests.finish("source", "1", false);
  expect(requests.begin("source", "review", id)).toBe("1");
  requests.finish("source", "1", true);
  expect(requests.begin("source", "review", id)).toBe("2");
});

it("keeps webhook inputs and both assistant turns visible in Zen mode", () => {
  const reply = { role: "assistant", at: 0, text: "reply" } as const;
  const rows = openClawHistoryRows(
    [
      { ...reply, id: "before" },
      {
        role: "system",
        id: "notice",
        at: 0,
        text: "Archive ready\n12 records",
        source: "webhook",
        senderLabel: "Build service",
      },
      { ...reply, id: "after" },
    ],
    "zen",
    mFallback,
  );
  expect(rows.map((row) => row.message.id)).toEqual(["before", "notice", "after"]);
  expect(rows[1]?.view).toMatchObject({
    kind: "webhook",
    label: "Webhook",
    sender: "Build service",
    summary: "Archive ready",
    keepSummaryOpen: true,
    parts: [{ type: "text", text: "12 records" }],
  });
});

it("keeps interactive and shortened first lines in the full webhook body", () => {
  for (const [text, summary] of [
    ["[View the report](https://example.org/report)\nMore detail", "View the report"],
    ["Use `build`\nNext step", "Use build"],
    ["Only one line", "Only one line"],
    ["Title\n---\nDetails", "Title"],
    ["界".repeat(161) + "\nDetails", "界".repeat(159) + "…"],
  ] as const) {
    const rows = openClawHistoryRows(
      [{ id: "notice", at: 0, role: "system", source: "webhook", text }],
      "showAll",
      mFallback,
    );
    expect(rows[0]?.view).toMatchObject({
      kind: "webhook",
      summary,
      keepSummaryOpen: false,
      parts: [{ text }],
    });
  }
});

it("promotes a simple heading, keeping the original indentation, attachments and copy text", () => {
  const text = "\n# **Archive ready**\r\n\r\n    ls archive";
  const file = { type: "file", name: "report.csv" } as const;
  const [row] = openClawHistoryRows(
    [
      {
        id: "notice",
        at: 0,
        role: "system",
        source: "webhook",
        text,
        presentation: { kind: "content", parts: [{ type: "text", text }, file] },
      },
    ],
    "showAll",
    mFallback,
  );
  expect(row?.message.text).toBe(text);
  expect(row?.view).toMatchObject({
    kind: "webhook",
    summary: "Archive ready",
    keepSummaryOpen: true,
    mediaCount: 1,
    parts: [{ type: "text", text: "    ls archive" }, file],
  });
});

it("uses the same tool visibility for current and legacy history and keeps each run's final reply", () => {
  const text = { role: "assistant", at: 0, text: "reply" } as const;
  const rows: OpenClawChatMessage[] = [
    { ...text, id: "user", role: "user" },
    { ...text, id: "one-intro", runId: "one" },
    { ...text, id: "two-final", runId: "two" },
    { ...text, id: "thought", presentation: { kind: "reasoning" } },
    {
      ...text,
      id: "pass",
      role: "tool",
      presentation: { kind: "tool", title: "Read", status: "completed" },
    },
    {
      ...text,
      id: "fail",
      role: "tool",
      presentation: { kind: "tool", title: "Read", status: "failed" },
    },
    { ...text, id: "old-tool", role: "tool" },
    { ...text, id: "one-final", runId: "one" },
  ];
  const hidden = openClawHistoryRows(rows, "hideSuccessful", mFallback);
  expect(hidden.map((r) => r.message.id)).toEqual([
    "user",
    "one-intro",
    "two-final",
    "thought",
    "fail",
    "old-tool",
    "one-final",
  ]);
  expect(hidden.find((r) => r.message.id === "one-intro")?.showMeta).toBe(false);
  expect(openClawHistoryRows(rows, "hideAll", mFallback).map((r) => r.message.id)).toEqual([
    "user",
    "one-intro",
    "two-final",
    "thought",
    "one-final",
  ]);
  expect(openClawHistoryRows(rows, "zen", mFallback).map((r) => r.message.id)).toEqual([
    "user",
    "two-final",
    "one-final",
  ]);
});

it("lists each agent with its own destination and distinguishes agents with the same name", () => {
  const rows = openClawDirectoryRows([
    {
      id: "main",
      name: "main",
      activity: { kind: "running", sessionKey: "agent:main:main" },
    },
    {
      id: "research",
      name: "Review",
      activity: { kind: "running", sessionKey: "agent:research:work" },
      running: true,
    },
    {
      id: "editor",
      name: "Review",
      mainSessionKey: "global",
      activity: { kind: "unread", sessionKey: "global" },
    },
  ]);
  expect(rows).toEqual([
    { agentId: "main", label: "OpenClaw", sessionKey: "agent:main:main", status: "running" },
    {
      agentId: "research",
      label: "Review (research)",
      sessionKey: "agent:research:main",
      status: "running",
    },
    { agentId: "editor", label: "Review (editor)", sessionKey: "global", status: "unread" },
  ]);
});

it("pins the same main conversation even when a page omits it or another chat is named main", () => {
  const agent = { id: "research", name: "Research" };
  const key = openClawMainSessionKey(agent);
  expect(key).toBe("agent:research:main");
  expect(openClawMainSessionKey({ ...agent, mainSessionKey: "global" })).toBe("global");
  const child = {
    key: `agent:research:t3-chat-${"a".repeat(64)}`,
    title: "main",
    sessionId: "review",
    updatedAt: 9,
    active: false,
  };
  const main = { ...child, key, title: "From another channel", active: true };
  expect(openClawSessionRows(key, [child, main]).map((s) => [s.key, s.title, s.active])).toEqual([
    [key, "main", true],
    [child.key, "main", false],
  ]);
  expect(openClawSessionRows(key, [child]).map((s) => s.key)).toEqual([key, child.key]);
  expect(openClawSessionRows(key, []).map((s) => s.key)).toEqual([key]);
  expect(
    openClawSessionRows(key, [
      { ...child, key: "agent:research:t3-project-" + "b".repeat(64) },
      { ...child, key: "agent:research:t3:group:room" },
    ]).map((s) => s.key),
  ).toEqual([key]);
  expect(openClawSessionRows(key, [child], "unread")[0]).toMatchObject({ key, unread: true });
});

it("sends the original mention to the agent's main conversation with its T3 source", () => {
  const text = "@openclaw-agent 跟进一下这个\n保留第二行";
  expect(
    openClawDirectMessage({
      agent: { id: "research", mainSessionKey: "agent:research:custom" },
      threadId: ThreadId.make("thread-1"),
      environmentId: EnvironmentId.make("host-1"),
      projectName: "Research project",
      requestId: "request-1",
      text,
    }),
  ).toEqual({
    kind: "send",
    agentId: "research",
    sessionKey: "agent:research:custom",
    requestId: "request-1",
    text: `${text}\n\nT3 project: Research project\nT3 thread ID: thread-1\nT3 environment ID: host-1`,
  });
});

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

it("restores a draft only in its Gateway conversation and ignores superseded send receipts", () => {
  const registry = AtomRegistry.make();
  const env = EnvironmentId.make("host");
  const target = { bindingId: "gateway", agentId: "main", sessionKey: "agent:main:main" };
  const editor = openClawChatDraft(env, target);
  const first = { text: "first", requestId: "one", sessionId: "session" };
  const edited = { ...first, text: "second", requestId: "two" };
  registry.set(editor, { draft: first });
  registry.set(editor, { draft: edited });
  registry.set(editor, { draft: null, expectedRequest: "one" });
  expect(registry.get(openClawChatDraft(env, { ...target }))).toEqual(edited);
  expect(registry.get(openClawChatDraft(env, { ...target, bindingId: "replacement" }))).toBeNull();
  expect(registry.get(openClawChatDraft(EnvironmentId.make("remote"), target))).toBeNull();
  registry.set(editor, { draft: null, expectedRequest: "two" });
  expect(registry.get(editor)).toBeNull();
  registry.dispose();
});

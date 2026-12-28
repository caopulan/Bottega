import { expect, it } from "@effect/vitest";
import {
  ChatAttachmentId,
  EnvironmentId,
  ThreadId,
  type OpenClawChat,
  type OpenClawChatMessage,
  type CollaborationMember,
  type CollaborationMessage,
} from "@renaissancemind/contracts";
import { AtomRegistry } from "effect/reactivity";
import { mFallback } from "gt-i18n";
import {
  collaborationTranscriptMessages,
  computeOpenClawInlineDiff,
  findOpenClawTranscriptMatches,
  formatOpenClawDuration,
  formatOpenClawQuotedSelection,
  openClawConversationTurns,
  openClawHistoryRows,
  openClawRelativeFileLink,
  openClawTimelineBlocks,
  openClawAttachmentDownload,
  openClawAttachmentRequest,
  summarizeBotQuoteText,
  summarizeOpenClawWorkEntries,
  timelineWithLiveReplies,
} from "./openClawTranscript.ts";
import {
  editOpenClawDraft,
  loadOpenClawEarlierHistory,
  loadOpenClawHistoryUntilMessage,
  makeOpenClawComposerRequests,
  mergeOpenClawChatHistory,
  openClawAttachmentDraft,
  openClawChatDraft,
  openClawChatViewOptions,
  openClawComposerSubmission,
  openClawDirectMessage,
  openClawDirectoryRows,
  openClawMainSessionKey,
  openClawQueuedInputs,
  openClawSessionRows,
  openClawTurnControls,
  overlayOpenClawLiveMessages,
  prepareOpenClawDraft,
  prependOpenClawHistoryPage,
  presentOpenClawChat,
  reduceOpenClawChat,
  selectOpenClawSessionPage,
  type OpenClawHistoryState,
  type OpenClawOptimisticSend,
} from "./openClawChat.ts";
import { nextSidebarHistoryLimit } from "./state/sidebarPresentation.ts";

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

it("reuses the exact prepared file references on retry and isolates source threads", () => {
  const requests = makeOpenClawComposerRequests();
  const id = requests.begin("source-a", "review with a file", () => "request")!;
  const files = [
    {
      type: "image" as const,
      id: "pending-img",
      name: "screen.png",
      mimeType: "image/png",
      sizeBytes: 32,
    },
  ];
  requests.keepPrepared("source-a", id, files);
  requests.finish("source-a", id, false);
  const retry = requests.begin("source-a", "review with a file", () => "incorrect")!;
  expect(retry).toBe(id);
  expect(requests.prepared("source-a", retry)).toBe(files);
  expect(requests.prepared("source-b", retry)).toBeUndefined();
  requests.finish("source-a", "different", true);
  expect(requests.prepared("source-a", id)).toBe(files);
  requests.finish("source-a", id, true);
  expect(requests.prepared("source-a", id)).toBeUndefined();
});

it("settles projected Bot deliveries once, including failures before and after admission", async () => {
  const requests = makeOpenClawComposerRequests();
  let serial = 0,
    settled = 0;
  const begin = () => requests.begin("source", "same draft", () => String(++serial))!;
  const settle = () => {
    settled++;
  };
  const pending = begin();
  await expect(
    requests.run("source", pending, () => Promise.reject(new Error("disconnected")), settle),
  ).rejects.toThrow("disconnected");
  expect(begin()).toBe(pending);
  await expect(
    requests.run(
      "source",
      pending,
      async (accepted) => {
        accepted();
        expect(requests.begin("source", "new", () => String(++serial))).toBeNull();
        throw new Error("draft changed");
      },
      settle,
    ),
  ).rejects.toThrow("draft changed");
  expect(begin()).not.toBe(pending);
  expect(settled).toBe(2);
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
    kind: "event",
    label: "Webhook",
    sender: "Build service",
    summary: "Archive ready",
    keepSummaryOpen: true,
    parts: [{ type: "text", text: "12 records" }],
  });
});

it("projects Room and direct inputs through the same message and event views", () => {
  const environmentId = EnvironmentId.make("local");
  const threadId = ThreadId.make("worker");
  const base = { roomId: "room", ordinal: 1, at: 0, mentions: [] };
  const worker = { kind: "worker", name: "Release QA", threadId } as const;
  const agent = { environmentId, bindingId: "gateway", agentId: "reviewer" };
  const room: CollaborationMessage[] = [
    { ...base, id: "human", author: { kind: "user", name: "You" }, kind: "chat", text: "Review" },
    { ...base, id: "mcp", author: worker, kind: "chat", text: "Deploy checked\n\nThree files" },
    { ...base, id: "result", author: worker, kind: "worker-result", text: "Tests finished" },
    {
      ...base,
      id: "bot-1",
      author: { kind: "bot", memberId: "reviewer", agent, name: "Reviewer" },
      kind: "chat",
      text: "Checked",
    },
    {
      ...base,
      id: "bot-2",
      author: {
        kind: "bot",
        memberId: "planner",
        agent: { ...agent, agentId: "planner" },
        name: "Planner",
      },
      kind: "chat",
      text: "Done",
    },
    {
      ...base,
      id: "error",
      author: { kind: "system", name: "T3", severity: "error" },
      kind: "notice",
      text: "A delivery failed",
    },
  ];
  const messages = collaborationTranscriptMessages(room, environmentId);
  const rows = openClawHistoryRows(messages, "zen", mFallback);
  expect(rows.map((entry) => entry.view.kind)).toEqual([
    "message",
    "event",
    "event",
    "message",
    "message",
    "divider",
  ]);
  expect(rows[1]?.view).toMatchObject({
    kind: "event",
    event: "mcp",
    label: "MCP",
    sender: "Release QA",
    sourceThread: { environmentId, threadId, title: "Release QA" },
  });
  expect(rows[2]?.view).toMatchObject({ kind: "event", event: "worker-result" });
  expect(rows.slice(3, 5).map((entry) => entry.message.senderLabel)).toEqual([
    "Reviewer",
    "Planner",
  ]);
  expect(rows[5]?.view).toMatchObject({ kind: "divider", failed: true });
  const [direct] = openClawHistoryRows(
    [
      {
        id: "assignment",
        at: 0,
        role: "user",
        text: "Deploy checked\n\nThree files",
        origin: {
          kind: "t3-session",
          via: "mcp",
          thread: { environmentId, threadId, title: "Release QA" },
        },
      },
    ],
    "zen",
    mFallback,
  );
  expect(direct?.view).toEqual(rows[1]?.view);
  const [notification] = openClawHistoryRows(
    [
      {
        id: "notify",
        role: "system",
        at: 0,
        source: "webhook",
        text: "Please confirm the deployment",
        origin: {
          kind: "t3-notification",
          status: "needs_user",
          sender: "Release QA",
          thread: { environmentId, threadId, title: "Release QA" },
        },
      },
    ],
    "zen",
    mFallback,
  );
  expect(notification?.view).toMatchObject({
    kind: "event",
    event: "mcp",
    label: "Session message",
    sourceThread: { environmentId, threadId, title: "Release QA" },
    status: { label: "Needs you", tone: "warning" },
  });
  const [legacyNotification] = openClawHistoryRows(
    [
      {
        id: "legacy-notify",
        at: 0,
        role: "system",
        source: "webhook",
        text: "Build ready",
        origin: {
          kind: "t3-notification",
          status: "completed",
          sender: "Release QA",
          thread: null,
          unscopedThreadId: threadId,
        },
      },
    ],
    "zen",
    mFallback,
  );
  expect(legacyNotification?.view).toMatchObject({
    kind: "event",
    sourceThread: { environmentId: null, threadId, title: "Release QA" },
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
      kind: "event",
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
    kind: "event",
    summary: "Archive ready",
    keepSummaryOpen: true,
    mediaCount: 1,
    parts: [{ type: "text", text: "    ls archive" }, file],
  });
});

it("groups adjacent visible work from one run without hiding event cards or merging unrelated runs", () => {
  const tool = {
    at: 0,
    text: "Result",
    role: "tool" as const,
    presentation: { kind: "tool" as const, title: "Read", status: "completed" as const },
  };
  const messages: OpenClawChatMessage[] = [
    { ...tool, id: "a", runId: "one" },
    { ...tool, id: "b", runId: "one" },
    { ...tool, id: "c", runId: "two" },
    { id: "event", at: 0, role: "system", source: "webhook", text: "Event" },
    { ...tool, id: "d", runId: "one" },
  ];
  const blocks = openClawTimelineBlocks(messages, "showAll", mFallback);
  expect(blocks.map((block) => block.kind)).toEqual(["work-group", "row", "row", "row"]);
  expect(blocks[0]).toMatchObject({
    entries: [{ message: { id: "a" } }, { message: { id: "b" } }],
  });
  expect(openClawTimelineBlocks(messages, "zen", mFallback)).toMatchObject([
    { kind: "row", row: { message: { id: "event" } } },
  ]);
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

it("hides only confirmed no-change receipts by default and restores them in expanded activity", () => {
  const tool = { kind: "tool", title: "Automations", status: "completed" } as const;
  const receipt = {
    id: "receipt",
    at: 1,
    role: "tool",
    text: '{"ok":true,"outcome":"no_change"}',
    presentation: { ...tool, noChangeReceipt: true },
  } as const;
  const messages: OpenClawChatMessage[] = [
    { ...receipt, runId: "quiet" },
    { ...receipt, runId: "mixed", id: "another" },
    { ...receipt, runId: "mixed", id: "normal", presentation: tool },
    { id: "reply", runId: "mixed", at: 2, role: "assistant", text: "Reminder" },
    { ...receipt, runId: "failed", id: "failed", presentation: { ...tool, status: "failed" } },
  ];
  const registry = AtomRegistry.make();
  const { activityMode } = registry.get(openClawChatViewOptions("main"));
  registry.dispose();
  expect(openClawConversationTurns(messages, "showAll", mFallback, activityMode)).toMatchObject([
    {
      turn: {
        runId: "mixed",
        segments: [{ entries: [{ message: { id: "normal" } }] }, { message: { id: "reply" } }],
      },
    },
    { turn: { runId: "failed" } },
  ]);
  for (const mode of ["expanded", undefined] as const) {
    expect(openClawConversationTurns(messages, "showAll", mFallback, mode)).toMatchObject([
      { turn: { runId: "quiet" } },
      {
        turn: {
          runId: "mixed",
          segments: [
            { entries: [{ message: { id: "another" } }, { message: { id: "normal" } }] },
            { message: { id: "reply" } },
          ],
        },
      },
      { turn: { runId: "failed" } },
    ]);
  }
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
      avatar: { kind: "text", text: "🦊" },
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
    {
      agentId: "main",
      name: "OpenClaw",
      label: "OpenClaw",
      sessionKey: "agent:main:main",
      status: "running",
    },
    {
      agentId: "research",
      name: "Review",
      label: "Review (research)",
      avatar: { kind: "text", text: "🦊" },
      sessionKey: "agent:research:main",
      status: "running",
    },
    {
      agentId: "editor",
      name: "Review",
      label: "Review (editor)",
      sessionKey: "global",
      status: "unread",
    },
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
  expect(
    openClawSessionRows(key, [child, main], undefined, [], { includeMain: false }).map(
      (s) => s.key,
    ),
  ).toEqual([child.key]);
  expect(openClawSessionRows(key, [], undefined, [], { includeMain: false })).toEqual([]);
  expect(openClawSessionRows(key, []).map((s) => s.key)).toEqual([key]);
  expect(
    openClawSessionRows(key, [
      { ...child, key: "agent:research:t3-project-" + "b".repeat(64) },
      { ...child, key: "agent:research:t3:group:room" },
    ]).map((s) => s.key),
  ).toEqual([key]);
  expect(openClawSessionRows(key, [child], "unread")[0]).toMatchObject({ key, unread: true });
  const newer = { ...child, key: `agent:research:t3-chat-${"c".repeat(64)}`, updatedAt: 12 };
  const oldest = { ...child, key: `agent:research:t3-chat-${"d".repeat(64)}`, updatedAt: 1 };
  const rows = [child, oldest, newer];
  expect(
    openClawSessionRows(key, rows, undefined, [
      { key: oldest.key, pinned: true, settled: false },
    ]).map((row) => row.key),
  ).toEqual([key, oldest.key, newer.key, child.key]);
  const organized = openClawSessionRows(key, rows, undefined, [
    { key, pinned: false, settled: false },
    { key: newer.key, pinned: null, settled: true },
  ]);
  expect(organized.filter((row) => !row.settled).map((row) => row.key)).toEqual([
    child.key,
    oldest.key,
    key,
  ]);
  expect(organized.find((row) => row.key === newer.key)?.settled).toBe(true);
});

it("reveals older OpenClaw chats in session history order and keeps the open chat on collapse", () => {
  const nowMs = Date.parse("2026-12-08T12:00:00Z");
  const mainKey = "agent:research:main";
  const chat = (title: string, order: number) => ({
    key: `agent:research:t3-chat-${order.toString(16).padStart(64, "0")}`,
    title,
    sessionId: null,
    updatedAt: nowMs - 86_400_000 - order,
    active: false,
  });
  const older = Array.from({ length: 12 }, (_, index) => chat(`History ${index}`, index));
  const pinned = chat("Pinned", 12);
  const selected = chat("Open", 13);
  const settled = chat("Settled", 14);
  const rows = openClawSessionRows(
    mainKey,
    [
      ...older,
      pinned,
      selected,
      settled,
      { ...chat("Running", 15), active: true },
      { ...chat("Unread", 16), unread: true },
      { ...chat("Recent", 17), updatedAt: nowMs - 3_600_000 },
      { ...chat("Metadata edit", 18), updatedAt: nowMs, lastActivityAt: nowMs - 3_600_001 },
    ],
    undefined,
    [
      { key: pinned.key, pinned: true, settled: false },
      { key: settled.key, pinned: null, settled: true },
    ],
  );
  const page = (historyLimit: number) =>
    selectOpenClawSessionPage({
      rows,
      selected: selected.key,
      nowMs,
      historyLimit,
    });
  const collapsed = page(0);
  expect(collapsed.threads.map((row) => row.title)).toEqual([
    "main",
    "Pinned",
    "Recent",
    "Open",
    "Running",
    "Unread",
  ]);
  expect(collapsed.settled.map((row) => row.title)).toEqual(["Settled"]);
  const limit = nextSidebarHistoryLimit();
  const expanded = page(limit);
  expect(expanded.hiddenHistoryCount).toBe(collapsed.hiddenHistoryCount - 10);
  expect(
    expanded.threads.filter((row) => !collapsed.threads.includes(row)).map((row) => row.title),
  ).toEqual(["Metadata edit", ...older.slice(0, 9).map((row) => row.title)]);
  const all = page(nextSidebarHistoryLimit(limit));
  expect(all.hiddenHistoryCount).toBe(0);
  expect(all.threads).toHaveLength(rows.length - 1);
  expect(
    selectOpenClawSessionPage({
      rows: openClawSessionRows(mainKey, []),
      nowMs,
      historyLimit: 0,
    }).hiddenHistoryCount,
  ).toBe(0);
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
    text: `${text}\n\nBottega project: Research project\nBottega thread ID: thread-1\nBottega environment ID: host-1`,
  });
});

it("shows one current turn and leaves only waiting user messages in the queue", () => {
  const history: typeof OpenClawChat.Type = {
    sessionKey: "agent:main:work",
    sessionId: "session",
    messages: [],
    activeRunIds: ["two", "cancelled", "one"],
    active: true,
    liveReplies: [],
    pendingInputs: [
      { id: "queued", runId: "two", text: "Later", state: "queued", canSteer: true },
      { id: "terminal", runId: "cancelled", text: "", state: "cancelled", canSteer: false },
    ],
    earlier: null,
    questions: [],
    approvals: [],
  };
  expect(openClawTurnControls(history).runId).toBe("one");
  expect(openClawQueuedInputs(history).map((item) => item.text)).toEqual(["Later"]);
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
  expect(continued?.liveReplies).toEqual([{ runId: "one", text: "hello again" }]);
  expect(timelineWithLiveReplies([], continued?.liveReplies, ["one", "two"])).toMatchObject([
    { runId: "one", text: "hello again", streaming: true },
  ]);
  const next = { ...history, activeRunIds: ["three"], pendingInputs: [] };
  expect(reduceOpenClawChat(continued, { kind: "snapshot", chat: next })).toBe(next);
});

it("keeps the same draft identity for send, queue and steer", () => {
  const target = { bindingId: "gateway", agentId: "main", sessionKey: "agent:main:main" };
  const draft = {
    kind: "send" as const,
    sessionId: "session",
    requestId: "draft",
    text: "Follow up",
    replyToId: "reply",
  };
  expect(openClawComposerSubmission(target, draft, "auto", true)).toEqual({
    ...target,
    ...draft,
    resumeQueue: true,
  });
  expect(openClawComposerSubmission(target, draft, "queue", true)).toMatchObject({
    ...target,
    kind: "outbox",
    sessionId: "session",
    change: { action: "enqueue", requestId: "draft", text: "Follow up", replyToId: "reply" },
  });
  expect(openClawComposerSubmission(target, draft, "steer", true)).toEqual({
    ...target,
    ...draft,
    queueMode: "steer",
  });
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

it("sends an attachment without a caption and preserves the original reply identity across a reconnect", () => {
  const file = {
    id: ChatAttachmentId.make("pending-file"),
    type: "file" as const,
    name: "notes.txt",
    mimeType: "text/plain",
    sizeBytes: 12,
  };
  const draft = {
    text: "",
    sessionId: "one",
    requestId: "request",
    reply: { id: "source-message", preview: "Notes" },
  };
  expect(prepareOpenClawDraft(draft, { sessionId: "one" })).toBeNull();
  expect(prepareOpenClawDraft(draft, { sessionId: "two" }, [file])).toEqual({ kind: "review" });
  expect(prepareOpenClawDraft(draft, { sessionId: "one" }, [file])).toEqual({
    kind: "send",
    text: "",
    attachments: [file],
    sessionId: "one",
    requestId: "request",
    replyToId: "source-message",
  });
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

it("adopts the live OpenClaw session when an incoming share draft was queued before the chat loaded", () => {
  expect(
    prepareOpenClawDraft(
      { text: "Review this", requestId: "share-1", sessionId: null, adoptSessionOnLoad: true },
      { sessionId: "live-session-42" },
    ),
  ).toEqual({
    kind: "send",
    requestId: "share-1",
    text: "Review this",
    sessionId: "live-session-42",
  });
  expect(
    prepareOpenClawDraft(
      { text: "Offline draft", requestId: "offline-1", sessionId: null },
      { sessionId: "live-session-42" },
    ),
  ).toEqual({ kind: "review" });
});

it("replaces an active Room Bot reply at the same message identity and preserves its artifact source", () => {
  const environmentId = EnvironmentId.make("room-host");
  const agent = {
    environmentId: EnvironmentId.make("member-host"),
    bindingId: "gateway",
    agentId: "reviewer",
  };
  const author = { kind: "bot" as const, name: "Reviewer", memberId: "member", agent };
  const members: CollaborationMember[] = [
    {
      id: author.memberId,
      name: author.name,
      agent,
      mode: "mention",
      state: "ready",
      sessionKey: null,
      sessionId: null,
    },
    {
      id: "3".repeat(64),
      name: "Planner",
      agent: { ...agent, agentId: "planner" },
      mode: "mention",
      state: "ready",
      sessionKey: null,
      sessionId: null,
    },
  ];
  const live = [{ id: "reply", author, text: `First words for @${members[1]!.id}` }];
  expect(collaborationTranscriptMessages([], environmentId, live, members)).toMatchObject([
    {
      id: "reply",
      streaming: true,
      senderLabel: "Reviewer",
      participantId: "member",
      text: "First words for @Planner",
    },
  ]);
  const attachments = [
    {
      type: "file" as const,
      name: "report.pdf",
      reference: { kind: "artifact" as const, artifactId: "artifact-report" },
    },
  ];
  const final: CollaborationMessage = {
    id: "reply",
    roomId: "room",
    ordinal: 2,
    at: 123,
    kind: "chat",
    author,
    text: `Final reply for @${members[1]!.id}`,
    attachments,
    mentions: [],
  };
  const [message, duplicate] = collaborationTranscriptMessages(
    [final],
    environmentId,
    live,
    members,
  );
  expect(duplicate).toBeUndefined();
  expect(message).toMatchObject({
    id: "reply",
    text: "Final reply for @Planner",
    attachmentTarget: { ...agent, sessionKey: "agent:reviewer:t3:group:room" },
    presentation: {
      kind: "content",
      parts: [{ type: "text", text: "Final reply for @Planner" }, ...attachments],
    },
  });
  expect(message?.streaming).toBeUndefined();
});

it("requests an artifact from its exact native session and accepts only signed host paths or safe explicit links", () => {
  const part = { type: "file" as const, name: "Report.pdf" };
  const target = {
    environmentId: EnvironmentId.make("local"),
    bindingId: "gateway",
    agentId: "main",
    sessionKey: "agent:main:main",
  };
  expect(
    openClawAttachmentRequest(target, part, { kind: "artifact", artifactId: "artifact-report" }),
  ).toEqual({
    bindingId: "gateway",
    agentId: "main",
    fileSession: "agent:main:main",
    method: "artifacts.download",
    params: { artifactId: "artifact-report" },
  });
  const base = "https://host.example/";
  expect(openClawAttachmentDownload(base, { url: "/api/assets/ticket/Report.pdf" }, part)).toEqual({
    kind: "file",
    url: "https://host.example/api/assets/ticket/Report.pdf",
    name: "Report.pdf",
  });
  expect(openClawAttachmentDownload(base, { url: "/api/assets/../../other" }, part)).toBeNull();
  expect(openClawAttachmentDownload(base, { url: "//other.example/secret" }, part)).toBeNull();
  expect(openClawAttachmentDownload(base, { url: "javascript:alert(1)" }, part)).toBeNull();
});

it("applies T3-managed sidebar titles to independent OpenClaw conversations without overriding Main", () => {
  const mainKey = "agent:main:main";
  const chatKey = `agent:main:t3-chat-${"a".repeat(64)}`;
  const rows = openClawSessionRows(
    mainKey,
    [
      { key: mainKey, title: "Gateway main", sessionId: "s0", updatedAt: 10, active: false },
      { key: chatKey, title: "Raw first sentence", sessionId: "s1", updatedAt: 20, active: false },
    ],
    undefined,
    [
      { key: mainKey, pinned: true, settled: false, title: "Ignored main title" },
      { key: chatKey, pinned: null, settled: false, title: "Generated short title" },
    ],
  );
  expect(rows.find((row) => row.key === mainKey)?.title).toBe("main");
  expect(rows.find((row) => row.key === chatKey)?.title).toBe("Generated short title");
});

it("groups a Bot run's intermediate reasoning, tools, and live stream inside one turn below its header", () => {
  const messages = timelineWithLiveReplies(
    [
      { id: "u1", role: "user", at: 1000, text: "Check my flights and hotels" },
      {
        id: "r1",
        role: "assistant",
        runId: "run-1",
        at: 2000,
        text: "Checking mailbox accounts first",
        presentation: { kind: "reasoning" },
      },
      {
        id: "t1",
        role: "tool",
        runId: "run-1",
        at: 5000,
        text: "5 accounts",
        presentation: { kind: "tool", title: "Mailbridge Mail List Accounts", status: "completed" },
      },
    ],
    [
      {
        runId: "run-1",
        text: "",
        startedAt: 1500,
        activity: [{ kind: "tool", id: "tool-live", name: "mailbridge__mail_list_messages" }],
      },
    ],
    ["run-1"],
  );
  const items = openClawConversationTurns(messages, "showAll", mFallback);
  expect(items.map((item) => item.kind)).toEqual(["user", "bot-turn"]);
  const turn = items[1]?.kind === "bot-turn" ? items[1].turn : null;
  expect(turn).not.toBeNull();
  expect(turn?.streamingMessage?.liveTool).toBe("mailbridge__mail_list_messages");
  const workEntries = turn?.segments.flatMap((s) => (s.kind === "work" ? s.entries : []));
  expect(workEntries?.map((entry) => entry.message.id)).toEqual(["r1", "t1"]);
});

it("projects concurrent collaboration room Bots with live intermediate activity and keeps user messages distinct", () => {
  const environmentId = EnvironmentId.make("local");
  const plannerAgent = { environmentId, bindingId: "gateway", agentId: "planner" };
  const reviewerAgent = { environmentId, bindingId: "gateway", agentId: "reviewer" };
  const projected = collaborationTranscriptMessages(
    [
      {
        id: "m-user",
        roomId: "room-1",
        ordinal: 1,
        at: 1000,
        author: { kind: "user", name: "You" },
        kind: "chat",
        text: "@all analyze the release",
        mentions: ["planner", "reviewer"],
      },
    ],
    environmentId,
    [
      {
        id: "live-planner",
        author: { kind: "bot", memberId: "planner", agent: plannerAgent, name: "Planner" },
        text: "",
        startedAt: 1200,
        thinking: "Inspecting release milestones",
        tool: "read_file",
        canStop: true,
        activity: [
          {
            id: "step-1",
            at: 1300,
            kind: "tool",
            title: "List Milestones",
            status: "completed",
            text: "Found 3 milestones",
          },
        ],
      },
      {
        id: "live-reviewer",
        author: { kind: "bot", memberId: "reviewer", agent: reviewerAgent, name: "Reviewer" },
        text: "Preliminary diff check looks clean.",
        startedAt: 1250,
        canStop: true,
      },
    ],
  );
  const items = openClawConversationTurns(projected, "showAll", mFallback);
  expect(items.map((item) => item.kind)).toEqual(["user", "bot-turn", "bot-turn"]);
  const plannerTurn = items[1]?.kind === "bot-turn" ? items[1].turn : null;
  const reviewerTurn = items[2]?.kind === "bot-turn" ? items[2].turn : null;
  expect(plannerTurn?.senderLabel).toBe("Planner");
  expect(plannerTurn?.canStop).toBe(true);
  const plannerWork = plannerTurn?.segments.flatMap((s) => (s.kind === "work" ? s.entries : []));
  expect(plannerWork?.map((w) => w.view.title)).toEqual(["List Milestones"]);
  expect(plannerTurn?.streamingMessage?.liveTool).toBe("read_file");
  expect(reviewerTurn?.senderLabel).toBe("Reviewer");
  const reviewerMessages = reviewerTurn?.segments.flatMap((s) =>
    s.kind === "message" ? [s.message.text] : [],
  );
  expect(reviewerMessages).toEqual(["Preliminary diff check looks clean."]);
});

it("cleans Markdown, code fences, and links into concise single-line quote summaries", () => {
  expect(
    summarizeBotQuoteText(
      {
        text: "# **Flight Summary**\n\nCheck [Itinerary](https://example.com) and:\n```html\n<div>Chart</div>\n```\nConfirmed.",
      },
      "Earlier message",
    ),
  ).toBe("Flight Summary Check Itinerary and: [html] Confirmed.");
  expect(
    summarizeBotQuoteText(
      {
        text: "",
        presentation: {
          kind: "content",
          parts: [{ type: "file", name: "dashboard.html", mimeType: "text/html" }],
        },
      },
      "Earlier message",
    ),
  ).toBe("dashboard.html");
});

it("merges OpenClaw scroll-up history pages without duplicates or gaps as live messages advance", async () => {
  const msg = (id: string, text = id): OpenClawChatMessage => ({
    id,
    sourceMessageId: `src-${id}`,
    role: "user",
    at: Number(id.replace(/\D/g, "")) || 1,
    text,
  });

  const initialLive = {
    sessionId: "s-1",
    messages: [msg("m5"), msg("m6")],
    earlier: "2",
  };

  expect(
    overlayOpenClawLiveMessages([msg("m3"), msg("m4"), msg("m5")], [msg("m5"), msg("m6")]).map(
      (m) => m.id,
    ),
  ).toEqual(["m3", "m4", "m5", "m6"]);

  const firstPrepend = prependOpenClawHistoryPage(null, initialLive, "2", {
    sessionId: "s-1",
    messages: [msg("m3"), msg("m4"), msg("m5")],
    earlier: "4",
  });
  expect(firstPrepend.added).toBe(2);
  expect(
    mergeOpenClawChatHistory(initialLive, firstPrepend.state).messages.map((m) => m.id),
  ).toEqual(["m3", "m4", "m5", "m6"]);

  // Simulate live window sliding forward so m5 drops out of live.messages while retained history keeps m3..m5.
  const advancedLive = {
    sessionId: "s-1",
    messages: [msg("m6"), msg("m7"), msg("m8")],
    earlier: "3",
  };
  expect(
    mergeOpenClawChatHistory(advancedLive, firstPrepend.state).messages.map((m) => m.id),
  ).toEqual(["m3", "m4", "m5", "m6", "m7", "m8"]);

  // Simulate an offset shift where cursor "4" returns only already-retained messages [m4, m5], then hops to "6" -> [m1, m2, m3].
  const pages = new Map([
    ["4", { sessionId: "s-1", messages: [msg("m4"), msg("m5")], earlier: "6" }],
    ["6", { sessionId: "s-1", messages: [msg("m1"), msg("m2"), msg("m3")], earlier: null }],
  ]);
  const loaded = await loadOpenClawEarlierHistory({
    history: firstPrepend.state,
    live: advancedLive,
    readPage: async (cursor) => pages.get(cursor) ?? null,
  });
  expect(loaded.status).toBe("loaded");
  if (loaded.status === "loaded") {
    const merged = mergeOpenClawChatHistory(advancedLive, loaded.state);
    expect(merged.messages.map((m) => m.id)).toEqual([
      "m1",
      "m2",
      "m3",
      "m4",
      "m5",
      "m6",
      "m7",
      "m8",
    ]);
    expect(merged.earlier).toBeNull();
  }

  // Session switch drops stale retained history cleanly.
  expect(
    mergeOpenClawChatHistory(
      { sessionId: "s-2", messages: [msg("n1")], earlier: null },
      firstPrepend.state,
    ).messages.map((m) => m.id),
  ).toEqual(["n1"]);
});

it("loads intermediate OpenClaw history pages continuously until a quoted target message is found", async () => {
  const msg = (id: string): OpenClawChatMessage => ({
    id,
    sourceMessageId: `src-${id}`,
    role: "assistant",
    at: 10,
    text: `Body ${id}`,
  });
  const live = {
    sessionId: "s-quote",
    messages: [msg("m5"), msg("m6")],
    earlier: "2",
  };
  const pages = new Map([
    ["2", { sessionId: "s-quote", messages: [msg("m3"), msg("m4")], earlier: "4" }],
    ["4", { sessionId: "s-quote", messages: [msg("m1"), msg("m2")], earlier: null }],
  ]);
  const outcome = await loadOpenClawHistoryUntilMessage({
    targetSourceMessageId: "src-m1",
    history: null,
    live,
    readPage: async (cursor) => pages.get(cursor) ?? null,
  });
  expect(outcome.status).toBe("found");
  if (outcome.status === "found") {
    expect(mergeOpenClawChatHistory(live, outcome.state).messages.map((m) => m.id)).toEqual([
      "m1",
      "m2",
      "m3",
      "m4",
      "m5",
      "m6",
    ]);
  }
});

it("projects immediate optimistic OpenClaw sends, working live replies, failed retries, and attachment reconciliation", () => {
  const env = EnvironmentId.make("env-1");
  const baseChat: typeof OpenClawChat.Type = {
    sessionKey: "agent:research:main",
    sessionId: "s-1",
    earlier: null,
    active: false,
    activeRunIds: [],
    liveReplies: [],
    messages: [{ id: "existing", role: "assistant", at: 100, text: "Ready" }],
    approvals: [],
    questions: [],
    outbox: [],
    pendingInputs: [],
  };
  const attachment = {
    type: "image" as const,
    id: ChatAttachmentId.make("att-1"),
    name: "diagram.png",
    mimeType: "image/png",
    sizeBytes: 128,
  };
  const optimisticSend: OpenClawOptimisticSend = {
    requestId: "req-1",
    sessionId: "s-1",
    kind: "message",
    submission: {
      kind: "send",
      bindingId: "gw",
      agentId: "research",
      sessionKey: "agent:research:main",
      sessionId: "s-1",
      requestId: "req-1",
      text: "Check this diagram",
      attachments: [attachment],
    },
    text: "Check this diagram",
    attachments: [attachment],
    createdAt: 200,
    baselineMessageIds: new Set(["existing"]),
    baselinePendingIds: new Set(),
    status: "sending",
    runId: "run-99",
    error: null,
    startsRun: true,
  };

  const pending = presentOpenClawChat(baseChat, null, [optimisticSend], env);
  expect(pending.acknowledgedRequestIds).toEqual([]);
  expect(pending.chat.active).toBe(true);
  expect(pending.chat.liveReplies).toEqual([{ runId: "run-99", text: "", startedAt: 200 }]);
  expect(pending.chat.messages.map((m) => m.id)).toEqual(["existing", "optimistic:req-1"]);
  expect(pending.chat.messages[1]?.delivery).toEqual({ status: "sending" });

  // Server echoes user message with "[Image: diagram.png]" appended in message.text while presentation.parts holds text + image.
  const echoedChat: typeof OpenClawChat.Type = {
    ...baseChat,
    active: true,
    activeRunIds: ["run-99"],
    liveReplies: [{ runId: "run-99", text: "Looking at it…" }],
    messages: [
      ...baseChat.messages,
      {
        id: "server-user-1",
        role: "user",
        at: 205,
        text: "Check this diagram\n[Image: diagram.png]",
        presentation: {
          kind: "content",
          parts: [
            { type: "text", text: "Check this diagram" },
            { type: "image", name: "diagram.png", mimeType: "image/png" },
          ],
        },
      },
    ],
  };
  const reconciled = presentOpenClawChat(echoedChat, null, [optimisticSend], env);
  expect(reconciled.acknowledgedRequestIds).toEqual(["req-1"]);
  expect(reconciled.chat.messages.map((m) => m.id)).toEqual(["existing", "server-user-1"]);
  expect(reconciled.chat.liveReplies).toEqual([{ runId: "run-99", text: "Looking at it…" }]);

  // Failed optimistic send surfaces retry/dismiss metadata and stops synthesizing a working live reply.
  const failed = presentOpenClawChat(
    baseChat,
    null,
    [{ ...optimisticSend, status: "failed", error: "Gateway unreachable" }],
    env,
  );
  expect(failed.chat.active).toBe(false);
  expect(failed.chat.liveReplies).toEqual([]);
  expect(failed.chat.messages[1]?.delivery).toEqual({
    status: "failed",
    error: "Gateway unreachable",
    requestId: "req-1",
  });

  // Attachment draft clear action resets without affecting other scopes.
  const registry = AtomRegistry.make();
  const draftAtom = openClawAttachmentDraft("scope-clear-test");
  registry.set(draftAtom, {
    kind: "add",
    row: { id: "k1", name: "a.png", state: "uploading" },
  });
  expect(registry.get(draftAtom).length).toBe(1);
  registry.set(draftAtom, { kind: "clear" });
  expect(registry.get(draftAtom)).toEqual([]);
  registry.dispose();
});

it("summarizes semantic work counts, computes bounded inline diffs, measures turn elapsed durations and searches transcript items", () => {
  const items = openClawConversationTurns(
    [
      { id: "u1", role: "user", at: 10_000, text: "Update src/config.ts and run tests" },
      {
        id: "t-read",
        role: "tool",
        runId: "run-42",
        at: 12_000,
        text: "config",
        presentation: {
          kind: "tool",
          title: "Read src/config.ts",
          category: "read",
          filePath: "src/config.ts",
          status: "completed",
        },
      },
      {
        id: "t-edit",
        role: "tool",
        runId: "run-42",
        at: 18_000,
        text: "edited",
        presentation: {
          kind: "tool",
          title: "Edit src/config.ts",
          category: "edit",
          filePath: "src/config.ts",
          diff: {
            oldText: "export const port = 3000;\nexport const host = 'localhost';\n",
            newText:
              "export const port = 4000;\nexport const host = 'localhost';\nexport const tls = true;\n",
          },
          status: "completed",
        },
      },
      {
        id: "t-cmd",
        role: "tool",
        runId: "run-42",
        at: 25_000,
        text: "ok",
        presentation: {
          kind: "tool",
          title: "Exec pnpm test",
          category: "command",
          command: "pnpm test",
          status: "completed",
        },
      },
      {
        id: "t-sub",
        role: "tool",
        runId: "run-42",
        at: 30_000,
        text: "spawned",
        presentation: {
          kind: "tool",
          title: "Spawn reviewer",
          category: "subagent",
          subagentCount: 2,
          status: "completed",
        },
      },
      {
        id: "a1",
        role: "assistant",
        runId: "run-42",
        at: 85_000,
        text: "Updated src/config.ts to port 4000 and verified tests.",
      },
      {
        id: "sys-resume",
        role: "system",
        at: 90_000,
        text: "Subagent completed",
        presentation: { kind: "resume", detail: "Subagent completed" },
      },
    ],
    "showAll",
    mFallback,
  );

  const botTurn = items[1]?.kind === "bot-turn" ? items[1].turn : null;
  expect(botTurn?.durationMs).toBe(75_000);
  expect(formatOpenClawDuration(botTurn!.durationMs!)).toBe("1m 15s");
  expect(botTurn?.subagentCount).toBe(2);

  const workSeg = botTurn?.segments.find((s) => s.kind === "work");
  expect(workSeg?.kind).toBe("work");
  if (workSeg?.kind === "work") {
    expect(summarizeOpenClawWorkEntries(workSeg.entries, mFallback)).toBe(
      "1 command · 1 read · 1 edit · 2 subagents",
    );
    const editEntry = workSeg.entries.find((e) => e.view.diff);
    const diffView = computeOpenClawInlineDiff(editEntry!.view.diff!);
    expect(diffView.added).toBe(2);
    expect(diffView.removed).toBe(1);
    expect(diffView.lines.some((l) => l.kind === "del" && l.text.includes("3000"))).toBe(true);
    expect(diffView.lines.some((l) => l.kind === "add" && l.text.includes("4000"))).toBe(true);
  }

  expect(items[2]).toMatchObject({
    kind: "divider",
    view: { title: "Resumed", detail: "Subagent completed" },
  });

  const matches = findOpenClawTranscriptMatches(items, "port 4000");
  expect(matches).toHaveLength(1);
  expect(matches[0]?.messageId).toBe("a1");

  expect(openClawRelativeFileLink("./src/config.ts#L12")).toEqual({
    key: 0,
    type: "file",
    name: "src/config.ts",
    reference: { kind: "session-file", path: "src/config.ts" },
  });
  expect(openClawRelativeFileLink("https://github.com/org/repo/pull/1")).toBeNull();
  expect(openClawRelativeFileLink("/etc/passwd")).toBeNull();
  expect(formatOpenClawQuotedSelection("line one\nline two\n")).toBe("> line one\n> line two\n\n");
});

it("deduplicates cross-page tool merges, ignores window-reset pages, and prevents stale optimistic or live reply duplicates", () => {
  const env = EnvironmentId.make("env-dedup");
  const msg = (id: string, overrides: Partial<OpenClawChatMessage> = {}): OpenClawChatMessage => ({
    id,
    role: "assistant",
    at: Number(id.replace(/\D/g, "")) * 100 || 100,
    text: `Body ${id}`,
    ...overrides,
  });

  // Cross-page tool merge: earlier page merged m91 into m90 while live window starts at unmerged m91.
  const prepended = prependOpenClawHistoryPage(
    null,
    {
      sessionId: "s-1",
      messages: [msg("m91:0", { role: "tool" }), msg("m92:0")],
      earlier: "2",
    },
    "2",
    {
      sessionId: "s-1",
      messages: [
        msg("m89:0"),
        msg("m90:0", { role: "tool", mergedResultId: "m91:0" }),
        msg("m92:0"),
      ],
      earlier: "4",
    },
  );
  expect(prepended.state?.retainedMessages.map((m) => m.id)).toEqual(["m89:0", "m90:0", "m92:0"]);

  // Live overlay starting at unmerged m91:0 does not drop m90:0 or reintroduce m91:0.
  const overlaid = overlayOpenClawLiveMessages(prepended.state!.retainedMessages, [
    msg("m91:0", { role: "tool" }),
    msg("m92:0"),
    msg("m93:0"),
  ]);
  expect(overlaid.map((m) => m.id)).toEqual(["m89:0", "m90:0", "m92:0", "m93:0"]);

  // Leading unmatched live row does not subtract j from k and drop retained history.
  const shiftedOverlay = overlayOpenClawLiveMessages(
    [msg("m1"), msg("m2"), msg("m3"), msg("m4")],
    [msg("unmatched-leading"), msg("m4"), msg("m5")],
  );
  expect(shiftedOverlay.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4", "m5"]);

  // Fallback matching by sourceMessageId prevents duplicate rows when page-local sibling ids differ.
  const bySource = prependOpenClawHistoryPage(
    null,
    {
      sessionId: "s-1",
      messages: [msg("src-5:0", { sourceMessageId: "src-5" }), msg("src-6:0")],
      earlier: "2",
    },
    "2",
    {
      sessionId: "s-1",
      messages: [
        msg("src-4:0", { sourceMessageId: "src-4" }),
        msg("src-5:1", { sourceMessageId: "src-5" }),
      ],
      earlier: null,
    },
  );
  expect(bySource.state?.retainedMessages.map((m) => m.id)).toEqual([
    "src-4:0",
    "src-5:0",
    "src-6:0",
  ]);

  // A window-reset page containing strictly newer messages is never prepended before older history.
  const resetPage = prependOpenClawHistoryPage(
    {
      sessionId: "s-1",
      retainedMessages: [msg("m1", { at: 100 }), msg("m2", { at: 200 })],
      earlier: "2",
      visitedCursors: [],
    },
    { sessionId: "s-1", messages: [msg("m2", { at: 200 })], earlier: "2" },
    "2",
    {
      sessionId: "s-1",
      messages: [msg("m99", { at: 9900 }), msg("m100", { at: 10000 })],
      earlier: "4",
    },
  );
  expect(resetPage.added).toBe(0);
  expect(resetPage.state?.retainedMessages.map((m) => m.id)).toEqual(["m1", "m2"]);
  expect(resetPage.state?.earlier).toBeNull();

  // Optimistic send matches in retained history even after sliding out of live.messages,
  // and acknowledges once a persisted reply for the same runId exists even if user text changed.
  const sentEntry: OpenClawOptimisticSend = {
    requestId: "req-slide",
    sessionId: "s-1",
    kind: "message",
    submission: {
      kind: "send",
      bindingId: "gw",
      agentId: "research",
      sessionKey: "agent:research:main",
      sessionId: "s-1",
      requestId: "req-slide",
      text: "Hello\r\nworld",
    },
    text: "Hello\r\nworld",
    attachments: [],
    createdAt: 500,
    baselineMessageIds: new Set(["m1"]),
    baselinePendingIds: new Set(),
    status: "sent",
    runId: "run-slide",
    error: null,
    startsRun: true,
  };
  const slidLive: typeof OpenClawChat.Type = {
    sessionKey: "agent:research:main",
    sessionId: "s-1",
    earlier: "1",
    active: false,
    activeRunIds: [],
    liveReplies: [],
    messages: [msg("m3", { role: "assistant", runId: "run-slide", text: "Done" })],
    approvals: [],
    questions: [],
    outbox: [],
    pendingInputs: [],
  };
  const retainedWithEcho: OpenClawHistoryState = {
    sessionId: "s-1",
    retainedMessages: [
      msg("m1"),
      msg("m2", { role: "user", text: "Hello\nworld" }),
      msg("m3", { role: "assistant", runId: "run-slide", text: "Done" }),
    ],
    earlier: null,
    visitedCursors: [],
  };
  const reconciledFromHistory = presentOpenClawChat(slidLive, retainedWithEcho, [sentEntry], env);
  expect(reconciledFromHistory.acknowledgedRequestIds).toEqual(["req-slide"]);
  expect(reconciledFromHistory.chat.messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);

  // Even without retained history, a persisted assistant reply for run-slide acknowledges the sent entry.
  const reconciledByRun = presentOpenClawChat(slidLive, null, [sentEntry], env);
  expect(reconciledByRun.acknowledgedRequestIds).toEqual(["req-slide"]);
  expect(reconciledByRun.chat.messages.map((m) => m.id)).toEqual(["m3"]);

  // Streaming liveReply does not duplicate already-persisted assistant text for the same runId.
  const timeline = timelineWithLiveReplies(
    [msg("a-persisted", { role: "assistant", runId: "run-dup", text: "Final answer" })],
    [
      {
        runId: "run-dup",
        text: "Final answer",
        activity: [{ kind: "tool", id: "t1", name: "ls" }],
      },
    ],
    ["run-dup"],
  );
  const turns = openClawConversationTurns(timeline, "showAll", mFallback);
  expect(turns).toHaveLength(1);
  if (turns[0]?.kind === "bot-turn") {
    const messageSegments = turns[0].turn.segments.filter((s) => s.kind === "message");
    expect(messageSegments).toHaveLength(1);
    expect(messageSegments[0]?.message.id).toBe("a-persisted");
    expect(turns[0].turn.streamingMessage?.liveTool).toBe("ls");
  }

  // Runless historical bot turn keeps its id anchored to primaryMessage.id when earlier rows prepend.
  const beforePrepend = openClawConversationTurns(
    [msg("legacy-2", { role: "assistant", text: "Second" })],
    "showAll",
    mFallback,
  );
  const afterPrepend = openClawConversationTurns(
    [
      msg("legacy-1", { role: "assistant", text: "First" }),
      msg("legacy-2", { role: "assistant", text: "Second" }),
    ],
    "showAll",
    mFallback,
  );
  expect(beforePrepend[0]?.kind === "bot-turn" && beforePrepend[0].turn.id).toBe("legacy-2");
  expect(afterPrepend[0]?.kind === "bot-turn" && afterPrepend[0].turn.id).toBe("legacy-2");
});

it("keeps needs-you visible while running and reveals waiting independent chats without changing the main destination", () => {
  const main = "agent:research:main";
  const child = "agent:research:t3-chat-" + "a".repeat(64);
  const agent = { id: "research", name: "Research", running: true, mainSessionKey: main };
  const pendingSessionKeys = [child];
  expect(openClawDirectoryRows([{ ...agent, mainStatus: "needs_you" }])[0]).toMatchObject({
    status: "needs_you",
    sessionKey: main,
  });
  expect(openClawDirectoryRows([{ ...agent, pendingSessionKeys }])[0]).toMatchObject({
    status: "needs_you",
    sessionKey: main,
    pendingSessionKeys,
  });
  const rows = openClawSessionRows(
    main,
    [{ key: child, title: "Research", sessionId: "child", updatedAt: 1, active: true }],
    "running",
    [{ key: child, pinned: false, settled: true }],
    { includeMain: false, pendingSessionKeys },
  );
  const page = selectOpenClawSessionPage({ rows, nowMs: 24 * 3600_000, historyLimit: 0 });
  expect(page.threads).toMatchObject([{ key: child, needsInput: true, active: true }]);
  expect(page.settled).toHaveLength(0);
});

it("prefers a configured OpenClaw Gateway host across connected environments while honoring explicit selection", async () => {
  const { isOpenClawGatewayConfigured, preferredOpenClawEnvironmentId } =
    await import("./openClawChat.ts");
  const win = "env-windows" as import("@renaissancemind/contracts").EnvironmentId;
  const mac = "env-mac" as import("@renaissancemind/contracts").EnvironmentId;
  expect(isOpenClawGatewayConfigured({ state: "unconfigured", bindingId: null })).toBe(false);
  expect(isOpenClawGatewayConfigured({ state: "ready", bindingId: "gw-1" })).toBe(true);
  expect(isOpenClawGatewayConfigured({ state: "offline", bindingId: "gw-1" })).toBe(true);
  expect(isOpenClawGatewayConfigured({ state: "pairing", bindingId: null })).toBe(true);

  expect(
    preferredOpenClawEnvironmentId({
      ids: [win, mac],
      candidates: [win],
      isConfigured: (id) => id === mac,
    }),
  ).toBe(mac);
  expect(
    preferredOpenClawEnvironmentId({
      ids: [win, mac],
      explicit: win,
      candidates: [mac],
      isConfigured: (id) => id === mac,
    }),
  ).toBe(win);
  expect(
    preferredOpenClawEnvironmentId({
      ids: [win, mac],
      candidates: [win],
      isConfigured: () => false,
    }),
  ).toBe(win);
});

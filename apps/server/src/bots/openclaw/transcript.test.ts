import { expect, it } from "@effect/vitest";
import { readRecordedHistory } from "./conversations.ts";

it("attributes visible hook inputs by Gateway provenance and leaves user quotations and replies alone", () => {
  const text = "Hook: Release\nThe build is ready.";
  const provenance = { kind: "internal_system", sourceTool: "hook" };
  const { messages } = readRecordedHistory({
    messages: [
      { role: "user", content: text, provenance, timestamp: 123 },
      { role: "user", content: text },
      { role: "user", content: text, provenance: { kind: "external_user", sourceTool: "hook" } },
      {
        role: "assistant",
        content: text,
        provenance: { kind: "inter_session", sourceTool: "sessions_send" },
      },
      { role: "user", content: "hidden", provenance, display: false },
    ],
  });
  expect(messages.map(({ role, source }) => [role, source])).toEqual([
    ["system", "webhook"],
    ["user", undefined],
    ["user", undefined],
    ["assistant", undefined],
  ]);
  expect(messages[0]).toMatchObject({ text, at: 123 });
});

it("keeps mixed messages in order and joins a tool's history activity to its result", () => {
  const { messages } = readRecordedHistory({
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "Open this" },
          { type: "attachment", attachment: { kind: "document", label: "report.pdf" } },
          { type: "text", text: "Please" },
        ],
      },
      {
        role: "assistant",
        __openclaw: { id: "a" },
        content: [
          { type: "thinking", thinking: "Check the file", thinkingSignature: "PRIVATE" },
          { type: "toolCall", id: "read-1", name: "read", arguments: { path: "report.pdf" } },
          { type: "text", text: "It contains a report." },
        ],
      },
      {
        role: "toolResult",
        __openclaw: { id: "r" },
        toolCallId: "read-1",
        isError: false,
        content: [{ type: "text", text: "file contents" }],
      },
      {
        role: "system",
        __openclaw: { kind: "compaction", tokensBefore: 1000, tokensAfter: 200 },
        content: "Compaction",
      },
    ],
    activity: ["a", "r"].map((messageId) => ({
      messageId,
      items: [
        {
          itemId: "tool:read-1",
          toolCallId: "read-1",
          title: "Read",
          meta: "report.pdf",
          status: "completed",
        },
      ],
    })),
  });
  expect(messages.map((m) => m.presentation?.kind ?? m.role)).toEqual([
    "content",
    "reasoning",
    "tool",
    "assistant",
    "compaction",
  ]);
  expect(messages[0]?.presentation).toEqual({
    kind: "content",
    parts: [
      { type: "text", text: "Open this" },
      { type: "file", name: "report.pdf" },
      { type: "text", text: "Please" },
    ],
  });
  expect(messages[2]).toMatchObject({
    role: "tool",
    text: "file contents",
    presentation: { title: "Read report.pdf", status: "completed" },
  });
  expect(messages[4]?.presentation).toEqual({
    kind: "compaction",
    beforeTokenCount: 1000,
    afterTokenCount: 200,
  });
  expect(JSON.stringify(messages)).not.toContain("PRIVATE");
});

it("keeps partial pages and repeated tool IDs from acquiring another run's result", () => {
  const call = {
    role: "assistant",
    content: [{ type: "tool_use", id: "one", name: "lookup", input: { query: "abc" } }],
  };
  const result = { role: "function", tool_use_id: "one", is_error: true, content: "lookup failed" };
  const orphan = readRecordedHistory({ messages: [result] }).messages;
  expect(orphan).toMatchObject([
    { role: "tool", text: "lookup failed", presentation: { kind: "tool", status: "failed" } },
  ]);
  const split = readRecordedHistory({
    messages: [call, { role: "user", content: "next" }, result, call],
  }).messages;
  expect(split.map((m) => m.role)).toEqual(["tool", "user", "tool", "tool"]);
  expect(split[0]?.presentation).toEqual({ kind: "tool", title: "lookup" });
  expect(split[3]?.id).not.toBe(split[0]?.id);
  expect(
    readRecordedHistory({
      messages: [
        { ...call, runId: "a" },
        { ...result, runId: "b" },
      ],
    }).messages,
  ).toHaveLength(2);
});

it("honors suppressed activity, visible custom failures and safe attachment descriptors", () => {
  const { messages } = readRecordedHistory({
    messages: [
      { role: "custom", customType: "openclaw.runtime-context", display: true, content: "PRIVATE" },
      { role: "user", display: false, content: "PRIVATE" },
      { role: "assistant", isReasoning: true, content: "PRIVATE" },
      {
        role: "assistant",
        __openclaw: { id: "internal" },
        content: [
          { type: "toolCall", id: "x", name: "PRIVATE" },
          { type: "redacted_thinking", data: "PRIVATE" },
        ],
      },
      {
        role: "custom",
        customType: "run-failed-before-reply",
        display: true,
        openclawRunError: { summary: "Service unavailable" },
        content: "Fallback",
      },
      { role: "system", __openclaw: { kind: "reset" }, content: "Reset" },
      {
        role: "assistant",
        content: [
          { type: "image", alt: "chart", url: "PRIVATE" },
          { type: "video", fileName: "clip.mp4", data: "PRIVATE" },
          { type: "input_audio", data: "PRIVATE" },
        ],
      },
    ],
    activity: [{ messageId: "internal", items: [] }],
  });
  expect(messages.map((m) => m.presentation?.kind)).toEqual(["error", "reset", "content"]);
  expect(messages[0]?.text).toBe("Service unavailable");
  expect(messages[2]?.presentation).toMatchObject({
    parts: [
      { type: "image", name: "chart" },
      { type: "video", name: "clip.mp4" },
      { type: "audio", name: "" },
    ],
  });
  expect(JSON.stringify(messages)).not.toContain("PRIVATE");
});

it("bounds rich recorded messages as well as their plain text fallback", () => {
  const { messages } = readRecordedHistory({
    messages: [
      {
        role: "user",
        content: [
          { type: "image" },
          ...["x", "y", "z"].map((char) => ({ type: "text", text: char.repeat(12000) })),
        ],
      },
    ],
  });
  const row = messages[0]!;
  expect(row.text.length).toBeLessThanOrEqual(16_384);
  if (row.presentation?.kind !== "content") throw new Error("Missing media");
  expect(
    row.presentation.parts.reduce((n, p) => n + (p.type === "text" ? p.text.length : 0), 0),
  ).toBeLessThanOrEqual(16_384);
});

it("anchors activity once across display fragments and leaves ambiguous results separate", () => {
  const anchor = { id: "shared" };
  const call = {
    role: "assistant",
    __openclaw: anchor,
    content: [{ type: "toolCall", id: "one", name: "read" }],
  };
  const result = { role: "toolResult", toolCallId: "one", content: "first result", isError: false };
  const activity = [
    { messageId: "shared", items: [{ itemId: "tool:one", title: "Read", toolCallId: "one" }] },
  ];
  const records = [{ role: "assistant", __openclaw: anchor, content: "Checking" }, call, result];
  const { messages } = readRecordedHistory({ messages: [null, ...records], activity });
  expect(messages.map((m) => [m.role, m.text])).toEqual([
    ["assistant", "Checking"],
    ["tool", "first result"],
  ]);
  const ambiguous = readRecordedHistory({
    messages: [...records, { ...result, content: "second result", isError: true }],
    activity,
  });
  expect(ambiguous.messages.map((m) => m.text)).toEqual([
    "Checking",
    "",
    "first result",
    "second result",
  ]);
  expect(ambiguous.messages[1]?.presentation).toEqual({ kind: "tool", title: "Read" });
});

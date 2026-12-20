import { expect, it } from "vite-plus/test";
import {
  editOpenClawAnswer,
  openClawAttentionItems,
  type OpenClawAttentionSelection,
  openClawCountdown,
  initialOpenClawAnswers,
  openClawQuestionAnswers,
  openClawQuestionKey,
  openClawPromptLink,
} from "./openClawAttention.ts";
const prompt = {
  id: "one",
  header: "",
  text: "Choose",
  multiple: false,
  secret: false,
  allowText: true,
  allowEmpty: false,
  options: ["A", "B"],
  defaultAnswers: ["A"],
};
const question = { id: "id", prompts: [prompt] };
it("replaces custom text with single choices and toggles a selected value off", () => {
  const initial = initialOpenClawAnswers(question);
  expect(openClawQuestionAnswers(question, initial)).toEqual({
    valid: true,
    answers: { one: ["A"] },
  });
  const custom = editOpenClawAnswer(initial, prompt, { text: "  C  " });
  expect(openClawQuestionAnswers(question, custom)).toEqual({
    valid: true,
    answers: { one: ["C"] },
  });
  const selected = editOpenClawAnswer(custom, prompt, { option: "B" });
  expect(openClawQuestionAnswers(question, selected)).toEqual({
    valid: true,
    answers: { one: ["B"] },
  });
  expect(
    openClawQuestionAnswers(question, editOpenClawAnswer(selected, prompt, { option: "B" })).valid,
  ).toBe(false);
});
it("retains form whitespace, treats each line as one answer and never prepopulates a secret", () => {
  const many = {
    ...prompt,
    multiple: true,
    answerFormat: "lines" as const,
    presentation: "form" as const,
    defaultAnswers: ["B", "C"],
  };
  const key = {
    ...prompt,
    id: "key",
    options: [],
    secret: true,
    defaultAnswers: ["not-for-display"],
  };
  const form = { ...question, prompts: [many, key] };
  const initial = initialOpenClawAnswers(form);
  expect(initial.key?.text).toBe("");
  expect(openClawQuestionAnswers(form, initial)).toEqual({
    valid: false,
    answers: { one: ["B", "C"], key: [] },
  });
  const withKey = editOpenClawAnswer(initial, key, { text: "  abc  " });
  const draft = editOpenClawAnswer(withKey, many, { text: "C,D\r\n\n E " });
  expect(openClawQuestionAnswers(form, draft)).toEqual({
    valid: true,
    answers: { one: ["B", "C,D", " E "], key: ["  abc  "] },
  });
  expect(openClawQuestionKey(form, "s")).not.toBe(
    openClawQuestionKey({ ...form, expiresAtMs: 45 }, "s"),
  );
  expect(openClawQuestionKey(form, "s")).not.toBe(openClawQuestionKey(form, "other"));
});
it("does not substitute a text answer for a native file or directory upload", () => {
  const form = {
    ...question,
    prompts: [
      {
        ...prompt,
        options: [],
        allowEmpty: true,
        resource: { selection: "explicit" as const, preview: true, upload: "file" as const },
      },
    ],
  };
  expect(openClawQuestionAnswers(form, initialOpenClawAnswers(form)).valid).toBe(false);
});

it("never opens an executable or credential-bearing prompt URL, and displays only the origin", () => {
  for (const url of [
    "javascript:alert(1)",
    "file:///private/file",
    "https://name:password@example.org",
    "not-a-url",
  ]) {
    expect(openClawPromptLink(url)).toBeNull();
  }
  expect(openClawPromptLink("https://example.org/login?request=id")).toEqual({
    href: "https://example.org/login?request=id",
    origin: "https://example.org",
  });
});

it("preserves an unedited host scope and differentiates explicitly clearing it", () => {
  const field = {
    ...prompt,
    secret: true,
    options: [],
    secretStore: {
      kind: "secret" as const,
      name: "KEY",
      existing: true,
      allowedHosts: ["weather.example.org"],
    },
  };
  const request = { ...question, prompts: [field] };
  const value = editOpenClawAnswer(initialOpenClawAnswers(request), field, { text: "key" });
  expect(openClawQuestionAnswers(request, value)).not.toHaveProperty("secretStoreAllowedHosts");
  const cleared = editOpenClawAnswer(value, field, { hosts: "" });
  expect(openClawQuestionAnswers(request, cleared)).toEqual({
    answers: { one: ["key"] },
    valid: true,
    secretStoreAllowedHosts: [],
  });
});

it("keeps a collapse local to the active request and advances when the request leaves", () => {
  const approval = {
    id: question.id,
    kind: "exec" as const,
    title: "Review",
    detail: "Check status",
  };
  const current = { approvals: [approval], questions: [question], sessionId: "session" };
  const scope = ["env", "binding", "room"];
  let selection: OpenClawAttentionSelection | undefined;
  const select = (next: OpenClawAttentionSelection) => {
    selection = next;
  };
  const items = openClawAttentionItems(current, scope, selection, select);
  expect(items[0]!.key).not.toBe(items[1]!.key);
  expect(items.map(({ disclosure }) => disclosure.expanded)).toEqual([true, false]);
  items[0]!.disclosure.setExpanded(false);
  const collapsed = openClawAttentionItems(current, scope, selection, select);
  expect(collapsed.some(({ disclosure }) => disclosure.expanded)).toBe(false);
  const remaining = openClawAttentionItems({ ...current, approvals: [] }, scope, selection, select);
  expect(remaining[0]!.disclosure.expanded).toBe(true);
  const elsewhere = openClawAttentionItems(current, ["other"], selection, select);
  expect(elsewhere[0]!.disclosure.expanded).toBe(true);
});

it("formats short and hour-long deadlines without displaying raw seconds", () => {
  expect([0, 9, 60, 265, 3600, 3661].map(openClawCountdown)).toEqual([
    "0:00",
    "0:09",
    "1:00",
    "4:25",
    "1:00:00",
    "1:01:01",
  ]);
});

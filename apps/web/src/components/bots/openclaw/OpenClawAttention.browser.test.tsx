import "~/index.css";
import {
  EnvironmentId,
  type OpenClawChat,
  type OpenClawQuestion,
} from "@renaissancemind/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../../test/render";
import { ClawAttention } from "./OpenClawChat";
import { useClawMutation } from "./shared";

vi.mock("./shared", { spy: true });

const target = {
  env: EnvironmentId.make("env"),
  agent: { agentId: "main", bindingId: "binding" },
  sessionKey: "agent:main:main",
  scopes: ["operator.approvals", "operator.questions"],
};
const session = { ...target.agent, sessionKey: target.sessionKey, sessionId: "session" };
const chat: typeof OpenClawChat.Type = {
  sessionKey: target.sessionKey,
  sessionId: session.sessionId,
  active: true,
  activeRunIds: ["run"],
  earlier: null,
  messages: [],
  questions: [],
  approvals: [],
  liveReplies: [],
};
const identity = { id: "id", runId: "run", expiresAtMs: 4_000_000_000_000 };
const question: typeof OpenClawQuestion.Type = {
  ...identity,
  prompts: [
    {
      id: "city",
      header: "City",
      text: "Choose cities",
      options: ["Shanghai", "Tokyo"],
      defaultAnswers: ["Shanghai"],
      optionDescriptions: ["China", "Japan"],
      multiple: true,
      allowText: false,
      allowEmpty: false,
      secret: false,
    },
    {
      id: "custom",
      header: "Extra",
      text: "Other cities",
      options: [],
      multiple: true,
      presentation: "form",
      answerFormat: "lines",
      allowText: true,
      allowEmpty: false,
      secret: false,
    },
  ],
};
const secret: typeof OpenClawQuestion.Type = {
  ...identity,
  prompts: [
    {
      id: "key",
      header: "API key",
      text: "Enter a key",
      options: [],
      multiple: false,
      allowText: true,
      allowEmpty: false,
      secret: true,
      url: "https://weather.example.org/credentials?flow=123",
      secretStore: {
        name: "WEATHER_API_KEY",
        kind: "secret",
        allowedHosts: ["weather.example.org"],
        reason: "Look up the forecast",
        existing: true,
      },
    },
  ],
};

function mockAction(online = true) {
  const submit = vi.fn(async () => {});
  vi.mocked(useClawMutation).mockReturnValue({
    allowed: true,
    online,
    connection: { phase: "offline", error: null, traceId: null },
    statusLabel: "",
    error: "",
    busy: false,
    submit,
  });
  return submit;
}

it("submits the selected defaults and form lines to the exact pending run", async () => {
  const submit = mockAction();
  await using screen = await render(
    <ClawAttention target={target} chat={{ ...chat, questions: [question] }} />,
  );
  await expect
    .element(screen.getByRole("button", { name: /Shanghai/ }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByText("Japan")).toBeVisible();
  const send = screen.getByRole("button", { name: "Send answers" });
  await expect.element(send).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: /Tokyo/ }));
  await userEvent.fill(screen.getByLabelText("Other cities"), "a,b\n\n c ");
  await userEvent.click(send);
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    ...session,
    ...identity,
    kind: "question",
    requestId: expect.any(String),
    answers: { city: ["Shanghai", "Tokyo"], custom: ["a,b", " c "] },
  });
});

it("keeps the secret masked, discards it on a session switch and cancels without an answer", async () => {
  const submit = mockAction();
  const current = { ...chat, questions: [secret] };
  await using screen = await render(<ClawAttention target={target} chat={current} />);
  await expect.element(screen.getByText("WEATHER_API_KEY")).toBeVisible();
  await expect.element(screen.getByText("Look up the forecast")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "https://weather.example.org" }))
    .toHaveAttribute("rel", "noopener noreferrer");
  const entry = screen.getByLabelText("Enter a key");
  await expect.element(entry).toHaveAttribute("type", "password");
  await userEvent.fill(entry, "  only here  ");
  await expect.element(screen.getByRole("button", { name: "Replace secret" })).toBeEnabled();
  await screen.rerender(
    <ClawAttention target={target} chat={{ ...current, sessionId: "other" }} />,
  );
  await expect.element(entry).toHaveValue("");
  await userEvent.fill(entry, "do not submit");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    ...session,
    sessionId: "other",
    ...identity,
    kind: "cancelQuestion",
  });
});

it("shows the requested approval exactly once and offers only the Gateway decisions", async () => {
  const submit = mockAction();
  const current: typeof OpenClawChat.Type = {
    ...chat,
    approvals: [
      {
        ...identity,
        kind: "system-agent",
        title: "Review request",
        detail: "Change timezone",
        command: "Change timezone",
        severity: "critical",
        allowedDecisions: ["allow-once", "deny"],
      },
    ],
  };
  await using screen = await render(<ClawAttention target={target} chat={current} />);
  await expect.element(screen.getByText("Critical")).toBeVisible();
  await expect.element(screen.getByText("Change timezone")).toBeVisible();
  await expect.element(screen.getByText("Always allow")).not.toBeInTheDocument();
  const heading = screen.getByRole("button", { name: /Review request/ });
  await userEvent.click(heading);
  await expect.element(heading).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("Deny")).not.toBeInTheDocument();
  await userEvent.click(heading);
  await userEvent.click(screen.getByText("Deny"));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    ...session,
    id: "id",
    runId: "run",
    kind: "approval",
    approvalKind: "system-agent",
    decision: "deny",
  });
});

it("does not allow answering expired, offline or read-only requests", async () => {
  const submit = mockAction();
  const current = { ...chat, questions: [question] };
  await using screen = await render(
    <ClawAttention
      target={target}
      chat={{ ...chat, questions: [{ ...question, expiresAtMs: 1 }] }}
    />,
  );
  await expect.element(screen.getByText("Expired")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await screen.rerender(
    <ClawAttention target={{ ...target, scopes: ["operator.read"] }} chat={current} />,
  );
  await expect.element(screen.getByRole("button", { name: /Shanghai/ })).toBeDisabled();
  const offline = mockAction(false);
  await screen.rerender(<ClawAttention target={target} chat={current} />);
  await expect.element(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(submit).not.toHaveBeenCalled();
  expect(offline).not.toHaveBeenCalled();
});

it("sends only the edited hosts with the exact secret", async () => {
  const submit = mockAction();
  await using screen = await render(
    <ClawAttention target={target} chat={{ ...chat, questions: [secret] }} />,
  );
  const scope = screen.getByRole("button", { name: /Allowed hosts.*weather.example.org/ });
  await expect.element(scope).toBeVisible();
  await userEvent.click(scope);
  const hosts = screen.getByLabelText("Allowed hosts");
  await expect.element(hosts).toHaveValue("weather.example.org");
  await userEvent.fill(hosts, "forecast.example.org，api.example.org forecast.example.org");
  await userEvent.keyboard("{Enter}");
  await expect
    .element(screen.getByRole("button", { name: /Allowed hosts.*forecast.example.org/ }))
    .toBeVisible();
  expect(submit).not.toHaveBeenCalled();
  await userEvent.fill(screen.getByLabelText("Enter a key"), "  keep spaces  ");
  await userEvent.click(screen.getByRole("button", { name: "Replace secret" }));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    ...session,
    ...identity,
    kind: "question",
    requestId: expect.any(String),
    secretStoreAllowedHosts: ["forecast.example.org", "api.example.org"],
    answers: { key: ["  keep spaces  "] },
  });
});

it("keeps one request open, retains drafts across switches and remasks a reopened key", async () => {
  const submit = mockAction();
  const current = { ...chat, questions: [question, { ...secret, id: "secret" }] };
  await using screen = await render(<ClawAttention target={target} chat={current} />);
  const city = screen.getByRole("button", { name: /^City/ });
  const key = screen.getByRole("button", { name: /^API key/ });
  const entry = screen.getByLabelText("Enter a key");
  await expect.element(city).toHaveAttribute("aria-expanded", "true");
  await expect.element(key).toHaveAttribute("aria-expanded", "false");
  await expect.element(entry).not.toBeInTheDocument();
  await userEvent.fill(screen.getByLabelText("Other cities"), "Beijing");
  await userEvent.click(key);
  await expect.element(city).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("Send answers")).not.toBeInTheDocument();
  await userEvent.fill(entry, "local draft");
  await userEvent.click(screen.getByRole("button", { name: "Show API key" }));
  await expect.element(entry).toHaveAttribute("type", "text");
  await userEvent.click(city);
  await expect.element(entry).not.toBeInTheDocument();
  await expect.element(screen.getByLabelText("Other cities")).toHaveValue("Beijing");
  await userEvent.click(key);
  await expect.element(entry).toHaveValue("local draft");
  await expect.element(entry).toHaveAttribute("type", "password");
  await screen.rerender(
    <ClawAttention target={target} chat={{ ...chat, questions: [question] }} />,
  );
  await expect.element(city).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByLabelText("Other cities")).toHaveValue("Beijing");
  expect(submit).not.toHaveBeenCalled();
});

it("keeps a custom answer distinct from the preset choices", async () => {
  const submit = mockAction();
  const prompt = { ...question.prompts[0]!, multiple: false, allowText: true };
  const current = { ...chat, questions: [{ ...question, prompts: [prompt] }] };
  await using screen = await render(<ClawAttention target={target} chat={current} />);
  await userEvent.fill(screen.getByPlaceholder("Other"), "Hangzhou");
  await expect
    .element(screen.getByRole("button", { name: /Shanghai/ }))
    .toHaveAttribute("aria-pressed", "false");
  await userEvent.click(screen.getByRole("button", { name: "Send answers" }));
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ answers: { city: ["Hangzhou"] } }),
  );
});

it("remasks a secret and clears the input while offline without losing the draft", async () => {
  mockAction();
  const current = { ...chat, questions: [secret] };
  await using screen = await render(<ClawAttention target={target} chat={current} />);
  const entry = screen.getByLabelText("Enter a key");
  await userEvent.fill(entry, "not transmitted");
  await userEvent.click(screen.getByRole("button", { name: "Show API key" }));
  const offline = mockAction(false);
  await screen.rerender(<ClawAttention target={target} chat={current} />);
  await expect.element(entry).toHaveValue("");
  await expect.element(entry).toBeDisabled();
  await expect.element(entry).toHaveAttribute("type", "password");
  mockAction();
  await screen.rerender(<ClawAttention target={target} chat={current} />);
  await expect.element(entry).toHaveValue("not transmitted");
  await expect.element(entry).toHaveAttribute("type", "password");
  expect(offline).not.toHaveBeenCalled();
});

it("reveals the answer controls when expanding a request at the bottom of a long list", async () => {
  mockAction();
  const questions = Array.from({ length: 15 }, (_, i) => ({
    id: String(i),
    prompts: [{ ...question.prompts[0]!, header: `Location ${i + 1}` }],
  }));
  await using screen = await render(
    <ClawAttention target={target} chat={{ ...chat, questions }} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Location 15", exact: true }));
  const send = screen.getByRole("button", { name: "Send answers" }).element();
  const viewport = send.closest('[data-slot="scroll-area-viewport"]')!;
  const bounds = viewport.getBoundingClientRect();
  expect(viewport.scrollTop).toBeGreaterThan(0);
  expect(send.getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom);
  await userEvent.click(screen.getByRole("button", { name: "Location 1", exact: true }));
  expect(
    screen.getByRole("button", { name: "Send answers" }).element().getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(bounds.bottom);
});

it("keeps the current answer open when a new approval arrives while typing", async () => {
  const submit = mockAction();
  const current = { ...chat, questions: [question] };
  await using screen = await render(<ClawAttention target={target} chat={current} />);
  const entry = screen.getByLabelText("Other cities");
  await userEvent.fill(entry, "Kyoto");
  const approval = {
    id: "a",
    kind: "plugin" as const,
    title: "Confirm plugin",
    detail: "Enable weather",
  };
  await screen.rerender(
    <ClawAttention target={target} chat={{ ...current, approvals: [approval] }} />,
  );
  expect(
    screen.getByRole("button", { name: "Confirm plugin" }).element().getAttribute("aria-expanded"),
  ).toBe("false");
  await expect.element(entry).toHaveValue("Kyoto");
  await expect.element(entry).toHaveFocus();
  expect(submit).not.toHaveBeenCalled();
});

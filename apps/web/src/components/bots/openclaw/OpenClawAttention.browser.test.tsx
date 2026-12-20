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
  const hosts = screen.getByLabelText("Allowed hosts");
  await expect.element(hosts).toHaveValue("weather.example.org");
  await userEvent.fill(hosts, "forecast.example.org，api.example.org forecast.example.org");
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

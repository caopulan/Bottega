import { EnvironmentId, type OpenClawChat, type OpenClawOperate } from "@renaissancemind/contracts";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";
import { OpenClawAttention } from "./OpenClawAttention";

type Children = { children?: ReactNode };
vi.mock("react-native", () => ({
  View: ({ children }: Children) => <div>{children}</div>,
  Pressable: ({
    children,
    disabled,
    onPress,
  }: Children & { disabled?: boolean; onPress: () => void }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("gt-react-native", () => ({ useGT: () => (text: string) => text }));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: Children) => <span>{children}</span>,
  AppTextInput: ({
    editable,
    secureTextEntry,
    value,
    onChangeText,
  }: {
    editable: boolean;
    secureTextEntry: boolean;
    value: string;
    onChangeText: (value: string) => void;
  }) => (
    <input
      disabled={!editable}
      value={value}
      type={secureTextEntry ? "password" : "text"}
      onChange={(event) => onChangeText(event.target.value)}
    />
  ),
}));
vi.mock("../../../components/ui/Button", () => ({
  Button: ({
    label,
    disabled,
    onPress,
  }: {
    label: string;
    disabled: boolean;
    onPress: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../../lib/openExternalUrl", () => ({ tryOpenExternalUrl: vi.fn() }));
vi.mock("../../../lib/uuid", () => ({ uuidv4: () => "reply" }));
vi.mock("../../../state/query", () => ({ useEnvironmentQuery: () => ({ data: {} }) }));
vi.mock("../../../state/server", () => ({ serverEnvironment: { openClawDirectory: () => null } }));
vi.mock("../../threads/use-visible-second-clock", () => ({
  useVisibleSecondClock: () => 1_800_000_000_000,
}));
vi.mock("./OpenClawConsole", () => ({ OpenClawConsole: () => <div>Gateway</div> }));

const target = { bindingId: "binding", agentId: "agent", sessionKey: "agent:agent:t3:group:test" };
const chat: typeof OpenClawChat.Type = {
  sessionKey: target.sessionKey,
  sessionId: "s1",
  active: true,
  activeRunIds: ["run"],
  earlier: null,
  messages: [],
  liveReplies: [],
  approvals: [],
  questions: [],
};
const identity = { id: "id", runId: "run" };
const prompt = {
  id: "field",
  header: "Field",
  text: "Choose a place",
  options: ["Sydney", "London"],
  optionDescriptions: ["Australia", "UK"],
  defaultAnswers: ["Sydney"],
  multiple: false,
  allowText: false,
  secret: false,
  allowEmpty: false,
};

function setup() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  const root = createRoot(container);
  const submit = vi.fn<(action: typeof OpenClawOperate.Type) => void>();
  function render(value: typeof OpenClawChat.Type, scopes = ["operator.admin"]) {
    act(() =>
      root.render(
        <OpenClawAttention
          env={EnvironmentId.make("env")}
          target={target}
          chat={value}
          scopes={scopes}
          disabled={false}
          submit={submit}
        />,
      ),
    );
  }
  const button = (text: string) =>
    Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(text),
    );
  return { render, container, submit, button, [Symbol.dispose]: () => act(() => root.unmount()) };
}

it("uses the member session for an answer and only enables approvals in scope", () => {
  using screen = setup();
  const data: typeof OpenClawChat.Type = {
    ...chat,
    questions: [{ ...identity, prompts: [prompt] }],
    approvals: [
      {
        ...identity,
        id: "a",
        title: "Weather",
        detail: "Permission needed",
        kind: "plugin",
        severity: "critical",
        allowedDecisions: ["deny"],
      },
    ],
  };
  screen.render(data, ["operator.questions"]);
  expect(screen.container.textContent).not.toContain("Australia");
  expect(screen.button("Deny")?.disabled).toBe(true);
  expect(screen.button("Always allow")).toBeUndefined();
  act(() => screen.button("Field")!.click());
  expect(screen.container.textContent).toContain("Australia");
  expect(screen.button("Deny")).toBeUndefined();
  act(() => screen.button("London")!.click());
  act(() => screen.button("Weather")!.click());
  expect(screen.button("London")).toBeUndefined();
  act(() => screen.button("Field")!.click());
  act(() => screen.button("Send answers")!.click());
  expect(screen.submit).toHaveBeenCalledExactlyOnceWith({
    ...target,
    sessionId: "s1",
    ...identity,
    kind: "question",
    requestId: "reply",
    answers: { field: ["London"] },
  });
  screen.render(data);
  act(() => screen.button("Weather")!.click());
  act(() => screen.button("Deny")!.click());
  expect(screen.submit).toHaveBeenLastCalledWith({
    ...target,
    sessionId: "s1",
    id: "a",
    runId: "run",
    kind: "approval",
    approvalKind: "plugin",
    decision: "deny",
  });
});

it("masks stored credentials and exposes a console handoff for upload-only prompts", () => {
  using screen = setup();
  const secret = {
    ...prompt,
    options: [],
    allowText: true,
    secret: true,
    secretStore: {
      name: "TOKEN",
      kind: "secret" as const,
      existing: true,
      allowedHosts: ["weather.example.org"],
    },
  };
  screen.render({ ...chat, questions: [{ ...identity, prompts: [secret] }] });
  expect(screen.container.querySelector('input[type="text"]')).toBeNull();
  act(() => screen.button("weather.example.org")!.click());
  expect(screen.container.querySelector<HTMLInputElement>('input[type="text"]')?.value).toBe(
    "weather.example.org",
  );
  expect(screen.container.querySelector('input[type="password"]')).not.toBeNull();
  expect(screen.button("Replace secret")?.disabled).toBe(true);
  act(() => screen.button("Cancel")!.click());
  expect(screen.submit).toHaveBeenCalledExactlyOnceWith({
    ...target,
    sessionId: "s1",
    ...identity,
    kind: "cancelQuestion",
  });
  const file = {
    ...prompt,
    options: [],
    resource: { selection: "explicit" as const, preview: true, upload: "directory" as const },
  };
  screen.render({ ...chat, questions: [{ id: "upload", prompts: [file] }] });
  expect(screen.container.textContent).toContain("Gateway");
  expect(screen.container.querySelector("input")).toBeNull();
  expect(screen.button("Send answers")).toBeUndefined();
  screen.render({ ...chat, questions: [{ id: "upload", expiresAtMs: 1, prompts: [file] }] });
  expect(screen.button("Cancel")?.disabled).toBe(true);
});

it("leaves a selected answer open when an approval arrives in the same chat", () => {
  using screen = setup();
  const current = { ...chat, questions: [{ ...identity, prompts: [prompt] }] };
  screen.render(current);
  act(() => screen.button("London")!.click());
  screen.render({
    ...current,
    approvals: [{ id: "new", kind: "plugin", title: "Confirm plugin", detail: "Enable weather" }],
  });
  expect(screen.button("Confirm plugin")).toBeDefined();
  expect(screen.button("Deny")).toBeUndefined();
  act(() => screen.button("Send answers")!.click());
  expect(screen.submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ kind: "question", answers: { field: ["London"] } }),
  );
});

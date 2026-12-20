import { expect, it } from "@effect/vitest";
import { OpenClawOperate } from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { makeConversations } from "./conversations.ts";
import type { GatewayRequest } from "./wire.ts";

it("acknowledges an unread failed run even when the session has no unread message flag", async () => {
  const sessionInfo = {
    hasActiveRun: false,
    activeRunIds: [],
    agentId: "main",
    unread: false,
    status: "failed",
    lastReadAt: null as number | null,
    updatedAt: 10,
    endedAt: 20,
    suppressErrorNotice: false,
  };
  const request: GatewayRequest = async () => ({
    sessionKey: "agent:main:main",
    sessionId: "session",
    messages: [],
    nextOffset: 0,
    hasMore: false,
    sessionInfo,
  });
  const conversations = makeConversations(request, () => []);
  const input = { bindingId: "binding", agentId: "main", sessionKey: "agent:main:main" };

  await expect(conversations.chat(input, false)).resolves.toMatchObject({
    readMarker: { markedUnreadAt: null, activityAt: 20 },
  });

  sessionInfo.lastReadAt = 20;
  await expect(conversations.chat(input, false)).resolves.not.toHaveProperty("readMarker");
});

const finished = {
  agentId: "main",
  sessionKey: "agent:main:main",
  sessionId: "session-a",
  runId: "run-a",
};
const receipt = { ...finished };

it("reads a completed publication in one scoped receipt request without history or pending input", async () => {
  const calls: string[] = [];
  const conversations = makeConversations(
    async (method, input) => {
      calls.push(method);
      expect(input.runId).toBe(finished.runId);
      return {
        status: "ok",
        runId: finished.runId,
        terminalReceipt: receipt,
        terminalReply: { disposition: "visible", text: "Actual final reply" },
      };
    },
    () => ["operator.admin"],
  );
  expect(await conversations.completedRunResult(finished)).toEqual({
    status: "done",
    preview: "Actual final reply",
  });
  expect(calls).toEqual(["agent.wait"]);
});

it("does not send another run, agent or session's reply, or a silent/error result", async () => {
  for (const [partial, status] of [
    [{ terminalReceipt: { ...receipt, runId: "other" } }, "unavailable"],
    [{ terminalReceipt: { ...receipt, agentId: "other" } }, "unavailable"],
    [{ terminalReceipt: { ...receipt, sessionId: "other" } }, "unavailable"],
    [{ terminalReceipt: { ...receipt, sessionKey: "other" } }, "unavailable"],
    [{ terminalReply: { disposition: "silent", text: "secret" } }, "done"],
    [{ terminalReply: { disposition: "empty" } }, "done"],
    [{ status: "error", stopReason: "aborted" }, "stopped"],
    [{ status: "pending" }, "running"],
  ] as const) {
    const conversations = makeConversations(
      async (method) => {
        expect(method).toBe("agent.wait");
        return {
          runId: "run-a",
          status: "ok",
          terminalReceipt: receipt,
          terminalReply: { disposition: "visible", text: "private" },
          ...partial,
        };
      },
      () => [],
    );
    expect(await conversations.completedRunResult(finished)).toEqual({ status, preview: "" });
  }
});

it("checks scoped history when an older Gateway receipt is not fully bound", async () => {
  const calls: string[] = [];
  const conversations = makeConversations(
    async (method) => {
      calls.push(method);
      if (method === "agent.wait")
        return {
          runId: "run-a",
          status: "ok",
          terminalReceipt: { sessionId: "session-a" },
          terminalReply: { disposition: "visible", text: "Legacy reply" },
        };
      if (method === "chat.history")
        return {
          sessionKey: finished.sessionKey,
          sessionId: "session-a",
          messages: [],
          sessionInfo: { agentId: "main" },
        };
      throw new Error("Unexpected request");
    },
    () => [],
  );
  expect(await conversations.completedRunResult(finished)).toEqual({
    status: "done",
    preview: "Legacy reply",
  });
  expect(calls).toEqual(["agent.wait", "chat.history"]);
});

it("only releases a speculative chat.final when the exact run is proven visible and terminal", async () => {
  for (const [patch, accepted] of [
    [{}, true],
    [{ terminalReceipt: { sessionId: "session-a" } }, false],
    [{ terminalReceipt: { runId: "run-a", sessionId: "expired-session" } }, false],
    [{ terminalReceipt: { ...receipt, agentId: "other" } }, false],
    [{ terminalReply: { disposition: "silent", text: "hidden" } }, false],
    [{ terminalReply: { disposition: "empty" } }, false],
    [{ status: "error" }, false],
    [{ status: "timeout" }, false],
  ] as const) {
    const calls: string[] = [];
    const ops = makeConversations(
      async (method) => {
        calls.push(method);
        return {
          status: "ok",
          runId: "run-a",
          terminalReceipt: { runId: "run-a", sessionId: "session-a" },
          terminalReply: { disposition: "visible", text: "Fresh" },
          ...patch,
        };
      },
      () => [],
    );
    const result = await ops.completedRunResult(finished, "chat.final");
    expect(result).toEqual(
      accepted ? { status: "done", preview: "Fresh" } : { status: "unavailable", preview: "" },
    );
    expect(calls).toEqual(["agent.wait"]);
  }
});

it("loads progressCard with chat, reads full truncated messages on demand, refreshes progress and forks conversations", async () => {
  const requests: Array<{ method: string; params: Record<string, unknown> }> = [];
  const ops = makeConversations(
    async (method, params) => {
      requests.push({ method, params });
      if (method === "chat.history") {
        return {
          sessionKey: "agent:main:main",
          sessionId: "sess-1",
          messages: [],
          nextOffset: 0,
          hasMore: false,
          sessionInfo: { agentId: "main", hasActiveRun: false, activeRunIds: [] },
        };
      }
      if (method === "progressCard.get") {
        return {
          card: {
            revision: 3,
            updatedAt: 1700000000000,
            markdown: "Deploying service",
            steps: [
              { step: "Build bundle", status: "completed" },
              { step: "Run smoke checks", status: "in_progress" },
            ],
          },
        };
      }
      if (method === "progressCard.refresh") {
        return { runId: "refresh-run-1", status: "accepted" };
      }
      if (method === "chat.message.get") {
        return {
          ok: true,
          message: {
            role: "toolResult",
            toolCallId: "exec-1",
            content: "full-output-" + "x".repeat(12_000),
          },
        };
      }
      if (method === "sessions.create") {
        return {
          ok: true,
          key: params.key,
          sessionId: "forked-sess",
          runId: null,
        };
      }
      throw new Error(`Unexpected method ${method}`);
    },
    () => [],
  );

  const chat = await ops.chat(
    { bindingId: "b1", agentId: "main", sessionKey: "agent:main:main" },
    true,
  );
  expect(chat.progressCard).toEqual({
    revision: 3,
    updatedAt: 1700000000000,
    markdown: "Deploying service",
    steps: [
      { step: "Build bundle", status: "completed" },
      { step: "Run smoke checks", status: "in_progress" },
    ],
  });

  const full = await ops.chatMessage({
    agentId: "main",
    sessionKey: "agent:main:main",
    messageId: "msg-exec-res",
  });
  expect(full.ok).toBe(true);
  if (full.ok) expect(full.text.length).toBe(12_012);

  const refreshed = await ops.operate({
    kind: "refreshProgress",
    bindingId: "b1",
    agentId: "main",
    sessionKey: "agent:main:main",
    requestId: "req-refresh",
  });
  expect(refreshed.runId).toBe("refresh-run-1");

  const forked = await ops.operate({
    kind: "fork",
    bindingId: "b1",
    agentId: "main",
    sessionKey: "agent:main:main",
    requestId: "req-fork-1",
    title: "Branch check",
  });
  expect(forked.sessionKey).toMatch(/^agent:main:t3-chat-[a-f0-9]{64}$/);
  expect(forked.sessionId).toBe("forked-sess");
  const forkCall = requests.find((entry) => entry.method === "sessions.create");
  expect(forkCall?.params).toMatchObject({
    agentId: "main",
    parentSessionKey: "agent:main:main",
    fork: true,
    displayName: "Branch check",
  });
});

it("prefers olderCursor for chat history pagination and suppresses reset windows on paged reads", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const ops = makeConversations(
    async (method, params) => {
      if (method !== "chat.history") throw new Error(`Unexpected method ${method}`);
      calls.push(params);
      if (params.cursor === "cur-page-1") {
        return {
          sessionKey: "agent:main:main",
          sessionId: "sess-1",
          messages: [{ role: "user", content: "Earlier", __openclaw: { id: "m-1" } }],
          olderCursor: "cur-page-2",
        };
      }
      if (params.offset === 120) {
        return {
          sessionKey: "agent:main:main",
          sessionId: "sess-1",
          messages: [{ role: "user", content: "Newest reset", __openclaw: { id: "m-99" } }],
          windowReset: true,
          nextOffset: 60,
          hasMore: true,
        };
      }
      return {
        sessionKey: "agent:main:main",
        sessionId: "sess-1",
        messages: [{ role: "user", content: "Latest", __openclaw: { id: "m-2" } }],
        olderCursor: "cur-page-1",
        nextOffset: 60,
        hasMore: true,
      };
    },
    () => [],
  );

  const initial = await ops.chat(
    { bindingId: "b1", agentId: "main", sessionKey: "agent:main:main" },
    false,
  );
  expect(initial.earlier).toBe("cursor:cur-page-1");

  const earlier = await ops.chat(
    {
      bindingId: "b1",
      agentId: "main",
      sessionKey: "agent:main:main",
      before: initial.earlier!,
    },
    false,
  );
  expect(calls[1]).toMatchObject({ cursor: "cur-page-1" });
  expect(calls[1]).not.toHaveProperty("offset");
  expect(earlier.earlier).toBe("cursor:cur-page-2");
  expect(earlier.messages.map((m) => m.text)).toEqual(["Earlier"]);

  const reset = await ops.chat(
    { bindingId: "b1", agentId: "main", sessionKey: "agent:main:main", before: "120" },
    false,
  );
  expect(reset.messages).toEqual([]);
  expect(reset.earlier).toBeNull();
});

const decodeOperation = Schema.decodeUnknownSync(OpenClawOperate);
const delegation = "delegate-51e0c73a01e539c2db8d11d242de52a4";
const systemChange = {
  id: "system-agent:change",
  request: {
    ...finished,
    sessionId: delegation,
    title: "OpenClaw change",
    description: "Enable the weather extension.",
    command: "Enable the weather extension.",
    allowedDecisions: ["allow-once", "allow-always", "deny"],
  },
};

function pendingGateway(extra: Record<string, unknown> = {}) {
  const calls: { method: string; input: Record<string, unknown> }[] = [];
  const responses: Record<string, unknown> = {
    "chat.history": {
      ...finished,
      sessionInfo: { agentId: "main", activeRunIds: [finished.runId] },
      messages: [],
    },
    "progressCard.get": { card: null },
    "sessions.describe": {
      session: { key: finished.sessionKey, ...finished, activeRunIds: [finished.runId] },
    },
    "question.list": { questions: [] },
    "exec.approval.list": [],
    "plugin.approval.list": [],
    "openclaw.approval.list": [systemChange],
    ...extra,
  };
  const conversations = makeConversations(
    async (method, input) => {
      calls.push({ method, input });
      return responses[method];
    },
    () => ["operator.admin"],
  );
  return { calls, conversations };
}

it("matches the system agent's delegated identity consistently for attention, the chat, the run and the decision", async () => {
  const { calls, conversations } = pendingGateway();
  const target = { bindingId: "binding", ...finished };
  const decision = {
    ...target,
    kind: "approval",
    approvalKind: "system-agent",
    id: systemChange.id,
    decision: "deny",
  } as const;
  expect(await conversations.needsInput(target)).toBe(true);
  const chat = await conversations.chat(target);
  expect(chat.approvals).toMatchObject([
    {
      id: systemChange.id,
      runId: finished.runId,
      allowedDecisions: ["allow-once", "deny"],
    },
  ]);
  expect(chat.approvals[0]?.command).toBeUndefined();
  expect(await conversations.runResult(target)).toMatchObject({ status: "needs_you" });
  await expect(
    conversations.operate({ ...decision, decision: "allow-always" }),
  ).rejects.toMatchObject({ reason: "forbidden" });
  await expect(conversations.operate({ ...decision, runId: "other" })).rejects.toMatchObject({
    reason: "conflict",
  });
  await expect(conversations.operate({ ...decision, sessionId: "replaced" })).rejects.toMatchObject(
    { reason: "conflict" },
  );
  await conversations.operate(decision);
  expect(calls.filter((c) => c.method === "approval.resolve").map((c) => c.input)).toEqual([
    { kind: "system-agent", id: systemChange.id, decision: "deny" },
  ]);
});

it("never treats an arbitrary, stale or cross-agent session id as a delegate", async () => {
  const target = { bindingId: "binding", ...finished };
  const { calls, conversations } = pendingGateway({
    "openclaw.approval.list": [
      {
        ...systemChange,
        request: { ...systemChange.request, sessionId: "delegate-" + "0".repeat(32) },
      },
      { ...systemChange, request: { ...systemChange.request, agentId: "other" } },
      { ...systemChange, request: { ...systemChange.request, sessionKey: "agent:main:elsewhere" } },
      { ...systemChange, request: { ...systemChange.request, sessionId: "old" } },
    ],
    "exec.approval.list": [systemChange],
    "plugin.approval.list": [systemChange],
  });
  expect((await conversations.chat(target)).approvals).toEqual([]);
  expect(await conversations.needsInput(target)).toBe(false);
  for (const approvalKind of ["system-agent", "exec", "plugin"] as const) {
    await expect(
      conversations.operate({
        ...target,
        kind: "approval",
        approvalKind,
        decision: "deny",
        id: systemChange.id,
      }),
    ).rejects.toMatchObject({ reason: "missing" });
  }
  expect(calls.some((c) => c.method === "approval.resolve")).toBe(false);
});

it("loads the four pending lists once across agents, keeping scoped keys and excluding stale and unbound requests", async () => {
  const chat = "agent:main:t3-chat-" + "a".repeat(64);
  const project = "agent:main:t3-project-" + "b".repeat(64);
  const { conversations, calls } = pendingGateway({
    "question.list": {
      questions: [
        { id: "q", status: "pending", questions: [], sessionKey: chat },
        { id: "wrong", status: "pending", questions: [], agentId: "other", sessionKey: chat },
        { id: "hidden", status: "pending", questions: [], agentId: "main" },
        { id: "closed", status: "answered", questions: [], sessionKey: "agent:main:closed" },
        { id: "global", status: "pending", questions: [], sessionKey: "global", agentId: "second" },
      ],
    },
    "plugin.approval.list": [
      { id: "plugin", request: { sessionKey: project, agentId: "main" } },
      { id: "unbound", request: {} },
    ],
    "exec.approval.list": [
      { id: "old", request: { sessionKey: finished.sessionKey, sessionId: "old" } },
    ],
  });
  const waiting = await conversations.pendingSessions();
  expect(waiting).toEqual(
    new Map([
      ["main", new Set([chat, project, finished.sessionKey])],
      ["second", new Set(["global"])],
    ]),
  );
  expect(calls.filter((c) => c.method.endsWith(".list"))).toHaveLength(4);
  expect(calls.some((c) => c.method === "chat.history")).toBe(false);
});

const promptTarget = { bindingId: "binding", ...finished };
const expiry = 4_000_000_000_000;
const prompt = {
  agentId: finished.agentId,
  sessionKey: finished.sessionKey,
  runId: finished.runId,
  id: "question",
  status: "pending",
  expiresAtMs: expiry,
  questions: [
    {
      questionId: "cities",
      header: "Cities",
      question: "Choose destinations",
      presentation: "form",
      multiSelect: true,
      isOther: true,
      answerFormat: "lines",
      url: "https://example.org/list",
      defaultAnswers: ["sh", "Hangzhou"],
      options: [
        { label: "Shanghai", value: "sh", description: "China" },
        { label: "Seattle", value: "sea" },
      ],
    },
  ],
};
it("preserves form instructions and scopes both answer and cancel to the current Gateway request", async () => {
  const { conversations, calls } = pendingGateway({ "question.list": { questions: [prompt] } });
  const chat = await conversations.chat(promptTarget);
  expect(chat.questions).toMatchObject([
    {
      id: "question",
      expiresAtMs: expiry,
      runId: finished.runId,
      prompts: [
        {
          options: ["Shanghai", "Seattle"],
          optionDescriptions: ["China", null],
          defaultAnswers: ["Shanghai", "Hangzhou"],
          url: "https://example.org/list",
          presentation: "form",
          answerFormat: "lines",
        },
      ],
    },
  ]);
  const target = { ...promptTarget, id: "question", expiresAtMs: expiry };
  const answer = {
    ...target,
    kind: "question",
    requestId: "answer",
    answers: { cities: ["Shanghai", "Hangzhou"] },
  } as const;
  await expect(conversations.operate({ ...answer, sessionId: "stale" })).rejects.toMatchObject({
    reason: "conflict",
  });
  await expect(conversations.operate({ ...answer, expiresAtMs: expiry + 1 })).rejects.toMatchObject(
    { reason: "conflict" },
  );
  await expect(
    conversations.operate({ ...target, kind: "cancelQuestion", runId: "other" }),
  ).rejects.toMatchObject({ reason: "conflict" });
  await conversations.operate(answer);
  await conversations.operate({ ...target, kind: "cancelQuestion" });
  expect(calls.filter((c) => c.method === "question.resolve").map((c) => c.input)).toEqual([
    {
      id: "question",
      answers: { answers: { cities: ["sh", "Hangzhou"] } },
      resolutionId: "answer",
    },
    { id: "question", cancel: true },
  ]);
});

it("describes the secret store destination without exposing defaults, saved values or credentials in links", async () => {
  const secretStore = {
    kind: "secret",
    name: "WEATHER_API_KEY",
    allowedHosts: ["weather.example.org"],
    reason: "Read weather",
  };
  const request = {
    ...prompt,
    questions: [
      {
        questionId: "key",
        header: "Key",
        question: "Enter key",
        options: [],
        isSecret: true,
        defaultAnswers: ["do not show"],
        url: "https://user:password@example.org",
        secretStore,
        secretStoreExisting: { updatedAtMs: 10, updatedBy: "private" },
      },
    ],
  };
  const { conversations, calls } = pendingGateway({ "question.list": { questions: [request] } });
  const { questions } = await conversations.chat(promptTarget);
  expect(questions[0]?.prompts[0]).toMatchObject({
    secret: true,
    secretStore: { ...secretStore, existing: true },
  });
  expect(JSON.stringify(questions)).not.toMatch(/do not show|password|private/);
  const operation = {
    ...promptTarget,
    kind: "question",
    id: "question",
    requestId: "reply",
    answers: { key: [" significant spaces "] },
  } as const;
  const decoded = decodeOperation(operation);
  if (decoded.kind !== "question") throw new Error("Unexpected request kind");
  await conversations.operate(decoded);
  expect(calls.at(-1)?.input).toEqual({
    id: "question",
    answers: { answers: { key: [" significant spaces "] } },
    resolutionId: "reply",
  });
  const edited = {
    ...operation,
    requestId: "edit",
    secretStoreAllowedHosts: ["forecast.example.org"],
  };
  await conversations.operate(edited);
  expect(calls.at(-1)?.input).toMatchObject({ secretStoreAllowedHosts: ["forecast.example.org"] });
  const plain = pendingGateway({ "question.list": { questions: [prompt] } });
  await expect(plain.conversations.operate(edited)).rejects.toMatchObject({ reason: "invalid" });
  expect(plain.calls.some((c) => c.method === "question.resolve")).toBe(false);
});

it("keeps resource handoff information without sending tool arguments, file handles or executable previews", async () => {
  const request = {
    ...prompt,
    questions: [
      {
        questionId: "file",
        header: "Files",
        question: "Choose a file",
        presentation: "form",
        resource: {
          selection: "explicit",
          viewId: "private-view",
          userOptions: { kind: "file", accept: [".pdf"] },
        },
        options: [
          {
            label: "Report",
            value: "file-id",
            preview: { type: "mcp_app_tool", name: "read", arguments: { secret: "private-arg" } },
          },
        ],
      },
    ],
  };
  const { conversations } = pendingGateway({ "question.list": { questions: [request] } });
  const { questions } = await conversations.chat(promptTarget);
  expect(questions[0]?.prompts[0]).toMatchObject({
    options: ["Report"],
    resource: { selection: "explicit", upload: "file", preview: true },
  });
  expect(JSON.stringify(questions)).not.toMatch(/private-|file-id/);
});

it("shows approval identity and severity, and does not offer an unavailable permanent decision", async () => {
  const { conversations } = pendingGateway({
    "openclaw.approval.list": [],
    "exec.approval.list": [
      {
        id: "exec",
        request: {
          ...finished,
          command: "echo demo",
          host: "node",
          nodeId: "test",
          allowedDecisions: ["allow-once", "deny", "allow-always"],
          unavailableDecisions: ["allow-always"],
        },
      },
    ],
    "plugin.approval.list": [
      {
        id: "plugin",
        request: {
          ...finished,
          title: "Weather",
          pluginId: "forecast",
          toolName: "read",
          severity: "critical",
          detail: "Permission details",
        },
      },
    ],
  });
  expect((await conversations.chat(promptTarget)).approvals).toMatchObject([
    { id: "exec", host: "node", nodeId: "test", allowedDecisions: ["allow-once", "deny"] },
    {
      id: "plugin",
      pluginId: "forecast",
      toolName: "read",
      severity: "critical",
      description: "Permission details",
    },
  ]);
});

it("never shows or resolves expired requests while a Gateway is catching up", async () => {
  const { conversations, calls } = pendingGateway({
    "question.list": { questions: [{ ...prompt, expiresAtMs: 1 }] },
    "openclaw.approval.list": [{ ...systemChange, expiresAtMs: 1 }],
  });
  expect(await conversations.pendingSessions()).toEqual(new Map());
  expect(await conversations.chat(promptTarget)).toMatchObject({ questions: [], approvals: [] });
  await expect(
    conversations.operate({
      ...promptTarget,
      kind: "approval",
      approvalKind: "system-agent",
      id: systemChange.id,
      decision: "deny",
    }),
  ).rejects.toMatchObject({ reason: "missing" });
  await expect(
    conversations.operate({ ...promptTarget, kind: "cancelQuestion", id: prompt.id }),
  ).rejects.toMatchObject({ reason: "missing" });
  expect(calls.some((c) => c.method.endsWith(".resolve"))).toBe(false);
});

it("rechecks the current session before acting on a previous session's plugin request", async () => {
  const { conversations, calls } = pendingGateway({
    "plugin.approval.list": [{ id: "plugin", request: { ...finished } }],
    "sessions.describe": {
      session: { ...finished, key: finished.sessionKey, sessionId: "changed" },
    },
  });
  await expect(
    conversations.operate({
      ...promptTarget,
      kind: "approval",
      approvalKind: "plugin",
      id: "plugin",
      decision: "allow-once",
    }),
  ).rejects.toMatchObject({ reason: "conflict" });
  expect(calls.some((c) => c.method === "approval.resolve")).toBe(false);
});

it("offers existing resources alongside the native picker without leaking duplicate-label handles or accepting typed paths", async () => {
  const request = {
    ...prompt,
    questions: [
      {
        questionId: "file",
        header: "Files",
        question: "Choose a report",
        isOther: true,
        presentation: "form",
        resource: { selection: "explicit", viewId: "view", userOptions: { kind: "file" } },
        options: [
          { label: "Report", value: "private-first" },
          { label: "Report", value: "private-second" },
        ],
        defaultAnswers: ["private-second"],
      },
    ],
  };
  const { conversations, calls } = pendingGateway({ "question.list": { questions: [request] } });
  const { questions } = await conversations.chat(promptTarget);
  const field = questions[0]!.prompts[0]!;
  expect(field.allowText).toBe(false);
  expect(field.options).toEqual(["1. Report", "2. Report"]);
  expect(field.defaultAnswers).toEqual(["2. Report"]);
  expect(JSON.stringify(questions)).not.toMatch(/private-/);
  const answer = { ...promptTarget, kind: "question", id: prompt.id, requestId: "choice" } as const;
  await expect(
    conversations.operate({ ...answer, answers: { file: ["/some/path"] } }),
  ).rejects.toMatchObject({ reason: "unsupported" });
  await conversations.operate({ ...answer, answers: { file: ["2. Report"] } });
  expect(calls.filter((c) => c.method === "question.resolve").map((c) => c.input)).toEqual([
    { id: prompt.id, resolutionId: "choice", answers: { answers: { file: ["private-second"] } } },
  ]);
});

it("does not reattach a delegated approval to a replacement run under the same session key", async () => {
  const session = {
    ...finished,
    key: finished.sessionKey,
    sessionId: "replacement",
    activeRunIds: ["new-run"],
    hasActiveRun: true,
  };
  const { conversations, calls } = pendingGateway({
    "sessions.describe": { session },
    "chat.history": {
      sessionId: session.sessionId,
      sessionKey: finished.sessionKey,
      messages: [],
      sessionInfo: session,
    },
  });
  const target = {
    bindingId: "binding",
    agentId: finished.agentId,
    sessionKey: finished.sessionKey,
    sessionId: session.sessionId,
  };
  expect((await conversations.chat(target)).approvals).toEqual([]);
  expect(await conversations.pendingSessions()).toEqual(new Map());
  expect(await conversations.needsInput(target)).toBe(false);
  await expect(
    conversations.operate({
      ...target,
      id: systemChange.id,
      kind: "approval",
      approvalKind: "system-agent",
      runId: finished.runId,
      decision: "allow-once",
    }),
  ).rejects.toMatchObject({ reason: "conflict" });
  expect(calls.some((c) => c.method === "approval.resolve")).toBe(false);
});

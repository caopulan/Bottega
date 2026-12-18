import { expect, it } from "@effect/vitest";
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

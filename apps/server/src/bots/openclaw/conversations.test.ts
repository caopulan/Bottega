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

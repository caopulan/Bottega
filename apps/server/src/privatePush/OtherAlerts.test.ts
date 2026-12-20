import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  type CollaborationMember,
  type CollaborationRoomSnapshot,
  type OpenClawDirectory,
  type ServerProvider,
} from "@renaissancemind/contracts";
import { expect, it } from "vite-plus/test";

import { makeCollaborationAlerts, makeOpenClawAlerts, makeUsageAlerts } from "./OtherAlerts.ts";

const environmentId = EnvironmentId.make("mac");

it("alerts only when a managed OpenClaw session enters needs_you", () => {
  const directory: typeof OpenClawDirectory.Type = {
    state: "ready",
    auth: null,
    bindingId: "gateway",
    url: null,
    consoleUrl: null,
    publicConsoleUrl: null,
    detail: null,
    scopes: [],
    agents: [],
    projectSessions: [
      {
        id: "session",
        bindingId: "gateway",
        agentId: "bot",
        sessionKey: "agent:bot:project",
        sessionId: null,
        projectId: ProjectId.make("project"),
        sourceThreadId: ThreadId.make("thread"),
        title: "Review",
        status: "needs_you",
        preview: "",
        runId: "run",
        createdAt: 0,
      },
    ],
  };
  const observe = makeOpenClawAlerts(environmentId);
  expect(observe(directory, 1)).toHaveLength(0);
  const running = {
    ...directory,
    projectSessions:
      directory.projectSessions?.map((session) => ({ ...session, status: "running" as const })) ??
      [],
  };
  expect(observe(running, 2)).toHaveLength(0);
  expect(observe(directory, 3)).toMatchObject([
    {
      category: "threadAttention",
      data: { kind: "openclaw.attention", sessionKey: "agent:bot:project" },
    },
  ]);
  expect(observe(directory, 4)).toHaveLength(0);
  expect(observe(running, 5)).toHaveLength(0);
  expect(observe(directory, 6)).toHaveLength(1);
});

it("waits for the room to converge and coalesces a pending approval with its final summary", () => {
  const agent = { environmentId, bindingId: "gateway", agentId: "bot" };
  const member: CollaborationMember = {
    id: "bot",
    agent,
    name: "Bot",
    mode: "mention",
    sessionKey: null,
    sessionId: null,
    state: "running",
  };
  const snapshot: CollaborationRoomSnapshot = {
    room: {
      id: "room",
      title: "Project room",
      projectId: null,
      workerThreadId: ThreadId.make("worker"),
      archived: false,
      createdAt: 0,
      updatedAt: 50,
      members: [member],
      lastMessage: null,
    },
    messages: [
      {
        id: "user",
        roomId: "room",
        ordinal: 1,
        at: 10,
        author: { kind: "user", name: "You" },
        kind: "chat",
        text: "Discuss",
        mentions: [],
      },
      {
        id: "reply",
        roomId: "room",
        ordinal: 2,
        at: 20,
        author: { kind: "bot", memberId: member.id, agent, name: "Bot" },
        kind: "chat",
        text: "Summary",
        mentions: [],
      },
    ],
    proposals: [],
    earlier: null,
  };
  const settled = {
    ...snapshot,
    room: { ...snapshot.room, members: [{ ...member, state: "ready" as const }] },
  };
  const observe = makeCollaborationAlerts(environmentId, 1);
  expect(observe(snapshot, new Set())).toHaveLength(0);
  expect(observe(settled, new Set())).toMatchObject([
    { key: "summary:reply", bot: { agentId: "bot" } },
  ]);
  expect(observe(settled, new Set())).toHaveLength(0);
  const approvalObserve = makeCollaborationAlerts(environmentId, 1);
  const proposal = {
    id: "proposal",
    roomId: "room",
    workerThreadId: ThreadId.make("worker"),
    memberId: member.id,
    memberName: "Bot",
    instruction: "Run tests",
    state: "pending" as const,
    createdAt: 21,
    resolvedAt: null,
    runId: null,
    detail: null,
  };
  expect(
    approvalObserve({ ...snapshot, proposals: [proposal] }, new Set(["proposal"])),
  ).toMatchObject([{ key: "proposal:proposal" }]);
  expect(
    approvalObserve({ ...settled, proposals: [proposal] }, new Set(["proposal"])),
  ).toHaveLength(0);
  expect(makeCollaborationAlerts(environmentId, 30)(settled, new Set())).toHaveLength(0);
});

it("ignores percentage changes and deduplicates exhaustion across concurrent runs and reset windows", () => {
  const now = Date.parse("2026-12-08T10:00:00Z");
  const resetAt = "2026-12-08T11:59:57.000Z";
  const revisedReset = "2026-12-08T12:00:21.000Z";
  const provider = (usedPercent: number, resetsAt?: string): ServerProvider => ({
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", email: "user@example.com" },
    checkedAt: "2026-12-08T10:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-12-08T10:00:00.000Z",
      windows: [
        {
          id: "window",
          kind: "session",
          label: "Session",
          usedPercent,
          ...(resetsAt ? { resetsAt } : {}),
        },
      ],
    },
  });
  const alerts = makeUsageAlerts(environmentId);
  expect(alerts.observe([provider(50, resetAt)], [], now)).toHaveLength(0);
  expect(alerts.observe([provider(80, resetAt)], [], now + 1)).toHaveLength(0);
  expect(alerts.observe([provider(100, resetAt)], [], now + 2)).toMatchObject([
    { category: "usageLimits" },
  ]);
  expect(alerts.blocked(provider(100, resetAt), resetAt, "thread", now + 3)).toBeNull();
  expect(alerts.observe([provider(100, revisedReset)], [], now + 4)).toHaveLength(0);
  expect(alerts.blocked(provider(100, resetAt), revisedReset, "other-thread", now + 4)).toBeNull();
  expect(
    alerts.blocked(provider(100, revisedReset), "2026-12-08T09:00:00Z", "thread", now + 4),
  ).toBeNull();
  const restarted = makeUsageAlerts(environmentId);
  expect(restarted.observe([provider(100, revisedReset)], [], now)).toHaveLength(0);
  expect(restarted.observe([provider(100, resetAt)], [], now + 1)).toHaveLength(0);
  const resetTime = Date.parse(resetAt);
  expect(restarted.observe([provider(100, resetAt)], [], resetTime + 1)).toHaveLength(0);
  expect(restarted.observe([provider(100, revisedReset)], [], resetTime + 2)).toHaveLength(0);
  expect(alerts.blocked(provider(0), null, "thread", now + 5)).not.toBeNull();
  expect(alerts.blocked(provider(0), null, "other-thread", now + 60_000)).toBeNull();
  expect(alerts.blocked(provider(0), null, "other-thread", now + 31 * 60_000)).not.toBeNull();
  const nextReset = "2026-12-08T17:00:00.000Z";
  expect(
    restarted.observe([provider(100, nextReset)], [], Date.parse(revisedReset) + 1),
  ).toHaveLength(1);
  expect(alerts.observe([provider(20, nextReset)], [], Date.parse(revisedReset) + 1)).toHaveLength(
    0,
  );
  expect(alerts.observe([provider(100, nextReset)], [], Date.parse(revisedReset) + 2)).toHaveLength(
    1,
  );
});

it("routes independent OpenClaw attention to the exact chat once, without duplicating main or project alerts", () => {
  const observe = makeOpenClawAlerts(environmentId);
  const agent = { id: "bot", name: "Bot", running: true };
  const base: typeof OpenClawDirectory.Type = {
    state: "ready",
    bindingId: "gateway",
    auth: null,
    url: null,
    consoleUrl: null,
    publicConsoleUrl: null,
    detail: null,
    scopes: [],
    agents: [agent],
  };
  const sessionKey = "agent:bot:t3-chat-" + "a".repeat(64);
  const open = { ...base, agents: [{ ...agent, pendingSessionKeys: [sessionKey, sessionKey] }] };
  expect(observe(base, 0)).toEqual([]);
  expect(observe(open, 1)).toMatchObject([
    { body: "Bot", data: { kind: "openclaw.attention", agentId: "bot", sessionKey } },
  ]);
  expect(observe(open, 2)).toEqual([]);
  expect(
    observe({ ...open, agents: [{ ...open.agents[0]!, mainStatus: "needs_you" }] }, 3),
  ).toMatchObject([{ data: { sessionKey: "agent:bot:main", mainConversation: true } }]);
  expect(observe(base, 4)).toEqual([]);
  expect(observe(open, 5)).toHaveLength(1);
});

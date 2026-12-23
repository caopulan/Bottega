import {
  collaborationRecipients,
  defaultCollaborationSettings,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@renaissancemind/contracts";
import type {
  CollaborationMember,
  CollaborationProposal,
  CollaborationRoom,
  OpenClawProjectSession,
  OpenClawDirectory,
} from "@renaissancemind/contracts";
import { openClawComposerRecord } from "@renaissancemind/shared/openClawComposer";
import { formatComposerContextReference } from "@renaissancemind/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";
import {
  collaborationAgentAvatars,
  collaborationMemberLabel,
  collaborationMemberRoleBadge,
  collaborationMentionIdsForDraft,
  collaborationRoomAvatars,
  defaultCollaborationRoomTitle,
  editCollaborationRoomDraft,
  filterCollaborationRooms,
  findWorkerCollaborationRoom,
  linkedBotConversationRunning,
  linkedBotRunningThreadKeys,
  loadCollaborationEarlierHistory,
  loadCollaborationHistoryUntilMessage,
  mergeCollaborationMessages,
  mergeCollaborationRoomHistory,
  partitionCollaborationProposals,
  prependCollaborationHistoryPage,
  presentCollaborationRoom,
  projectBotConversationsFromDirectories,
  projectBotSelection,
  collaborationAgentKey,
  nativeProjectSessionInput,
  projectSidebarBotSessions,
  resolveCollaborationMentions,
  roomMemberModeOptions,
  toggleCollaborationMentionIds,
  type CollaborationOptimisticSend,
} from "./collaboration.ts";
import { collaborationTranscriptMessages } from "./openClawTranscript.ts";

const env = EnvironmentId.make("env-local");
const projectA = ProjectId.make("project-a");
const workerA = ThreadId.make("thread-worker-a");
const workerB = ThreadId.make("thread-worker-b");

const member = (
  id: string,
  name: string,
  agentId = id,
  mode: CollaborationMember["mode"] = "mention",
): CollaborationMember => ({
  id,
  name,
  mode,
  state: "ready",
  sessionKey: null,
  sessionId: null,
  agent: { environmentId: env, bindingId: "gw-1", agentId },
});

const room = (overrides: Partial<CollaborationRoom> & { id: string }): CollaborationRoom => ({
  title: overrides.id,
  projectId: null,
  workerThreadId: null,
  archived: false,
  createdAt: 1,
  updatedAt: 1,
  members: [],
  lastMessage: null,
  ...overrides,
});

describe("collaboration client helpers", () => {
  it("lists independent project rooms once and resolves their live participant avatars", () => {
    const independent = room({
      id: "project-chat",
      projectId: projectA,
      members: [member("m1", "Planner", "planner")],
    });
    const claw: typeof OpenClawDirectory.Type = {
      state: "ready",
      auth: "token",
      bindingId: "gw-1",
      url: null,
      consoleUrl: null,
      publicConsoleUrl: null,
      detail: null,
      scopes: [],
      agents: [{ id: "planner", name: "Planner", avatar: { kind: "text", text: "🦊" } }],
    };
    const collaboration = {
      rooms: [
        independent,
        room({ id: "linked", projectId: projectA, workerThreadId: workerA }),
        room({ id: "standalone" }),
        { ...independent, id: "archived", archived: true },
      ],
      channel: { state: "ready" as const, detail: null },
    };
    const projectRows = (directory: typeof OpenClawDirectory.Type) =>
      projectSidebarBotSessions(
        projectBotConversationsFromDirectories([
          { environmentId: env, claw: directory, collaboration },
        ]),
      );
    expect(projectRows(claw)).toMatchObject([
      {
        kind: "room",
        id: "project-chat",
        avatars: [
          { id: "m1", agentId: "planner", name: "Planner", avatar: { kind: "text", text: "🦊" } },
        ],
      },
    ]);
    expect(
      projectRows({
        ...claw,
        agents: [{ id: "planner", name: "Planner", avatar: { kind: "text", text: "🐼" } }],
      }),
    ).toMatchObject([
      {
        kind: "room",
        id: "project-chat",
        avatars: [
          { id: "m1", agentId: "planner", name: "Planner", avatar: { kind: "text", text: "🐼" } },
        ],
      },
    ]);

    const remoteEnv = EnvironmentId.make("env-remote");
    const remoteMember = member("m2", "Old remote name", "planner");
    const retiredMember = member("m3", "Disconnected Bot", "planner");
    const standalone = room({
      id: "standalone-room",
      members: [
        member("m1", "Old local name", "planner"),
        { ...remoteMember, agent: { ...remoteMember.agent, environmentId: remoteEnv } },
        { ...retiredMember, agent: { ...retiredMember.agent, bindingId: "old-gateway" } },
      ],
    });
    expect(
      collaborationRoomAvatars(
        standalone,
        collaborationAgentAvatars([
          { environmentId: env, claw },
          {
            environmentId: remoteEnv,
            claw: {
              ...claw,
              agents: [
                { id: "planner", name: "Remote Planner", avatar: { kind: "text", text: "🦉" } },
              ],
            },
          },
        ]),
      ),
    ).toEqual([
      { id: "m1", agentId: "planner", name: "Planner", avatar: { kind: "text", text: "🦊" } },
      {
        id: "m2",
        agentId: "planner",
        name: "Remote Planner",
        avatar: { kind: "text", text: "🦉" },
      },
      { id: "m3", agentId: "planner", name: "Disconnected Bot", avatar: undefined },
    ]);
  });
  it("builds bounded default room titles for single and multi-bot rooms", () => {
    expect(defaultCollaborationRoomTitle([])).toBe("Bot chat");
    expect(defaultCollaborationRoomTitle(["  Researcher  "])).toBe("Researcher");
    expect(defaultCollaborationRoomTitle(["Researcher", "Reviewer"])).toBe("Researcher, Reviewer");
    expect(defaultCollaborationRoomTitle(["A", "B", "C", "D"])).toBe("A, B +2");
  });

  it("prefers an active worker room over archived history for the same worker thread", () => {
    const archivedRoom = room({
      id: "room-old",
      workerThreadId: workerA,
      archived: true,
      updatedAt: 50,
    });
    const activeRoom = room({
      id: "room-live",
      workerThreadId: workerA,
      archived: false,
      updatedAt: 20,
    });
    expect(findWorkerCollaborationRoom([archivedRoom, activeRoom], workerA)?.id).toBe("room-live");
    expect(findWorkerCollaborationRoom([archivedRoom], workerA)?.id).toBe("room-old");
    expect(findWorkerCollaborationRoom([activeRoom], workerB)).toBeNull();
  });

  it("filters rooms by archive state, project scope, and member/message query", () => {
    const standalone = room({
      id: "r1",
      title: "Architecture review",
      projectId: null,
      updatedAt: 10,
      members: [member("m1", "Security Bot", "sec-bot")],
    });
    const inProject = room({
      id: "r2",
      title: "Release checklist",
      projectId: projectA,
      updatedAt: 30,
      lastMessage: "All smoke checks passed",
      members: [member("m2", "QA Bot", "qa-bot")],
    });
    const archived = room({
      id: "r3",
      title: "Old chat",
      archived: true,
      updatedAt: 99,
    });

    expect(filterCollaborationRooms([standalone, inProject, archived]).map((r) => r.id)).toEqual([
      "r2",
      "r1",
    ]);
    expect(
      filterCollaborationRooms([standalone, inProject], { projectId: "none" }).map((r) => r.id),
    ).toEqual(["r1"]);
    expect(
      filterCollaborationRooms([standalone, inProject], { projectId: projectA }).map((r) => r.id),
    ).toEqual(["r2"]);
    expect(
      filterCollaborationRooms([standalone, inProject], { query: "sec-bot" }).map((r) => r.id),
    ).toEqual(["r1"]);
    expect(
      filterCollaborationRooms([standalone, inProject, archived], { archived: true }).map(
        (r) => r.id,
      ),
    ).toEqual(["r3"]);
  });

  it("keeps linked work running until direct and room sources have all finished", () => {
    const direct: OpenClawProjectSession = {
      id: "direct",
      bindingId: "gw-1",
      agentId: "planner",
      sessionKey: "agent:planner:t3-project:one",
      sessionId: null,
      projectId: projectA,
      sourceThreadId: workerA,
      title: "Plan",
      status: "running",
      preview: "",
      runId: null,
      createdAt: 1,
    };
    const linkedRoom = room({
      id: "linked",
      workerThreadId: workerA,
      members: [{ ...member("m1", "Planner"), state: "running" }],
    });
    expect(linkedBotConversationRunning(workerA, [], [linkedRoom])).toBe(true);
    expect(linkedBotConversationRunning(workerA, [direct], [linkedRoom])).toBe(true);
    expect(
      linkedBotConversationRunning(
        workerA,
        [direct],
        [{ ...linkedRoom, members: [{ ...linkedRoom.members[0]!, state: "ready" }] }],
      ),
    ).toBe(true);
    expect(
      linkedBotConversationRunning(
        workerA,
        [{ ...direct, status: "done" }],
        [{ ...linkedRoom, members: [{ ...linkedRoom.members[0]!, state: "ready" }] }],
      ),
    ).toBe(false);
  });

  it("uses structured chips for room delivery and never routes plain or ambiguous text", () => {
    const members = [
      member("m-one", "Reviewer", "one"),
      member("m-two", "Reviewer", "two"),
      member("m-paused", "Paused", "paused", "paused"),
    ];
    const first = openClawComposerRecord({
      label: "Reviewer",
      bindingId: "gw-1",
      agentId: "one",
      memberId: "m-one",
    });
    const second = openClawComposerRecord({
      label: "Reviewer",
      bindingId: "gw-1",
      agentId: "two",
      memberId: "m-two",
    });
    const all = openClawComposerRecord({
      label: "all",
      bindingId: "gw-1",
      agentId: "all",
      memberId: "all",
    });
    expect(
      collaborationMentionIdsForDraft(
        `${formatComposerContextReference(first)} ${formatComposerContextReference(second)}`,
        [first, second],
        members,
      ),
    ).toEqual(["m-one", "m-two"]);
    expect(
      collaborationMentionIdsForDraft(formatComposerContextReference(all), [all], members),
    ).toEqual(["m-one", "m-two"]);
    expect(collaborationMentionIdsForDraft("@Reviewer", [], members)).toEqual([]);
  });

  it("resolves explicit, unambiguous inline, and @all mentions without duplicates or paused bots", () => {
    const members = [
      member("m-sec", "Security Reviewer", "security"),
      member("m-qa", "QA", "qa-agent", "follow"),
      member("m-paused", "Paused Bot", "paused-bot", "paused"),
      member("m-silent", "Silent Bot", "silent-bot", "silent"),
    ];
    const text = "Please check auth @Security Reviewer ";
    expect(
      resolveCollaborationMentions(`${text}and @qa-agent!`, members, ["stale-id", "m-sec"]),
    ).toEqual(["m-sec", "m-qa"]);
    expect(resolveCollaborationMentions("Hey @all thoughts?", members)).toEqual([
      "m-sec",
      "m-qa",
      "m-silent",
    ]);
    expect(
      resolveCollaborationMentions("@Reviewer", [
        member("m-one", "Reviewer", "one"),
        member("m-two", "Reviewer", "two"),
      ]),
    ).toEqual([]);
    expect(
      resolveCollaborationMentions("@shared", [
        member("m-one", "First", "shared"),
        member("m-two", "Second", "shared"),
      ]),
    ).toEqual([]);
    expect(
      resolveCollaborationMentions("@reviewer", [
        member("m-one", "Reviewer", "one"),
        member("m-two", "reviewer", "two"),
      ]),
    ).toEqual([]);
    expect(
      resolveCollaborationMentions("@reviewer", [
        member("m-one", "Reviewer", "one"),
        member("m-two", "Other", "reviewer"),
      ]),
    ).toEqual([]);
    expect(
      resolveCollaborationMentions("@QA Lead, please check", [
        member("m-one", "QA", "one"),
        member("m-two", "QA Lead", "two"),
      ]),
    ).toEqual(["m-two"]);

    // Mentions inside fenced code, inline code, or Markdown blockquotes never wake Bots.
    expect(
      resolveCollaborationMentions(
        "```ts\nconst owner = '@security';\n```\nInline `@Silent Bot` and:\n> @Security Reviewer said earlier\nReal handoff to @qa-agent.",
        members,
      ),
    ).toEqual(["m-qa"]);
  });

  it("orders primary and follower recipients while honoring silent, paused, and bot-to-bot boundaries", () => {
    const lead = member("m-lead", "Lead", "lead", "mention");
    const peer = member("m-peer", "Peer", "peer", "mention");
    const follower = member("m-follow", "Reviewer", "reviewer", "follow");
    const standby = member("m-silent", "Standby", "standby", "silent");
    const muted = member("m-paused", "Paused", "paused", "paused");
    const members = [lead, peer, follower, standby, muted];

    const mentionRoom = room({
      id: "r-roles",
      members,
      settings: { ...defaultCollaborationSettings, replies: { kind: "mentions" } },
    });
    expect(collaborationRecipients(mentionRoom, [])).toEqual(["m-follow"]);
    expect(collaborationRecipients(mentionRoom, ["m-peer"])).toEqual(["m-peer", "m-follow"]);
    expect(collaborationRecipients(mentionRoom, ["m-peer"], false, "m-lead")).toEqual(["m-peer"]);
    expect(collaborationRecipients(mentionRoom, [], false, "m-lead")).toEqual([]);

    const allRoom = room({
      id: "r-all",
      members,
      settings: { ...defaultCollaborationSettings, replies: { kind: "all" } },
    });
    expect(collaborationRecipients(allRoom, [])).toEqual(["m-lead", "m-peer", "m-follow"]);
    expect(collaborationRecipients(allRoom, ["m-silent"])).toEqual(["m-silent", "m-follow"]);

    const leadRoom = room({
      id: "r-lead",
      members,
      settings: { ...defaultCollaborationSettings, replies: { kind: "lead", agent: lead.agent } },
    });
    expect(collaborationRecipients(leadRoom, [])).toEqual(["m-lead", "m-follow"]);

    expect(
      roomMemberModeOptions({
        mention: "Active",
        follow: "Follow",
        silent: "Mention only",
        paused: "Paused",
      }).map((o) => o.value),
    ).toEqual(["mention", "follow", "paused"]);

    const liveRows = collaborationTranscriptMessages(
      [],
      env,
      [
        {
          id: "live-1",
          author: { kind: "bot", memberId: lead.id, agent: lead.agent, name: lead.name },
          text: "Thinking...",
        },
      ],
      members,
      undefined,
      "c".repeat(64),
    );
    expect(liveRows[0]?.attachmentTarget?.sessionKey).toBe(`agent:lead:t3:group:${"c".repeat(64)}`);
  });

  it("toggles exact recipient ids even when two Agents share a display name", () => {
    const first = member("m1", "Reviewer", "first");
    const second = member("m2", "Reviewer", "second");
    const members = [first, second];
    expect(collaborationMemberLabel(second, members, "Remote")).toBe("Reviewer (Remote, second)");
    expect(collaborationMemberLabel(second, members, null)).toBe("Reviewer (second)");
    const selected = toggleCollaborationMentionIds([], [second.id]);
    expect(resolveCollaborationMentions("Please review", members, selected)).toEqual([second.id]);
    expect(toggleCollaborationMentionIds(selected, [second.id])).toEqual([]);
    expect(toggleCollaborationMentionIds(["silent", "m1", "m2"], ["m1", "m2"])).toEqual(["silent"]);
  });

  it("partitions pending and resolved worker proposals in deterministic order", () => {
    const base: Omit<CollaborationProposal, "id" | "state" | "createdAt" | "resolvedAt"> = {
      roomId: "r1",
      workerThreadId: workerA,
      memberId: "m1",
      memberName: "Planner",
      instruction: "Run unit tests",
      runId: null,
      detail: null,
    };
    const proposals: CollaborationProposal[] = [
      { ...base, id: "p-approved", state: "approved", createdAt: 10, resolvedAt: 20 },
      { ...base, id: "p-pending-2", state: "pending", createdAt: 30, resolvedAt: null },
      { ...base, id: "p-pending-1", state: "pending", createdAt: 15, resolvedAt: null },
      { ...base, id: "p-rejected", state: "rejected", createdAt: 12, resolvedAt: 40 },
      {
        ...base,
        id: "p-other-worker",
        workerThreadId: workerB,
        state: "pending",
        createdAt: 5,
        resolvedAt: null,
      },
    ];

    const scoped = partitionCollaborationProposals(proposals, workerA);
    expect(scoped.pending.map((p) => p.id)).toEqual(["p-pending-1", "p-pending-2"]);
    expect(scoped.resolved.map((p) => p.id)).toEqual(["p-rejected", "p-approved"]);
  });

  it("clears empty room drafts and preserves unchanged references", () => {
    expect(editCollaborationRoomDraft(null, { text: "", mentionIds: [], requestId: "req-1" })).toBe(
      null,
    );
    const first = editCollaborationRoomDraft(null, {
      text: "Hello",
      mentionIds: ["m1"],
      requestId: "req-1",
    });
    expect(first).toEqual({ text: "Hello", mentionIds: ["m1"], requestId: "req-1" });
    expect(
      editCollaborationRoomDraft(first, {
        text: "Hello",
        mentionIds: ["m1"],
        requestId: "req-2",
      }),
    ).toBe(first);
  });

  it("merges Collaboration room history pages by ordinal and loads intermediate pages for quote lookup", async () => {
    const msg = (ordinal: number, text = `msg-${ordinal}`) => ({
      id: `m-${ordinal}`,
      roomId: "r-hist",
      ordinal,
      at: ordinal * 100,
      author: { kind: "user" as const, name: "You" },
      kind: "chat" as const,
      text,
      mentions: [],
    });
    const snapshot = {
      room: room({ id: "r-hist", members: [member("m1", "Planner")] }),
      messages: [msg(5), msg(6)],
      liveReplies: [],
      proposals: [],
      earlier: 5,
    };

    expect(
      mergeCollaborationMessages([msg(4), msg(5)], [msg(3), msg(6)]).map((m) => m.ordinal),
    ).toEqual([3, 4, 5, 6]);

    const prepended = prependCollaborationHistoryPage(null, snapshot, 5, {
      messages: [msg(3), msg(4)],
      earlier: 3,
    });
    expect(prepended.added).toBe(2);
    expect(
      mergeCollaborationRoomHistory(snapshot, prepended.state).messages.map((m) => m.ordinal),
    ).toEqual([3, 4, 5, 6]);

    const pages = new Map([
      [3, { messages: [msg(3)], earlier: 2 }],
      [2, { messages: [msg(1), msg(2)], earlier: null }],
    ]);
    const loaded = await loadCollaborationEarlierHistory({
      history: prepended.state,
      snapshot,
      readPage: async (cursor) => pages.get(cursor) ?? null,
    });
    expect(loaded.status).toBe("loaded");
    if (loaded.status === "loaded") {
      expect(
        mergeCollaborationRoomHistory(snapshot, loaded.state).messages.map((m) => m.ordinal),
      ).toEqual([1, 2, 3, 4, 5, 6]);
    }

    const found = await loadCollaborationHistoryUntilMessage({
      targetMessageId: "m-1",
      history: null,
      snapshot: { ...snapshot, earlier: 5 },
      readPage: async (cursor) =>
        cursor === 5 ? { messages: [msg(3), msg(4)], earlier: 3 } : (pages.get(cursor) ?? null),
    });
    expect(found.status).toBe("found");
    if (found.status === "found") {
      expect(
        mergeCollaborationRoomHistory(snapshot, found.state).messages.map((m) => m.ordinal),
      ).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it("projects immediate optimistic Collaboration room sends, active bot presence, and ordinal-based reconciliation", () => {
    const planner = member("m1", "Planner", "planner");
    const snapshot = {
      room: room({ id: "r-opt", members: [planner] }),
      messages: [
        {
          id: "m-1",
          roomId: "r-opt",
          ordinal: 1,
          at: 100,
          author: { kind: "user" as const, name: "You" },
          kind: "chat" as const,
          text: "Ping",
          mentions: ["m1"],
        },
      ],
      liveReplies: [],
      proposals: [],
      earlier: null,
    };
    const send: CollaborationOptimisticSend = {
      requestId: "req-room-1",
      roomId: "r-opt",
      text: "Ping",
      mentions: ["m1"],
      attachments: [],
      expectedSettingsVersion: 1,
      createdAt: 200,
      baselineMaxOrdinal: 1,
      status: "sending",
      error: null,
    };

    // Must not falsely match older m-1 with identical text "Ping" at ordinal 1 <= baselineMaxOrdinal.
    const pending = presentCollaborationRoom(snapshot, null, [send]);
    expect(pending.acknowledgedRequestIds).toEqual([]);
    expect(pending.optimisticActiveMemberIds).toEqual(["m1"]);
    expect(pending.snapshot.messages.map((m) => m.id)).toEqual(["m-1", "optimistic:req-room-1"]);
    expect(pending.optimisticMeta.get("optimistic:req-room-1")).toEqual({
      delivery: { status: "sending" },
    });

    // Reconciles once the new message arrives at ordinal 2 > baselineMaxOrdinal (including CRLF normalization).
    const echoed = presentCollaborationRoom(
      {
        ...snapshot,
        messages: [
          ...snapshot.messages,
          {
            id: "m-2",
            roomId: "r-opt",
            ordinal: 2,
            at: 205,
            author: { kind: "user" as const, name: "You" },
            kind: "chat" as const,
            text: "Ping\nline 2",
            mentions: ["m1"],
          },
        ],
      },
      null,
      [{ ...send, text: "Ping\r\nline 2" }],
    );
    expect(echoed.acknowledgedRequestIds).toEqual(["req-room-1"]);
    expect(echoed.snapshot.messages.map((m) => m.id)).toEqual(["m-1", "m-2"]);
  });

  it("keeps member role options concise and surfaces non-default role badges in status strips", () => {
    const labels = {
      mention: "Active",
      follow: "Follow",
      silent: "Mention only",
      paused: "Paused",
    };
    expect(roomMemberModeOptions(labels).map((item) => item.value)).toEqual([
      "mention",
      "follow",
      "paused",
    ]);
    expect(roomMemberModeOptions(labels, "silent").map((item) => item.value)).toEqual([
      "mention",
      "follow",
      "silent",
      "paused",
    ]);

    const architect = member("m1", "Architect", "architect", "mention");
    const security = member("m2", "Security", "security", "follow");
    const silent = member("m3", "Ops", "ops", "silent");
    const paused = member("m4", "QA", "qa", "paused");
    const badgeRoom = room({
      id: "r-badges",
      members: [architect, security, silent, paused],
      settings: {
        ...defaultCollaborationSettings,
        replies: { kind: "lead", agent: architect.agent },
      },
    });
    const roleLabels = { lead: "Lead", follow: "Follow", silent: "Mention only" };
    expect(collaborationMemberRoleBadge(badgeRoom, architect, roleLabels)).toBe("Lead");
    expect(collaborationMemberRoleBadge(badgeRoom, security, roleLabels)).toBe("Follow");
    expect(collaborationMemberRoleBadge(badgeRoom, silent, roleLabels)).toBe("Mention only");
    expect(collaborationMemberRoleBadge(badgeRoom, paused, roleLabels)).toBeUndefined();
  });

  it("routes a single project bot natively only on capable hosts and keeps explicit deselection", () => {
    const agent = member("planner", "Planner").agent;
    const first = {
      agent,
      key: collaborationAgentKey(agent),
      nativeProjectSessions: true,
      ready: true,
    };
    const other = { ...agent, environmentId: EnvironmentId.make("other") };
    const second = { ...first, agent: other, key: collaborationAgentKey(other) };
    expect(projectBotSelection([first], null, projectA).singleProjectBot).toEqual(agent);
    expect(projectBotSelection([first], [], projectA).canSubmit).toBe(false);
    expect(projectBotSelection([first], [other], projectA).canSubmit).toBe(false);
    expect(projectBotSelection([first], null, null).singleProjectBotMode).toBe(false);
    expect(
      projectBotSelection([{ ...first, nativeProjectSessions: false }], null, projectA)
        .singleProjectBotMode,
    ).toBe(false);
    expect(
      projectBotSelection([first, second], [agent, other], projectA).singleProjectBotMode,
    ).toBe(false);
    const project = {
      id: projectA,
      environmentId: env,
      title: "Atlas",
      workspaceRoot: "/home/user/atlas",
    };
    expect(nativeProjectSessionInput(agent, "one", project).project).toEqual({
      projectId: projectA,
      environmentId: env,
    });
    expect(nativeProjectSessionInput(other, "two", project, "Builder").project).toMatchObject({
      projectId: projectA,
      environmentId: env,
      hostLabel: "Builder",
      workspaceRoot: "/home/user/atlas",
    });
  });

  it("places cross-environment native project sessions under the project host folder while keeping Gateway routing", () => {
    const gatewayEnv = EnvironmentId.make("env-m1");
    const projectEnv = EnvironmentId.make("env-m4");
    const crossDeviceSession: OpenClawProjectSession = {
      id: "proj-sess-1",
      bindingId: "gw-m1",
      agentId: "architect",
      sessionKey: "agent:architect:t3-project-" + "a".repeat(64),
      sessionId: "sid-1",
      projectId: projectA,
      projectEnvironmentId: projectEnv,
      projectTitle: "M4 App",
      sourceThreadId: null,
      title: "M4 App architecture",
      status: "running",
      preview: "",
      runId: null,
      createdAt: 100,
    };
    const data = projectBotConversationsFromDirectories([
      {
        environmentId: gatewayEnv,
        claw: {
          state: "ready",
          auth: "token",
          bindingId: "gw-m1",
          url: "ws://127.0.0.1:18789",
          consoleUrl: null,
          publicConsoleUrl: null,
          detail: null,
          scopes: ["operator.read", "operator.write"],
          agents: [{ id: "architect", name: "Architect" }],
          nativeProjectSessions: [crossDeviceSession],
        },
        collaboration: undefined,
      },
    ]);
    const rows = projectSidebarBotSessions(data);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "openclaw",
      environmentId: projectEnv,
      projectId: projectA,
      title: "M4 App architecture",
    });
    if (rows[0]?.kind === "openclaw") {
      expect(rows[0].session.environmentId).toBe(gatewayEnv);
    }
    expect(linkedBotRunningThreadKeys(data).size).toBe(0);
  });
});

import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  type CollaborationMember,
  type CollaborationMessage,
  type CollaborationRoom,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "@effect/vitest";
import { DiscussionPeerInput, DiscussionResult, RoomDeliveryInput } from "./gatewayProtocol.ts";
import { prepareRoomDelivery } from "./roomDelivery.ts";

const decodePeerInput = Schema.decodeUnknownSync(DiscussionPeerInput);
const isDiscussionResult = Schema.is(DiscussionResult);

const environmentId = EnvironmentId.make("local-environment");
const projectId = ProjectId.make("project");
const roomId = "a".repeat(64);
const member: CollaborationMember = {
  id: "main-member",
  agent: { environmentId, bindingId: "gateway", agentId: "main" },
  name: "Main",
  mode: "mention",
  sessionKey: null,
  sessionId: null,
  state: "ready",
};
const remoteMember: CollaborationMember = {
  ...member,
  id: "remote-member",
  agent: { ...member.agent, environmentId: EnvironmentId.make("remote-environment") },
};
const room: CollaborationRoom = {
  id: roomId,
  title: "Project bots",
  projectId,
  workerThreadId: null,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
  members: [member],
  lastMessage: null,
};
const source: CollaborationMessage = {
  id: "message",
  roomId,
  ordinal: 1,
  at: 0,
  author: { kind: "user", name: "You" },
  kind: "chat",
  text: "Start a Bottega coding session in this project.",
  mentions: [member.id],
};
const base = {
  deliveryId: "b".repeat(64),
  room,
  recipient: member,
  source,
  history: [source],
  environmentId,
  projectTitle: "Example project",
};

it("lets a project Bot act using its actual tools and the project's authoritative identifiers", () => {
  const delivery = prepareRoomDelivery({
    ...base,
    hostLabel: "Build host",
    projectWorkspacePath: "/home/user/example-project",
  });
  expect(delivery.policy).toBe("agent-tools");
  if (delivery.policy === "agent-tools") {
    expect(delivery.cwd).toBe("/home/user/example-project");
  }
  expect(delivery.text).toContain("normally available tools");
  expect(delivery.text).toContain("Bottega project: Example project");
  expect(delivery.text).toContain("Bottega project ID: project");
  expect(delivery.text).toContain("Bottega environment ID: local-environment (Build host)");
  expect(delivery.text).toContain("Project workspace path: /home/user/example-project");
  expect(delivery.text).not.toContain("Bottega thread ID:");
  expect(delivery.text).toContain(source.text);
  const remoteProjectDelivery = prepareRoomDelivery({
    ...base,
    recipient: remoteMember,
    agentTools: true,
    projectWorkspacePath: "/home/user/example-project",
  });
  expect(remoteProjectDelivery.policy).toBe("agent-tools");
  expect("cwd" in remoteProjectDelivery).toBe(false);
  const relayed = decodePeerInput({ bindingId: "gateway", discussion: delivery });
  expect(relayed.discussion).not.toHaveProperty("cwd");
  expect(
    prepareRoomDelivery({
      ...base,
      recipient: { ...member, sessionKey: "existing" },
      projectWorkspacePath: "/home/user/example-project",
    }),
  ).not.toHaveProperty("cwd");
  expect(prepareRoomDelivery({ ...base, room: { ...room, projectId: null } }).policy).toBe(
    "agent-tools",
  );
});

it("omits unavailable optional sections and fences incremental unread room history", () => {
  const empty = prepareRoomDelivery(base);
  expect(empty.text).not.toContain("Room goal:");
  expect(empty.text).not.toContain("Shared background:");
  expect(empty.text).not.toContain("Quoted message from");
  expect(empty.text).not.toContain("<quoted_room_history>");

  const earlier: CollaborationMessage = {
    ...source,
    id: "earlier",
    ordinal: 1,
    text: "Earlier room message",
  };
  const current: CollaborationMessage = {
    ...source,
    id: "current",
    ordinal: 2,
  };
  const teammateReply: CollaborationMessage = {
    id: "round-reply",
    roomId,
    ordinal: 3,
    at: 10,
    author: {
      kind: "bot",
      memberId: remoteMember.id,
      agent: remoteMember.agent,
      name: "Reviewer",
    },
    kind: "chat",
    text: "I checked the schema impact.",
    mentions: [],
  };
  const delivery = prepareRoomDelivery({
    ...base,
    source: current,
    history: [earlier, current, teammateReply],
  });
  expect(delivery.text).toContain("<quoted_room_history>");
  expect(delivery.text).toContain("[Unread room messages:]\n[human] You: Earlier room message");
  expect(delivery.text).toContain(
    "[Teammate replies already posted in this round:]\n[bot] Reviewer (@main): I checked the schema impact.",
  );
  expect(delivery.text.split(current.text)).toHaveLength(2);

  // Subsequent turn with lastSeenOrdinal skips already-seen messages and compacts intro.
  const incremental = prepareRoomDelivery({
    ...base,
    recipient: { ...member, sessionKey: `agent:main:t3:group:${roomId}`, sessionId: "sess-1" },
    source: current,
    history: [earlier, current, teammateReply],
    lastSeenOrdinal: 1,
  });
  expect(incremental.text).not.toContain("Earlier room message");
  expect(incremental.text).toContain("I checked the schema impact.");
  expect(incremental.text).toContain('Bottega collaboration turn in "Project bots"');
});

it("gives local and authorized remote Bots full native tools with proposal valve and workstation briefing", () => {
  const workerThreadId = ThreadId.make("worker");
  const worker = prepareRoomDelivery({
    ...base,
    room: { ...room, workerThreadId },
    projectWorkspacePath: "/repo/main",
    workerBriefing: {
      threadId: workerThreadId,
      title: "Refactor collaboration loop",
      status: "idle (latest turn: completed)",
      workspacePath: "/repo/worktree",
      branch: "feat/collab",
      initialGoal: "Fix multi-bot discussion",
      latestSummary: "Updated contracts and store.",
      pendingInput: null,
    },
  });
  expect(worker).toMatchObject({
    workerLinked: true,
    policy: "agent-tools",
    cwd: "/repo/worktree",
  });
  expect(worker.text).toContain(
    'The user mentioned you in an Agent session in the Bottega project "Example project"',
  );
  expect(worker.text).toContain("Bottega thread ID: worker");
  expect(worker.text).toContain("Related session:");
  expect(worker.text).toContain("Git branch: feat/collab");
  expect(worker.text).toContain("Latest turn summary: Updated contracts and store.");
  expect(worker.text).toContain("<worker_proposal>");
  expect(worker.text).toContain("inspect the related session's status and details");
  expect(worker.text).not.toContain("without tools");
  const mixed = { ...room, workerThreadId, members: [member, remoteMember] };
  expect(prepareRoomDelivery({ ...base, room: mixed, recipient: remoteMember }).policy).toBe(
    "text-only",
  );
  expect(
    prepareRoomDelivery({ ...base, room: mixed, recipient: remoteMember, agentTools: true }),
  ).toMatchObject({
    policy: "agent-tools",
    workerLinked: true,
  });
  expect(prepareRoomDelivery({ ...base, room: mixed }).policy).toBe("agent-tools");
  const handoff = prepareRoomDelivery({
    ...base,
    room: mixed,
    history: [
      source,
      {
        ...source,
        id: "bot-handoff",
        ordinal: 2,
        text: "@Main please verify",
        author: {
          kind: "bot",
          name: remoteMember.name,
          memberId: remoteMember.id,
          agent: remoteMember.agent,
        },
      },
    ],
    source: {
      ...source,
      id: "bot-handoff",
      ordinal: 2,
      text: "@Main please verify",
      author: {
        kind: "bot",
        name: remoteMember.name,
        memberId: remoteMember.id,
        agent: remoteMember.agent,
      },
    },
  });
  expect(handoff.policy).toBe("agent-tools");
  expect(handoff.text).toContain("Human decision-maker's latest request:");
  expect(handoff.text).toContain("Peer handoff from Bot Main (@main):\n@Main please verify");
  expect(handoff.text).not.toContain("User instruction:\n@Main please verify");
  expect(handoff.text).toContain("NO_REPLY");
});

it("keeps local Bot handoffs actionable in an ordinary local room", () => {
  const localMember = { ...member, id: "other-member", name: "Other" };
  const delivery = prepareRoomDelivery({
    ...base,
    room: { ...room, members: [member, localMember] },
    source: {
      ...source,
      author: {
        kind: "bot",
        name: localMember.name,
        memberId: localMember.id,
        agent: localMember.agent,
      },
    },
  });
  expect(delivery.policy).toBe("agent-tools");
});

it("keeps both project context and the current request within the Gateway message limit", () => {
  const longSource = { ...source, text: "request".repeat(4000) };
  const delivery = prepareRoomDelivery({
    ...base,
    room: {
      ...room,
      members: Array.from({ length: 16 }, (_, i) => ({
        ...member,
        name: "Participant".repeat(100),
        id: String(i).padStart(64, "0"),
      })),
    },
    source: longSource,
    history: Array.from({ length: 24 }, (_, i) => ({ ...longSource, id: `history-${i}` })),
  });
  expect(delivery.text.length).toBeLessThanOrEqual(48_000);
  expect(delivery.text).toContain("Bottega project ID: project");
  expect(delivery.text).toContain(longSource.text.slice(0, 16_000));
});

it("preserves admitted delivery policies on retry and supports agent-tools on the peer protocol", () => {
  const stored = Schema.fromJsonString(RoomDeliveryInput);
  const encode = Schema.encodeSync(stored);
  const decode = Schema.decodeUnknownSync(stored);
  const delivery = prepareRoomDelivery(base);
  expect(decode(encode(delivery))).toEqual(delivery);
  const legacy = {
    deliveryId: base.deliveryId,
    roomId,
    agentId: "main",
    title: room.title,
    text: "Read-only Bottega collaboration.",
    workerLinked: false,
  };
  expect(decode(JSON.stringify(legacy))).toEqual(legacy);
  expect(
    decodePeerInput({
      bindingId: "gateway",
      discussion: delivery,
    }).discussion,
  ).toMatchObject({ policy: "agent-tools" });
  expect(
    decodePeerInput({
      bindingId: "gateway",
      discussion: legacy,
    }).discussion,
  ).not.toHaveProperty("policy");
  expect(
    isDiscussionResult({
      policy: "agent-tools",
      agentId: "main",
      sessionKey: `agent:main:t3:group:${roomId}`,
      sessionId: "session",
      text: "reply",
      proposal: null,
      error: null,
    }),
  ).toBe(false);
});

it("delivers shared context and the quoted message to both local and remote participants", () => {
  const workerRoom: CollaborationRoom = {
    ...room,
    workerThreadId: ThreadId.make("worker"),
    members: [member, remoteMember],
    settings: {
      purpose: "Review the release",
      context: "Target Android",
      replies: { kind: "mentions" },
      autoDispatch: false,
    },
  };
  const localDelivery = prepareRoomDelivery({
    ...base,
    room: workerRoom,
    quote: { ...source, text: "Earlier design decision" },
  });
  expect(localDelivery.policy).toBe("agent-tools");
  expect(localDelivery.text).toContain("Review the release");
  expect(localDelivery.text).toContain("Target Android");
  expect(localDelivery.text).toContain("Quoted message from");
  expect(localDelivery.text).toContain("Earlier design decision");
  const remoteDelivery = prepareRoomDelivery({
    ...base,
    room: workerRoom,
    recipient: remoteMember,
    quote: { ...source, text: "Earlier design decision" },
  });
  expect(remoteDelivery.policy).toBe("text-only");
  expect(remoteDelivery.text).toContain("reviews Worker instructions before dispatch");
});

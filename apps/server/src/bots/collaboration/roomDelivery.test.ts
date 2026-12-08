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
  const delivery = prepareRoomDelivery(base);
  expect(delivery.policy).toBe("agent-tools");
  expect(delivery.text).toContain("normally available tools");
  expect(delivery.text).toContain("Bottega project: Example project");
  expect(delivery.text).toContain("Bottega project ID: project");
  expect(delivery.text).toContain("Bottega environment ID: local-environment");
  expect(delivery.text).not.toContain("Bottega thread ID:");
  expect(delivery.text).toContain(source.text);
  expect(prepareRoomDelivery({ ...base, room: { ...room, projectId: null } }).policy).toBe(
    "agent-tools",
  );
});

it("omits unavailable optional sections and keeps the current instruction out of room history", () => {
  const empty = prepareRoomDelivery(base);
  expect(empty.text).not.toContain("Room goal:");
  expect(empty.text).not.toContain("Shared background:");
  expect(empty.text).not.toContain("Quoted message from");
  expect(empty.text).not.toContain("Recent shared room messages:");

  const delivery = prepareRoomDelivery({
    ...base,
    history: [source, { ...source, id: "earlier", text: "Earlier room message" }],
  });
  expect(delivery.text).toContain("Recent shared room messages:\nYou: Earlier room message");
  expect(delivery.text.split(source.text)).toHaveLength(2);
});

it("gives local Bots unrestricted native tools even in Worker-linked and mixed rooms, while remote peers stay text-only", () => {
  const workerThreadId = ThreadId.make("worker");
  const worker = prepareRoomDelivery({ ...base, room: { ...room, workerThreadId } });
  expect(worker).toMatchObject({ workerLinked: false, policy: "agent-tools" });
  expect(worker.text).toContain(
    'The user mentioned you in an Agent session in the Bottega project "Example project"',
  );
  expect(worker.text).toContain("Bottega thread ID: worker");
  expect(worker.text).toContain("Related session:");
  expect(worker.text).toContain("inspect the related session's status and details");
  expect(worker.text).not.toContain("without tools");
  const mixed = { ...room, members: [member, remoteMember] };
  expect(prepareRoomDelivery({ ...base, room: mixed, recipient: remoteMember }).policy).toBe(
    "text-only",
  );
  expect(prepareRoomDelivery({ ...base, room: mixed }).policy).toBe("agent-tools");
  expect(
    prepareRoomDelivery({
      ...base,
      room: mixed,
      source: {
        ...source,
        author: {
          kind: "bot",
          name: remoteMember.name,
          memberId: remoteMember.id,
          agent: remoteMember.agent,
        },
      },
    }).policy,
  ).toBe("agent-tools");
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

it("preserves admitted delivery policies on retry and never exposes the native mode on the peer protocol", () => {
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

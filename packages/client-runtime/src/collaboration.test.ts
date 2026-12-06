import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type {
  CollaborationMember,
  CollaborationProposal,
  CollaborationRoom,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  defaultCollaborationRoomTitle,
  editCollaborationRoomDraft,
  filterCollaborationRooms,
  findWorkerCollaborationRoom,
  toggleCollaborationMentionIds,
  collaborationMemberLabel,
  partitionCollaborationProposals,
  resolveCollaborationMentions,
} from "./collaboration.ts";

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

  it("resolves explicit, inline, and @all mentions without duplicates or paused/silent bots", () => {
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
    expect(resolveCollaborationMentions("Hey @all thoughts?", members)).toEqual(["m-sec", "m-qa"]);
  });

  it("toggles exact recipient ids even when two Agents share a display name", () => {
    const first = member("m1", "Reviewer", "first");
    const second = member("m2", "Reviewer", "second");
    const members = [first, second];
    expect(collaborationMemberLabel(second, members, "Remote")).toBe("Reviewer (Remote, second)");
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
});

import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  defaultCollaborationSettings,
  collaborationRecipients,
  ProjectId,
  ThreadId,
  CollaborationCommand,
  type CollaborationProposal,
  type CollaborationRoomUpdate,
} from "@renaissancemind/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as Sqlite from "../../persistence/Sqlite.ts";
import { CollaborationStore, layer as storeLayer } from "./store.ts";
import { discussionRecipients, proposalMatches, workerSupervisionRecipients } from "./service.ts";

const layer = storeLayer.pipe(
  Layer.provideMerge(Sqlite.layerMemory),
  Layer.provide(NodeCrypto.layer),
);
const environmentId = EnvironmentId.make("environment");
const projectId = ProjectId.make("project");
const workerThreadId = ThreadId.make("worker");
const agent = (id: string) => ({ environmentId, bindingId: "gateway", agentId: id });

it.effect("settles only independent project rooms and reopens on a new human message", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* TestClock.setTime(10);
    yield* store.createRoom({ id: "room", title: "Project chat", projectId, workerThreadId: null });
    const memberId = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
    const first = {
      id: "first",
      roomId: "room",
      author: { kind: "user" as const, name: "You" },
      kind: "chat" as const,
      text: "Review",
      mentions: [],
    };
    yield* TestClock.setTime(20);
    yield* store.addMessage(first);
    yield* TestClock.setTime(30);
    yield* store.setSettled("room", true);
    yield* TestClock.setTime(40);
    yield* store.setSettled("room", true);
    yield* store.addMessage(first);
    yield* store.addMessage({
      id: "reply",
      roomId: "room",
      author: { kind: "bot", memberId, agent: agent("planner"), name: "Planner" },
      kind: "chat",
      text: "Done",
      mentions: [],
    });
    assert.deepInclude((yield* store.readRoom("room")).sidebar, {
      settledAt: 30,
      latestUserMessageAt: 20,
    });
    assert.isFalse((yield* store.readRoom("room")).archived);
    yield* store.setSettled("room", false);
    assert.deepInclude((yield* store.readRoom("room")).sidebar, {
      settledAt: null,
      unsettledAt: 40,
    });
    yield* TestClock.setTime(50);
    yield* store.setSettled("room", true);
    yield* TestClock.setTime(60);
    yield* store.addMessage({ ...first, id: "follow-up", text: "Continue" });
    assert.deepInclude((yield* store.readRoom("room")).sidebar, {
      settledAt: null,
      latestUserMessageAt: 60,
    });
    assert.lengthOf((yield* store.snapshot({ roomId: "room" })).messages, 3);
    yield* store.createRoom({
      id: "linked",
      title: "Linked discussion",
      projectId,
      workerThreadId,
    });
    assert.isUndefined((yield* store.readRoom("linked")).sidebar);
    assert.propertyVal(yield* Effect.flip(store.setSettled("linked", true)), "reason", "conflict");
  }).pipe(Effect.provide(layer)),
);
const isCollaborationCommand = Schema.is(CollaborationCommand);

it.effect(
  "keeps the original Worker association and native member identity across invitations",
  () =>
    Effect.gen(function* () {
      const store = yield* CollaborationStore;
      yield* store.createRoom({ id: "room", title: "Discussion", projectId, workerThreadId });
      const first = yield* store.upsertMember("room", agent("planner"), "Planner", "follow");
      yield* store.recordSession(first, "agent:planner:t3:group:room", "native-session-1");
      const second = yield* store.upsertMember("room", agent("reviewer"), "Reviewer", "follow");
      const again = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
      const room = yield* store.readRoom("room");
      assert.equal(first, again);
      assert.notEqual(first, second);
      assert.equal(room.workerThreadId, workerThreadId);
      assert.equal(room.members.length, 2);
      assert.equal(
        room.members.find((member) => member.id === first)?.sessionId,
        "native-session-1",
      );
      assert.equal(room.members.find((member) => member.id === first)?.mode, "follow");
      assert.deepEqual(discussionRecipients(room, []), [first, second]);
      assert.deepEqual(discussionRecipients(room, [second]), [second, first]);
      assert.deepEqual(discussionRecipients(room, [first, second], first), [second]);
      assert.deepEqual(discussionRecipients(room, [], first), []);
      yield* store.updateMemberMode("room", first, "silent");
      yield* store.updateMemberMode("room", second, "paused");
      const quiet = yield* store.readRoom("room");
      assert.deepEqual(discussionRecipients(quiet, []), []);
      assert.deepEqual(discussionRecipients(quiet, [first, second]), [first]);
      assert.deepEqual(workerSupervisionRecipients(quiet, [], first), [first]);
    }).pipe(Effect.provide(layer)),
);

it.effect("bounds automatic Bot handoffs even when Worker results interrupt the timeline", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* store.createRoom({ id: "room", title: "Discussion", projectId, workerThreadId });
    const memberId = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
    const userMessage = {
      id: "user",
      roomId: "room",
      author: { kind: "user" as const, name: "You" },
      kind: "chat" as const,
      text: "@Planner begin",
      mentions: [memberId],
    };
    yield* store.addMessage(userMessage);
    for (let index = 0; index < 32; index++) {
      yield* store.addMessage({
        id: `reply-${index}`,
        roomId: "room",
        author: { kind: "bot", memberId, agent: agent("planner"), name: "Planner" },
        kind: "chat",
        text: "Bot reply",
        mentions: [],
      });
      yield* store.addMessage({
        id: `worker-${index}`,
        roomId: "room",
        author: { kind: "worker", threadId: workerThreadId, name: "Worker" },
        kind: "worker-result",
        text: "Worker completed",
        mentions: [],
      });
    }
    assert.isFalse((yield* store.botHandoffBudget("room")).canContinue);
    yield* store.addMessage({ ...userMessage, id: "note", text: "Note", mentions: [] });
    assert.isFalse((yield* store.botHandoffBudget("room")).canContinue);
    yield* store.addMessage({ ...userMessage, id: "resume" });
    assert.isTrue((yield* store.botHandoffBudget("room")).canContinue);
    assert.equal((yield* store.snapshot({ roomId: "room" })).messages.length, 67);
  }).pipe(Effect.provide(layer)),
);

it.effect("deduplicates deliveries and cancels queued discussion when a participant pauses", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* store.createRoom({ id: "room", title: "Discussion", projectId, workerThreadId });
    const member = yield* store.upsertMember("room", agent("planner"), "Planner", "follow");
    const message = {
      id: "result",
      roomId: "room",
      author: { kind: "worker" as const, threadId: workerThreadId, name: "Worker" },
      kind: "worker-result" as const,
      text: "Finished",
      mentions: [],
    };
    assert.isTrue(yield* store.addMessage(message));
    assert.isFalse(yield* store.addMessage(message));
    yield* store.enqueue(message.id, [member, member]);
    assert.equal((yield* store.readRoom("room")).members[0]?.state, "running");
    const delivery = yield* store.nextDelivery();
    assert.isNotNull(delivery);
    if (!delivery) return;
    yield* store.setDelivery(delivery.id, "sending");
    yield* store.setMemberState(member, "running");
    assert.isTrue(yield* store.deliveryIsSending(delivery.id));
    yield* store.cancelWorkerDeliveries("room");
    assert.isFalse(yield* store.deliveryIsSending(delivery.id));
    assert.equal((yield* store.readRoom("room")).members[0]?.state, "ready");
    assert.isNull(yield* store.nextDelivery());
    assert.equal((yield* store.snapshot({ roomId: "room" })).messages.length, 1);
    yield* store.addMessage({ ...message, id: "next-result" });
    yield* store.enqueue("next-result", [member]);
    const next = yield* store.nextDelivery();
    assert.isNotNull(next);
    if (!next) return;
    yield* store.setDelivery(next.id, "sending");
    yield* store.setMemberState(member, "running");
    yield* store.updateMemberMode("room", member, "paused");
    assert.isFalse(yield* store.deliveryIsSending(next.id));
    assert.equal((yield* store.readRoom("room")).members[0]?.state, "ready");
    assert.isNull(yield* store.nextDelivery());
  }).pipe(Effect.provide(layer)),
);

it.effect("claims work from another chat while a chat has an in-flight discussion", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    for (const id of ["room-a", "room-b"]) {
      yield* store.createRoom({ id, title: id, projectId: null, workerThreadId: null });
      const participant = yield* store.upsertMember(id, agent("planner"), "Planner", "mention");
      yield* store.addMessage({
        id: `${id}-message`,
        roomId: id,
        author: { kind: "user", name: "You" },
        kind: "chat",
        text: "Discuss",
        mentions: [],
      });
      yield* store.enqueue(`${id}-message`, [participant]);
    }
    const first = yield* store.nextDelivery();
    assert.isNotNull(first);
    if (!first) return;
    const second = yield* store.nextDelivery(undefined, [first.roomId]);
    assert.isNotNull(second);
    assert.notEqual(first.roomId, second?.roomId);
    assert.isNull(yield* store.nextDelivery(undefined, ["room-a", "room-b"]));
  }).pipe(Effect.provide(layer)),
);

it.effect("validates the exact suggestion target and text and revokes it on member removal", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* store.createRoom({ id: "room", title: "Discussion", projectId, workerThreadId });
    const member = yield* store.upsertMember("room", agent("reviewer"), "Reviewer", "follow");
    yield* store.addProposal({
      id: "proposal",
      roomId: "room",
      workerThreadId,
      memberId: member,
      memberName: "Reviewer",
      instruction: "Run the existing unit tests.",
    });
    const proposal = yield* store.getProposal("room", "proposal");
    assert.equal(proposal.state, "pending");
    assert.isNull(proposal.runId);
    const approval = {
      roomId: "room",
      proposalId: "proposal",
      workerThreadId,
      instruction: proposal.instruction,
      requestId: "decision",
      decision: "approve" as const,
    };
    assert.isTrue(proposalMatches(proposal, approval));
    assert.isFalse(proposalMatches(proposal, { ...approval, instruction: "Changed" }));
    assert.isFalse(
      proposalMatches(proposal, { ...approval, workerThreadId: ThreadId.make("other") }),
    );
    assert.isFalse(isCollaborationCommand({ ...approval, kind: "decide" }));
    yield* store.removeMember("room", member);
    const resolved: CollaborationProposal = yield* store.getProposal("room", "proposal");
    assert.equal(resolved.state, "cancelled");
    assert.isNull(resolved.runId);
  }).pipe(Effect.provide(layer)),
);

it.effect("tracks automatic instructions through delivery, restart recovery and failure", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* store.createRoom({ id: "room", title: "Discussion", projectId, workerThreadId });
    const member = yield* store.upsertMember("room", agent("planner"), "Planner", "follow");
    const proposal = {
      id: "proposal",
      roomId: "room",
      workerThreadId,
      memberId: member,
      memberName: "Planner",
      instruction: "Run the tests and fix the failure.",
    };
    yield* store.addProposal(proposal);
    assert.deepEqual(
      (yield* store.automaticProposals()).map((entry) => entry.id),
      ["proposal"],
    );

    yield* store.decide("proposal", "collaboration-auto:proposal", "approved", 1);
    assert.deepEqual(
      (yield* store.automaticProposals()).map((entry) => entry.id),
      ["proposal"],
    );
    yield* store.recordDecisionResult("proposal", "run-1", null);
    assert.isEmpty(yield* store.automaticProposals());

    yield* store.addProposal({ ...proposal, id: "failed" });
    yield* store.failProposal("failed", "Worker unavailable");
    assert.equal((yield* store.getProposal("room", "failed")).state, "failed");
    assert.equal((yield* store.getProposal("room", "failed")).detail, "Worker unavailable");
    assert.isEmpty(yield* store.automaticProposals());
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "streams only the provisional reply, then atomically replaces it with the durable message and attachment",
  () =>
    Effect.gen(function* () {
      const store = yield* CollaborationStore;
      yield* store.createRoom({ id: "room", title: "Discussion", projectId, workerThreadId });
      const memberId = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
      const author = { kind: "bot" as const, memberId, agent: agent("planner"), name: "Planner" };
      yield* store.addMessage({
        id: "input",
        roomId: "room",
        kind: "chat",
        text: "Review",
        author: { kind: "user", name: "You" },
        mentions: [memberId],
      });
      yield* store.enqueue("input", [memberId]);
      const delivery = yield* store.nextDelivery();
      if (!delivery) throw new Error("Missing delivery");
      yield* store.setDelivery(delivery.id, "sending");
      const updates = yield* Queue.unbounded<CollaborationRoomUpdate>();
      yield* store.watchRoom({ roomId: "room", live: true }).pipe(
        Stream.runForEach((update) => Queue.offer(updates, update)),
        Effect.forkScoped,
      );
      const first = yield* Queue.take(updates);
      assert.isFalse("kind" in first);
      const replyId = yield* store.identity("bot-reply", delivery.id);
      const live = { id: replyId, author, text: "Partial" };
      yield* store.setProgress(delivery.id, "room", live);
      assert.deepEqual(yield* Queue.take(updates), { kind: "progress", liveReplies: [live] });
      const liveWithApproval = {
        ...live,
        sessionId: "sess-live",
        approvals: [
          {
            id: "appr-1",
            kind: "exec" as const,
            title: "Run command",
            detail: "git status",
            command: "git status",
          },
        ],
      };
      yield* store.setProgress(delivery.id, "room", liveWithApproval);
      assert.deepEqual(yield* Queue.take(updates), {
        kind: "progress",
        liveReplies: [liveWithApproval],
      });
      assert.deepEqual((yield* store.snapshot({ roomId: "room", live: true })).liveReplies, [
        liveWithApproval,
      ]);
      assert.isUndefined((yield* store.snapshot({ roomId: "room" })).liveReplies);
      const final = {
        id: replyId,
        roomId: "room",
        author,
        kind: "chat" as const,
        text: "Partial and final",
        mentions: [],
        attachments: [
          {
            type: "file" as const,
            name: "report.pdf",
            reference: { kind: "artifact" as const, artifactId: "artifact-report" },
          },
        ],
      };
      yield* store.clearProgress(delivery.id);
      yield* store.addMessage(final);
      yield* store.setDelivery(delivery.id, "done");
      yield* store.recordSession(memberId, "agent:planner:t3:group:room", "session");
      yield* store.changed;
      const completed = yield* Queue.take(updates);
      if ("kind" in completed) throw new Error("Final update must be a snapshot");
      assert.deepEqual(completed.liveReplies, []);
      assert.equal(completed.messages.length, 2);
      assert.deepEqual(completed.messages[1]?.attachments, final.attachments);
      assert.equal(completed.messages[1]?.id, live.id);
      yield* store.setProgress(delivery.id, "room", { ...live, text: "stale" });
      assert.deepEqual((yield* store.snapshot({ roomId: "room", live: true })).liveReplies, []);
    }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("preserves room policy across reads and prevents unaddressed Bot-to-Bot loops", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* store.createRoom({ id: "room", title: "Policy", projectId: null, workerThreadId: null });
    const planner = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
    const reviewer = yield* store.upsertMember("room", agent("reviewer"), "Reviewer", "mention");
    {
      const old = yield* store.readRoom("room");
      assert.deepEqual(old.settings, defaultCollaborationSettings);
      assert.isEmpty(discussionRecipients(old, []));
    }
    yield* store.configure(
      "room",
      {
        ...defaultCollaborationSettings,
        purpose: "Research",
        context: "Cite sources",
        replies: { kind: "all" },
      },
      0,
    );
    const all = yield* store.readRoom("room");
    assert.deepEqual(discussionRecipients(all, []), [planner, reviewer]);
    assert.deepEqual(discussionRecipients(all, [reviewer]), [reviewer]);
    assert.isEmpty(discussionRecipients(all, [], planner));
    assert.isEmpty(collaborationRecipients(all, [], false));
    assert.propertyVal(
      yield* Effect.flip(store.configure("room", defaultCollaborationSettings, 0)),
      "reason",
      "conflict",
    );
    yield* store.configure(
      "room",
      { ...defaultCollaborationSettings, replies: { kind: "lead", agent: agent("reviewer") } },
      1,
    );
    assert.deepEqual(discussionRecipients(yield* store.readRoom("room"), []), [reviewer]);
    yield* store.updateMemberMode("room", reviewer, "paused");
    assert.isEmpty(discussionRecipients(yield* store.readRoom("room"), []));
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "turning off automatic dispatch keeps pending proposals manual across restart and re-enabling",
  () =>
    Effect.gen(function* () {
      const store = yield* CollaborationStore;
      yield* store.createRoom({ id: "room", title: "Dispatch", projectId, workerThreadId });
      const memberId = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
      const proposal = {
        id: "first",
        roomId: "room",
        workerThreadId,
        memberId,
        memberName: "Planner",
        instruction: "Run checks",
      };
      yield* store.addProposal(proposal);
      yield* store.configure("room", { ...defaultCollaborationSettings, autoDispatch: false }, 0);
      yield* store.addProposal({ ...proposal, id: "second", automatic: false });
      yield* store.configure("room", defaultCollaborationSettings, 1);
      assert.isEmpty(yield* store.automaticProposals());
      yield* store.decide("first", "reviewed", "approved", 1, "Run the focused checks");
      const [recover] = yield* store.automaticProposals();
      assert.equal(recover?.requestId, "reviewed");
      assert.equal(recover?.dispatchedInstruction, "Run the focused checks");
      yield* store.recordDecisionResult("first", "run", null);
      assert.isEmpty(yield* store.automaticProposals());
    }).pipe(Effect.provide(layer)),
);

it.effect("stop captures only the deliveries pending at the time of the request", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    yield* store.createRoom({ id: "room", title: "Stop", projectId: null, workerThreadId: null });
    const memberId = yield* store.upsertMember("room", agent("planner"), "Planner", "mention");
    const post = (id: string) =>
      store
        .addMessage({
          id,
          roomId: "room",
          author: { kind: "user", name: "You" },
          kind: "chat",
          text: id,
          mentions: [memberId],
        })
        .pipe(Effect.andThen(store.enqueue(id, [memberId])));
    yield* post("first");
    const running = yield* store.nextDelivery();
    if (!running) return assert.fail("missing delivery");
    yield* store.setDelivery(running.id, "sending");
    yield* post("queued-before-stop");
    yield* store.captureStop("stop-once", "room", undefined);
    yield* post("after-stop");
    assert.deepEqual(
      (yield* store.activeStopTargets("stop-once")).map((d) => d.id),
      [running.id],
    );
    yield* store.setDelivery(running.id, "cancelled");
    assert.isEmpty(yield* store.activeStopTargets("stop-once"));
    assert.equal((yield* store.nextDelivery())?.messageId, "after-stop");
  }).pipe(Effect.provide(layer)),
);

it.effect("promotes an attached room to a top-level project room and protects manual titles", () =>
  Effect.gen(function* () {
    const store = yield* CollaborationStore;
    const { created } = yield* store.createRoom({
      id: "worker-room",
      title: "Initial placeholder",
      projectId,
      workerThreadId,
      titleSource: null,
    });
    assert.isTrue(created);
    assert.equal(yield* store.findWorkerRoomId(workerThreadId), "worker-room");
    assert.isTrue(yield* store.titleEligible("worker-room"));

    // Auto-title succeeds while title_source is NULL, then locks against second auto overwrite.
    assert.isTrue(yield* store.renameRoom("worker-room", "Generated title", "auto", true));
    assert.equal((yield* store.readRoom("worker-room")).title, "Generated title");
    assert.isFalse(yield* store.titleEligible("worker-room"));
    assert.isFalse(yield* store.renameRoom("worker-room", "Stale auto", "auto", true));
    assert.equal((yield* store.readRoom("worker-room")).title, "Generated title");

    // Manual rename always wins.
    assert.isTrue(yield* store.renameRoom("worker-room", "My custom title", "manual"));
    assert.equal((yield* store.readRoom("worker-room")).title, "My custom title");

    // Promoting detaches worker_thread_id, cancels pending proposals, and exposes top-level sidebar metadata.
    const memberId = yield* store.upsertMember(
      "worker-room",
      agent("planner"),
      "Planner",
      "mention",
    );
    yield* store.addProposal({
      id: "prop-1",
      roomId: "worker-room",
      workerThreadId,
      memberId,
      memberName: "Planner",
      instruction: "Do work",
    });
    yield* store.promoteRoom("worker-room");
    const promoted = yield* store.readRoom("worker-room");
    assert.isNull(promoted.workerThreadId);
    assert.equal(promoted.projectId, projectId);
    assert.isDefined(promoted.sidebar);
    assert.isNull(yield* store.findWorkerRoomId(workerThreadId));
    assert.isTrue(yield* store.roomExists("worker-room"));
    assert.equal((yield* store.getProposal("worker-room", "prop-1"))?.state, "cancelled");
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "allows multiple Bots in the same room to claim deliveries concurrently and persists run activity",
  () =>
    Effect.gen(function* () {
      const store = yield* CollaborationStore;
      yield* store.createRoom({
        id: "multi",
        title: "Parallel room",
        projectId,
        workerThreadId: null,
      });
      const planner = yield* store.upsertMember("multi", agent("planner"), "Planner", "mention");
      const reviewer = yield* store.upsertMember("multi", agent("reviewer"), "Reviewer", "mention");
      yield* store.addMessage({
        id: "prompt",
        roomId: "multi",
        author: { kind: "user", name: "You" },
        kind: "chat",
        text: "@Planner @Reviewer collaborate",
        mentions: [planner, reviewer],
      });
      yield* store.enqueue("prompt", [planner, reviewer]);
      const first = yield* store.nextDelivery(undefined, [], []);
      assert.isNotNull(first);
      if (!first) return;
      const second = yield* store.nextDelivery(undefined, [], [first.memberId]);
      assert.isNotNull(second);
      if (!second) return;
      assert.equal(first.roomId, "multi");
      assert.equal(second.roomId, "multi");
      assert.notEqual(first.memberId, second.memberId);
      assert.isNull(yield* store.nextDelivery(undefined, [], [first.memberId, second.memberId]));

      const activity = [
        {
          id: "step-reasoning",
          at: 100,
          kind: "reasoning" as const,
          text: "Analyzing architecture",
        },
        {
          id: "step-tool",
          at: 200,
          kind: "tool" as const,
          title: "Read File",
          status: "completed" as const,
          text: "ok",
        },
      ];
      yield* store.addMessage({
        id: "planner-reply",
        roomId: "multi",
        author: { kind: "bot", memberId: planner, agent: agent("planner"), name: "Planner" },
        kind: "chat",
        text: "Here is the plan.",
        mentions: [],
        activity,
      });
      const saved = (yield* store.snapshot({ roomId: "multi" })).messages.find(
        (entry) => entry.id === "planner-reply",
      );
      assert.deepEqual(saved?.activity, activity);
    }).pipe(Effect.provide(layer)),
);

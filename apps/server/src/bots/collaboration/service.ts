import {
  CommandId,
  MessageId,
  CollaborationCommand as CollaborationCommandSchema,
  CollaborationWorkerPost as CollaborationWorkerPostSchema,
  type CollaborationAgentRef,
  type CollaborationCommand,
  type CollaborationDecision,
  type CollaborationError,
  type CollaborationDirectory,
  type CollaborationLiveReply,
  type CollaborationMemberMode,
  type CollaborationProposal,
  type CollaborationRoom,
  type CollaborationRoomInput,
  type CollaborationWorkerPost,
  type OpenClawError,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import { subagentResultForRun } from "@t3tools/provider-core/server/subagentProjection";
import { resolveCollaborationMentions } from "@t3tools/shared/collaborationMentions";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as Peer from "../../peer/PeerMcpClient.ts";
import * as PeerLinks from "../../peer/PeerLinks.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as Threads from "../../orchestration-v2/ThreadManagementService.ts";
import * as Settings from "../../serverSettings.ts";
import * as OpenClaw from "../openclaw/service.ts";
import * as BotStore from "../BotStore.ts";
import {
  CollaborationStore,
  collaborationFailure,
  toCollaborationError,
  type DeliveryRow,
} from "./store.ts";
import {
  RoomDeliveryInput,
  type RoomDeliveryResult,
  DiscussionPeerRoster,
  DiscussionResult,
  DiscussionPeerProgressResult,
  type DiscussionProgress,
} from "./gatewayProtocol.ts";
import { prepareRoomDelivery } from "./roomDelivery.ts";

const encodeCommand = Schema.encodeSync(Schema.fromJsonString(CollaborationCommandSchema));
const encodeWorkerPost = Schema.encodeSync(Schema.fromJsonString(CollaborationWorkerPostSchema));
const decodeDiscussion = Schema.decodeUnknownSync(Schema.fromJsonString(RoomDeliveryInput));
const agentKey = (agent: CollaborationAgentRef) =>
  JSON.stringify([agent.environmentId, agent.bindingId, agent.agentId]);

export function discussionRecipients(
  room: CollaborationRoom,
  mentions: readonly string[],
  authorMemberId?: string,
) {
  const selected = new Set(mentions);
  return room.members
    .filter((member) => member.mode !== "paused" && member.id !== authorMemberId)
    .filter((member) => selected.has(member.id))
    .map((member) => member.id);
}

export function proposalMatches(proposal: CollaborationProposal, decision: CollaborationDecision) {
  return (
    proposal.id === decision.proposalId &&
    proposal.roomId === decision.roomId &&
    proposal.workerThreadId === decision.workerThreadId &&
    proposal.instruction === decision.instruction
  );
}

const make = Effect.gen(function* () {
  const store = yield* CollaborationStore;
  const collaborationId = store.identity;
  const openClaw = yield* OpenClaw.OpenClawBots;
  const projection = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const threads = yield* Threads.ThreadManagementService;
  const events = yield* EventSink.EventSinkV2;
  const peer = yield* Peer.PeerMcpClient;
  const peerLinks = yield* PeerLinks.PeerLinks;
  const identity = yield* ServerEnvironment.ServerEnvironmentIdentity;
  const environmentId = yield* identity.getEnvironmentId;
  const botStore = yield* BotStore.BotStore;
  const settings = yield* Settings.ServerSettingsService;
  const lock = yield* Semaphore.make(1);
  const wake = yield* Queue.dropping<void>(1);
  const busyRooms = new Set<string>();
  const gate = botStore.requireEnabled.pipe(
    Effect.mapError(() => collaborationFailure("forbidden", "Enable Bots to use collaboration.")),
  );
  let channel: CollaborationDirectory["channel"] = {
    state: "offline",
    detail: "Connect an OpenClaw Gateway.",
  };
  const changed = store.changed.pipe(Effect.andThen(Queue.offer(wake, undefined)), Effect.asVoid);
  const updateChannel = openClaw.collaborationStatus().pipe(
    Effect.orElseSucceed(() => ({ state: "offline" as const, detail: "OpenClaw is unavailable." })),
    Effect.tap((value) =>
      Effect.sync(() => {
        channel = value;
      }),
    ),
  );
  const readDirectory = gate.pipe(
    Effect.andThen(
      Effect.gen(function* () {
        const rooms = yield* store.rooms();
        const links = yield* peerLinks.list.pipe(Effect.orElseSucceed(() => []));
        return {
          rooms,
          channel,
          linkedEnvironmentIds: links
            .filter((link) => link.status !== "expired" && link.access !== "read-only")
            .map((link) => link.environmentId),
        };
      }),
    ),
  );
  const room = (input: typeof CollaborationRoomInput.Type) =>
    store.watchRoom(input).pipe(Stream.mapEffect((update) => gate.pipe(Effect.as(update))));
  const activeRoom = Effect.fn("Collaboration.activeRoom")(function* (id: string) {
    const found = yield* store.readRoom(id);
    if (found.archived) return yield* collaborationFailure("conflict", "This chat is archived.");
    return found;
  });
  const worker = Effect.fn("Collaboration.worker")(function* (threadId: ThreadId) {
    const found = yield* projection.getThreadShell(threadId);
    if (!found || found.deletedAt || found.archivedAt)
      return yield* collaborationFailure("missing", "The linked Worker is not available.");
    return found;
  });
  const verifiedAgents = Effect.fn("Collaboration.verifiedAgents")(function* (
    agents: readonly CollaborationAgentRef[],
  ) {
    const unique = new Map<string, { agent: CollaborationAgentRef; name: string }>();
    const rosters = new Map<string, typeof DiscussionPeerRoster.Type>();
    for (const agent of agents) {
      let known = rosters.get(agent.environmentId);
      if (!known) {
        if (agent.environmentId === environmentId) {
          const local = Option.getOrUndefined(yield* Stream.runHead(openClaw.directory()));
          if (!local || local.state !== "ready" || !local.bindingId)
            return yield* collaborationFailure(
              "unavailable",
              "Connect the OpenClaw Gateway before inviting Bots.",
            );
          known = { bindingId: local.bindingId, agents: local.agents };
        } else {
          known = yield* peer
            .call({
              environmentId: agent.environmentId,
              tool: "t3_collaboration_peer_roster",
              arguments: {},
              limits: { runtimeMode: "approval-required", interactionMode: "default" },
              success: DiscussionPeerRoster,
            })
            .pipe(
              Effect.mapError(() =>
                collaborationFailure(
                  "forbidden",
                  "Link the remote T3 environment and authorize its collaboration Gateway before inviting Bots.",
                ),
              ),
            );
        }
        rosters.set(agent.environmentId, known);
      }
      if (agent.bindingId !== known.bindingId) {
        return yield* collaborationFailure(
          "forbidden",
          "The selected Bot is not on this environment's authorized Gateway.",
        );
      }
      const native = known.agents.find((entry) => entry.id === agent.agentId);
      if (!native)
        return yield* collaborationFailure(
          "missing",
          "The selected OpenClaw Agent no longer exists.",
        );
      unique.set(agentKey(agent), { agent, name: native.name });
    }
    return [...unique.values()];
  });
  const refreshWorker = Effect.fn("Collaboration.refreshWorker")(function* (
    threadId: ThreadId,
    runId?: RunId,
  ) {
    const linked = yield* store.linkedRooms(threadId);
    if (linked.length === 0) return;
    const shell = yield* projection.getThreadShell(threadId);
    if (!shell || shell.deletedAt || shell.archivedAt) return;
    const { runs } = yield* projection.getThreadRecords(threadId, ["runs"]);
    const run = runId
      ? runs.find((entry) => entry.id === runId)
      : runs.findLast((entry) => entry.status !== "queued");
    if (!run || !["completed", "failed", "interrupted", "cancelled"].includes(run.status)) return;
    let text = `Worker turn ${run.ordinal}: ${run.status}.`;
    if (run.status === "completed") {
      const settled = yield* threads.waitForThread({
        projectId: shell.projectId,
        threadId,
        runId: run.id,
        timeoutMs: 0,
        untilDelegatedWorkSettled: true,
      });
      if (settled.timedOut) return;
      const records = yield* projection.getThreadRecords(threadId, [
        "messages",
        "turnItems",
        "providerTurns",
      ]);
      const result = subagentResultForRun(records, settled.resultRun ?? run)
        .text.trim()
        .slice(0, 24_000);
      if (result) text += `\n\n${result}`;
    }
    yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          for (const link of linked) {
            const current = yield* store.readRoom(link.roomId);
            if (current.archived) continue;
            const id = yield* collaborationId("worker-result", current.id, run.id);
            yield* store.addMessage({
              id,
              roomId: current.id,
              author: { kind: "worker", threadId, name: shell.title },
              kind: "worker-result",
              text,
              mentions: [],
            });
            if (
              run.status === "interrupted" ||
              run.status === "cancelled" ||
              shell.latestRunStopRequested
            ) {
              yield* store.cancelWorkerDeliveries(current.id);
            }
          }
        }),
      ),
    );
    yield* changed;
  });

  const command = Effect.fn("Collaboration.command")(function* (input: CollaborationCommand) {
    yield* gate;
    const target = yield* lock.withPermit(
      Effect.gen(function* () {
        const signature = encodeCommand(input);
        const requestId = "requestId" in input ? input.requestId : undefined;
        if (requestId) {
          const previous = yield* store.ensureRequest(requestId, signature);
          if (previous) return { roomId: previous, refresh: null };
        }
        const agents = "agents" in input ? yield* verifiedAgents(input.agents) : [];
        const linkedWorker = input.kind === "attach" ? yield* worker(input.threadId) : null;
        if (
          input.kind === "create" &&
          input.projectId &&
          Option.isNone(yield* projects.get(input.projectId))
        ) {
          return yield* collaborationFailure("missing", "Project no longer exists.");
        }
        return yield* store.sql.withTransaction(
          Effect.gen(function* () {
            const roomId =
              input.kind === "create"
                ? yield* collaborationId("chat", environmentId, input.requestId)
                : input.kind === "attach"
                  ? yield* collaborationId("worker", environmentId, input.threadId)
                  : input.roomId;
            if (input.kind === "create") {
              yield* store.createRoom({
                id: roomId,
                title: input.title,
                projectId: input.projectId,
                workerThreadId: null,
              });
            } else if (input.kind === "attach" && linkedWorker) {
              yield* store.createRoom({
                id: roomId,
                title: linkedWorker.title.slice(0, 200),
                projectId: linkedWorker.projectId,
                workerThreadId: linkedWorker.id,
              });
            }
            const current =
              input.kind === "archive" ? yield* store.readRoom(roomId) : yield* activeRoom(roomId);
            let refresh: ThreadId | null = null;
            switch (input.kind) {
              case "create":
              case "attach":
              case "add": {
                const existing = new Set(current.members.map((m) => agentKey(m.agent)));
                if (new Set([...existing, ...agents.map((a) => agentKey(a.agent))]).size > 16)
                  return yield* collaborationFailure(
                    "invalid",
                    "A chat can contain at most 16 Bots.",
                  );
                const mode: CollaborationMemberMode = "mention";
                const invited: string[] = [];
                for (const entry of agents) {
                  const memberId = yield* store.upsertMember(roomId, entry.agent, entry.name, mode);
                  if (!existing.has(agentKey(entry.agent))) invited.push(memberId);
                }
                if (current.workerThreadId !== null && invited.length > 0) {
                  const shell = yield* worker(current.workerThreadId);
                  if (shell.activeRunId !== null || shell.latestRunId === null) {
                    const noticeId = yield* collaborationId(
                      "attach-notice",
                      roomId,
                      input.requestId,
                    );
                    yield* store.addMessage({
                      id: noticeId,
                      roomId,
                      author: { kind: "system", name: "T3" },
                      kind: "notice",
                      text: `You have joined the existing Worker “${shell.title}”. It is ${shell.activeRunId ? "currently running" : "idle"}. Future results will appear in this chat. Discuss and propose the next Worker instruction; T3 dispatches it automatically.`,
                      mentions: invited,
                    });
                  }
                }
                if (input.kind === "attach" && input.text) {
                  const withMembers = yield* store.readRoom(roomId);
                  const targets = new Set(agents.map((entry) => agentKey(entry.agent)));
                  const mentions = withMembers.members
                    .filter((member) => targets.has(agentKey(member.agent)))
                    .map((member) => member.id);
                  const messageId = yield* collaborationId(
                    "human-message",
                    roomId,
                    input.requestId,
                  );
                  if (
                    yield* store.addMessage({
                      id: messageId,
                      roomId,
                      author: { kind: "user", name: "You" },
                      kind: "chat",
                      text: input.text,
                      mentions,
                    })
                  ) {
                    yield* store.enqueue(messageId, discussionRecipients(withMembers, mentions));
                  }
                }
                yield* store.touchRoom(roomId);
                refresh = current.workerThreadId;
                break;
              }
              case "remove": {
                if (!current.members.some((m) => m.id === input.memberId))
                  return yield* collaborationFailure(
                    "missing",
                    "Bot no longer participates in this chat.",
                  );
                yield* store.removeMember(roomId, input.memberId);
                break;
              }
              case "mode": {
                if (!current.members.some((m) => m.id === input.memberId))
                  return yield* collaborationFailure(
                    "missing",
                    "Bot no longer participates in this chat.",
                  );
                yield* store.updateMemberMode(roomId, input.memberId, input.mode);
                break;
              }
              case "rename": {
                yield* store.sql`UPDATE collaboration_rooms SET title=${input.title},updated_at=${yield* Clock.currentTimeMillis} WHERE id=${roomId}`;
                break;
              }
              case "archive":
                yield* store.setArchived(roomId, input.archived);
                break;
              case "settle":
                yield* store.setSettled(roomId, input.settled);
                break;
              case "send": {
                if (input.mentions.some((id) => !current.members.some((m) => m.id === id)))
                  return yield* collaborationFailure(
                    "invalid",
                    "Mentioned Bot is not in this chat.",
                  );
                const id = yield* collaborationId("human-message", roomId, input.requestId);
                if (
                  yield* store.addMessage({
                    id,
                    roomId,
                    author: { kind: "user", name: "You" },
                    kind: "chat",
                    text: input.text,
                    mentions: [...new Set(input.mentions)],
                  })
                ) {
                  yield* store.enqueue(id, discussionRecipients(current, input.mentions));
                }
                break;
              }
            }
            if (requestId) yield* store.recordRequest(requestId, signature, roomId);
            return { roomId, refresh };
          }),
        );
      }),
    );
    yield* changed;
    if (target.refresh) yield* refreshWorker(target.refresh);
    return { roomId: target.roomId };
  });

  const readForWorker = Effect.fn("Collaboration.readForWorker")(function* (
    threadId: ThreadId,
    limit = 20,
  ) {
    yield* gate;
    yield* worker(threadId);
    const [linked] = yield* store.linkedRooms(threadId);
    return linked ? yield* store.snapshot({ roomId: linked.roomId, limit }) : null;
  });
  const postFromWorker = Effect.fn("Collaboration.postFromWorker")(function* (
    threadId: ThreadId,
    input: CollaborationWorkerPost,
  ) {
    yield* gate;
    const shell = yield* worker(threadId);
    const receipt = yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          const [link] = yield* store.linkedRooms(threadId);
          if (!link)
            return yield* collaborationFailure(
              "missing",
              "No collaboration chat is attached to this Worker.",
            );
          const current = yield* activeRoom(link.roomId);
          if (input.mentions.some((id) => !current.members.some((m) => m.id === id))) {
            return yield* collaborationFailure(
              "invalid",
              "Mentioned Bot is not attached to this Worker.",
            );
          }
          const requestId = yield* collaborationId("worker-post", threadId, input.requestId);
          const signature = encodeWorkerPost(input);
          const previous = yield* store.ensureRequest(requestId, signature);
          if (previous) return { roomId: previous };
          if (
            yield* store.addMessage({
              id: yield* collaborationId("worker-message", link.roomId, requestId),
              roomId: link.roomId,
              author: { kind: "worker", threadId, name: shell.title },
              kind: "chat",
              text: input.text,
              mentions: [...new Set(input.mentions)],
            })
          ) {
            yield* store.enqueue(
              yield* collaborationId("worker-message", link.roomId, requestId),
              discussionRecipients(current, input.mentions),
            );
          }
          yield* store.recordRequest(requestId, signature, link.roomId);
          return { roomId: link.roomId };
        }),
      ),
    );
    yield* changed;
    return receipt;
  });

  // Interactive and automatic decisions share exact target checks and idempotent Worker delivery.
  const decide = Effect.fn("Collaboration.decide")(function* (input: CollaborationDecision) {
    yield* gate;
    const admission = yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          const proposal = yield* store.getProposal(input.roomId, input.proposalId);
          if (!proposalMatches(proposal, input))
            return yield* collaborationFailure(
              "conflict",
              "The suggestion changed; review it again.",
            );
          const resumeAutomatic =
            proposal.state === "approved" &&
            proposal.runId === null &&
            proposal.requestId === input.requestId &&
            input.decision === "approve";
          if (proposal.state !== "pending" && !resumeAutomatic) {
            if (proposal.requestId === input.requestId) return { proposal, projectId: null };
            return yield* collaborationFailure(
              "conflict",
              "The suggestion has already been resolved.",
            );
          }
          const current = yield* activeRoom(input.roomId);
          if (
            current.workerThreadId !== input.workerThreadId ||
            !current.members.some((m) => m.id === proposal.memberId)
          ) {
            return yield* collaborationFailure(
              "conflict",
              "The Worker or suggesting Bot is no longer attached.",
            );
          }
          const target = input.decision === "approve" ? yield* worker(input.workerThreadId) : null;
          if (proposal.state === "pending") {
            yield* store.decide(
              proposal.id,
              input.requestId,
              input.decision === "approve" ? "approved" : "rejected",
              yield* Clock.currentTimeMillis,
            );
          }
          const resolved = yield* store.getProposal(input.roomId, input.proposalId);
          return { proposal: resolved, projectId: target?.projectId ?? null };
        }),
      ),
    );
    yield* store.changed;
    if (admission.projectId !== null && input.decision === "approve") {
      const result = yield* threads
        .sendToThread({
          projectId: admission.projectId,
          threadId: input.workerThreadId,
          commandId: CommandId.make(`collaboration-approval:${input.proposalId}`),
          messageId: MessageId.make(`collaboration-approval:${input.proposalId}`),
          text: input.instruction,
          attachments: [],
          mode: "queue",
          createdBy: "user",
          creationSource: "server",
        })
        .pipe(
          Effect.match({
            onFailure: (error) => ({ runId: null, detail: error.message }),
            onSuccess: (value) => ({ runId: value.run.id, detail: null }),
          }),
        );
      yield* store.recordDecisionResult(input.proposalId, result.runId, result.detail);
      yield* changed;
    }
    const { requestId: _, ...resolved } = yield* store.getProposal(input.roomId, input.proposalId);
    return { proposal: resolved };
  });

  const runAutomatically = Effect.fn("Collaboration.runAutomatically")(function* (
    proposal: CollaborationProposal,
  ) {
    yield* decide({
      roomId: proposal.roomId,
      requestId: `collaboration-auto:${proposal.id}`,
      proposalId: proposal.id,
      workerThreadId: proposal.workerThreadId,
      instruction: proposal.instruction,
      decision: "approve",
    }).pipe(
      Effect.catch((error) =>
        store
          .failProposal(proposal.id, toCollaborationError(error).message)
          .pipe(Effect.andThen(changed)),
      ),
    );
  });

  const processDelivery = Effect.fn("Collaboration.processDelivery")(function* (row: DeliveryRow) {
    yield* gate;
    const prepared = yield* lock.withPermit(
      Effect.gen(function* () {
        const current = yield* store.readRoom(row.roomId);
        const recipient = current.members.find((m) => m.id === row.memberId);
        if (!recipient || current.archived || recipient.mode === "paused") {
          yield* store.setDelivery(row.id, "cancelled");
          return null;
        }
        let discussion: RoomDeliveryInput;
        if (row.inputJson) {
          discussion = decodeDiscussion(row.inputJson);
        } else {
          const source = yield* store.getMessage(row.messageId);
          const history = (yield* store.snapshot({ roomId: current.id, limit: 24 })).messages;
          const project = current.projectId
            ? Option.getOrUndefined(yield* projects.get(current.projectId))
            : undefined;
          discussion = prepareRoomDelivery({
            deliveryId: row.id,
            room: current,
            recipient,
            source,
            history,
            environmentId,
            ...(project && { projectTitle: project.title }),
          });
          yield* store.setDeliveryInput(row.id, discussion);
        }
        yield* store.setDelivery(row.id, "sending");
        if (!(yield* store.deliveryIsSending(row.id))) return null;
        yield* store.setMemberState(recipient.id, "running");
        return { current, recipient, discussion };
      }),
    );
    if (!prepared) {
      yield* store.changed;
      return true;
    }
    yield* store.changed;
    const { current, recipient, discussion } = prepared;
    const local = recipient.agent.environmentId === environmentId;
    const invocation: Effect.Effect<RoomDeliveryResult, OpenClawError | CollaborationError> =
      discussion.policy === "agent-tools"
        ? local && current.workerThreadId === null
          ? openClaw
              .chatInRoom(recipient.agent.bindingId, discussion)
              .pipe(Effect.mapError(OpenClaw.toError))
          : Effect.fail(
              collaborationFailure(
                "forbidden",
                "Only local Bot chats can use the Agent's configured tools.",
              ),
            )
        : local
          ? openClaw
              .discuss(recipient.agent.bindingId, discussion)
              .pipe(Effect.mapError(OpenClaw.toError))
          : peer
              .call({
                environmentId: recipient.agent.environmentId,
                tool: "t3_collaboration_peer_discuss",
                arguments: { bindingId: recipient.agent.bindingId, discussion },
                limits: { runtimeMode: "approval-required", interactionMode: "default" },
                success: DiscussionResult,
              })
              .pipe(
                Effect.mapError(() =>
                  collaborationFailure(
                    "unavailable",
                    "The linked Gateway or collaboration permission is unavailable.",
                  ),
                ),
              );
    const messageId = yield* collaborationId("bot-reply", row.id);
    const author: CollaborationLiveReply["author"] = {
      kind: "bot",
      memberId: recipient.id,
      agent: recipient.agent,
      name: recipient.name,
    };
    const target = { deliveryId: row.id, roomId: current.id, agentId: recipient.agent.agentId };
    const progress: Effect.Effect<DiscussionProgress, CollaborationError> = local
      ? openClaw
          .discussionProgress(recipient.agent.bindingId, target)
          .pipe(Effect.mapError(toCollaborationError))
      : peer
          .call({
            environmentId: recipient.agent.environmentId,
            tool: "t3_collaboration_peer_progress",
            arguments: { bindingId: recipient.agent.bindingId, target },
            limits: { runtimeMode: "approval-required", interactionMode: "default" },
            success: DiscussionPeerProgressResult,
          })
          .pipe(
            Effect.map((receipt) => receipt.progress),
            Effect.mapError(toCollaborationError),
          );
    const observe = progress.pipe(
      Effect.flatMap((value) =>
        value &&
        value.deliveryId === target.deliveryId &&
        value.roomId === target.roomId &&
        value.agentId === target.agentId
          ? store.setProgress(row.id, current.id, { id: messageId, author, text: value.text })
          : Effect.void,
      ),
      Effect.repeat(Schedule.spaced(local ? "250 millis" : "750 millis")),
      // Hosts running an older channel still deliver final replies.
      Effect.catchCause(() => Effect.void),
    );
    const result = yield* Effect.scoped(
      Effect.gen(function* () {
        yield* observe.pipe(Effect.forkScoped);
        return yield* invocation;
      }),
    ).pipe(
      Effect.match({
        onFailure: (error) => ({ kind: "error" as const, error }),
        onSuccess: (value) => ({ kind: "ok" as const, value }),
      }),
    );
    yield* store.clearProgress(row.id);
    if (result.kind === "error") {
      const gatewayError = OpenClaw.toError(result.error);
      if (local && (gatewayError.reason === "disconnected" || gatewayError.reason === "pairing")) {
        channel = { state: "offline", detail: gatewayError.message };
        yield* lock.withPermit(
          Effect.gen(function* () {
            if (yield* store.deliveryIsSending(row.id))
              yield* store.setMemberState(recipient.id, "offline");
          }),
        );
        yield* store.changed;
        return false;
      }
      const detail =
        local && discussion.policy === "agent-tools" && gatewayError.reason === "unsupported"
          ? "Update and reload the T3 Collaboration channel plugin to use the Agent's tools in this chat."
          : local
            ? gatewayError.message
            : toCollaborationError(result.error).message;
      yield* lock.withPermit(
        store.sql.withTransaction(
          Effect.gen(function* () {
            if (!(yield* store.deliveryIsSending(row.id))) return;
            yield* store.setDelivery(row.id, "failed");
            yield* store.setMemberState(recipient.id, "unavailable");
            const updated = yield* store.readRoom(current.id);
            if (
              !updated.archived &&
              updated.members.some((m) => m.id === recipient.id && m.mode !== "paused")
            ) {
              yield* store.addMessage({
                id: yield* collaborationId("delivery-error", row.id),
                roomId: current.id,
                author: { kind: "system", name: "T3", severity: "error" },
                kind: "notice",
                text: `${recipient.name}: ${detail}`,
                mentions: [],
              });
            }
          }),
        ),
      );
      yield* store.changed;
      return true;
    }
    const automatic = yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          const updated = yield* store.readRoom(current.id);
          const still = updated.members.find((m) => m.id === recipient.id);
          if (
            !still ||
            still.mode === "paused" ||
            updated.archived ||
            !(yield* store.deliveryIsSending(row.id))
          ) {
            yield* store.setDelivery(row.id, "cancelled");
            return null;
          }
          const value = result.value;
          if (
            value.policy !== (discussion.policy ?? "text-only") ||
            value.agentId !== recipient.agent.agentId ||
            value.sessionKey !== `agent:${recipient.agent.agentId}:t3:group:${current.id}`
          ) {
            yield* store.setMemberState(recipient.id, "unavailable");
            yield* store.setDelivery(row.id, "failed");
            return null;
          }
          yield* store.recordSession(recipient.id, value.sessionKey, value.sessionId);
          if (value.error !== null) {
            yield* store.setMemberState(recipient.id, "unavailable");
            yield* store.setDelivery(row.id, "failed");
            yield* store.addMessage({
              id: yield* collaborationId("delivery-error", row.id),
              roomId: current.id,
              author: { kind: "system", name: "T3", severity: "error" },
              kind: "notice",
              text: `${recipient.name}: ${value.error}`,
              mentions: [],
            });
            return null;
          }
          if (value.text.trim() || value.attachments?.length) {
            const text = value.text.trim();
            const mentions = resolveCollaborationMentions(text, updated.members);
            const added = yield* store.addMessage({
              id: messageId,
              roomId: current.id,
              author,
              kind: "chat",
              text,
              mentions,
              ...(value.attachments?.length && { attachments: value.attachments }),
            });
            const recipients = discussionRecipients(updated, mentions, recipient.id);
            if (added && recipients.length > 0) {
              const budget = yield* store.botHandoffBudget(current.id);
              if (budget.canContinue) {
                yield* store.enqueue(messageId, recipients);
              } else {
                yield* store.addMessage({
                  id: yield* collaborationId(
                    "handoff-limit",
                    current.id,
                    String(budget.rootOrdinal),
                  ),
                  roomId: current.id,
                  author: { kind: "system", name: "T3" },
                  kind: "notice",
                  text: "Automatic Bot handoffs paused. Mention a Bot to continue.",
                  mentions: [],
                });
              }
            }
          }
          let proposal: CollaborationProposal | null = null;
          if (updated.workerThreadId && value.proposal?.trim()) {
            const id = yield* collaborationId("proposal", row.id);
            yield* store.addProposal({
              id,
              roomId: current.id,
              workerThreadId: updated.workerThreadId,
              memberId: recipient.id,
              memberName: recipient.name,
              instruction: value.proposal.trim(),
            });
            proposal = yield* store.getProposal(current.id, id);
          }
          yield* store.setDelivery(row.id, "done");
          return proposal;
        }),
      ),
    );
    yield* store.changed;
    if (automatic) yield* runAutomatically(automatic);
    return true;
  });
  const drain = Effect.gen(function* () {
    yield* gate;
    if (channel.state !== "ready") yield* updateChannel;
    // Preserve one ordered stream per chat without making unrelated rooms wait for a model turn.
    while (busyRooms.size < 4) {
      const row = yield* store.nextDelivery(channel.state === "ready" ? undefined : environmentId, [
        ...busyRooms,
      ]);
      if (!row) return;
      busyRooms.add(row.roomId);
      yield* processDelivery(row).pipe(
        Effect.ensuring(store.clearProgress(row.id).pipe(Effect.andThen(store.changed))),
        Effect.ensuring(
          Effect.sync(() => {
            busyRooms.delete(row.roomId);
          }),
        ),
        Effect.tap(() => Queue.offer(wake, undefined)),
        Effect.catchCause((cause) => Effect.logDebug("Collaboration delivery deferred", cause)),
        Effect.forkScoped,
      );
    }
  });
  yield* Effect.forever(
    Queue.take(wake).pipe(
      Effect.andThen(drain),
      Effect.catchCause((cause) => Effect.logDebug("Collaboration delivery deferred", cause)),
    ),
  ).pipe(Effect.forkScoped);
  yield* Stream.merge(
    openClaw.collaborationChanges(),
    settings.streamChanges.pipe(
      Stream.map((value) => value.botsEnabled),
      Stream.changes,
      Stream.map(() => undefined),
    ),
  ).pipe(
    Stream.runForEach(() => updateChannel.pipe(Effect.andThen(changed))),
    Effect.catchCause((cause) => Effect.logDebug("Collaboration directory unavailable", cause)),
    Effect.forkScoped,
  );
  const sequence = yield* events.latestSequence();
  yield* events.stream({ afterSequence: sequence }).pipe(
    Stream.filter(
      ({ event }) =>
        (event.type === "run.updated" &&
          ["completed", "failed", "cancelled", "interrupted"].includes(event.payload.status)) ||
        event.type === "checkpoint.captured" ||
        event.type === "subagent.updated",
    ),
    Stream.runForEach(({ event }) =>
      event.threadId
        ? refreshWorker(
            event.threadId,
            event.type === "run.updated" ? event.payload.id : undefined,
          ).pipe(
            Effect.catchCause((cause) =>
              Effect.logDebug("Collaboration worker refresh deferred", cause),
            ),
          )
        : Effect.void,
    ),
    Effect.catchCause((cause) => Effect.logDebug("Collaboration worker events unavailable", cause)),
    Effect.forkScoped,
  );
  yield* Effect.gen(function* () {
    for (const proposal of yield* store.automaticProposals()) yield* runAutomatically(proposal);
    for (const entry of yield* store.linkedRooms()) yield* refreshWorker(entry.threadId);
    yield* changed;
  }).pipe(
    Effect.catchCause((cause) => Effect.logDebug("Collaboration startup recovery deferred", cause)),
    Effect.forkScoped,
  );
  return {
    directory: () => store.watch(readDirectory).pipe(Stream.mapError(toCollaborationError)),
    room: (input: typeof CollaborationRoomInput.Type) =>
      room(input).pipe(Stream.mapError(toCollaborationError)),
    command: (input: CollaborationCommand) =>
      command(input).pipe(Effect.mapError(toCollaborationError)),
    decide: (input: CollaborationDecision) =>
      decide(input).pipe(Effect.mapError(toCollaborationError)),
    readForWorker: (threadId: ThreadId, limit?: number) =>
      readForWorker(threadId, limit).pipe(Effect.mapError(toCollaborationError)),
    postFromWorker: (threadId: ThreadId, input: CollaborationWorkerPost) =>
      postFromWorker(threadId, input).pipe(Effect.mapError(toCollaborationError)),
  };
});
export class CollaborationService extends Context.Service<
  CollaborationService,
  Effect.Success<typeof make>
>()("t3/bots/collaboration/service/CollaborationService") {}
export const layer = Layer.effect(CollaborationService, make);

import * as HostProcess from "@renaissancemind/shared/HostProcess";
import {
  CommandId,
  collaborationRecipients,
  defaultCollaborationSettings,
  OpenClawNotifyReceipt,
  orchestrationV2RunWorkStartedAt,
  type CollaborationSettings,
  type ChatAttachment,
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
  type EnvironmentId,
  type OpenClawError,
  type OpenClawNotificationStatus,
  type OpenClawVisibleSession,
  type OrchestrationV2RuntimeRequest,
  type RunId,
  type ThreadId,
} from "@renaissancemind/contracts";
import { subagentResultForRun } from "@renaissancemind/provider-core/server/subagentProjection";
import { resolveCollaborationMentions } from "@renaissancemind/shared/collaborationMentions";
import * as ServerConfig from "../../config.ts";
import type * as FileSystem from "effect/FileSystem";
import type { DocumentText } from "../../provider/DocumentText.ts";
import {
  claimOpenClawAttachments,
  resolveOpenClawAttachments,
} from "../openclaw/attachmentInputs.ts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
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
import {
  CollaborationStore,
  collaborationFailure,
  toCollaborationError,
  type DeliveryRow,
} from "./store.ts";
import {
  RoomDeliveryInput,
  RoomDeliveryResult,
  DiscussionPeerRoster,
  DiscussionPeerProgressResult,
  DiscussionStopReceipt,
  ROOM_UPLOAD_CONTENT_LIMIT,
  type DiscussionProgress,
} from "./gatewayProtocol.ts";
import { prepareRoomDelivery, type WorkerBriefing } from "./roomDelivery.ts";
import { formatBotTitleContext, makeBotTitleGenerator } from "../botTitleGeneration.ts";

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
  return collaborationRecipients(room, mentions, authorMemberId === undefined, authorMemberId);
}

export function workerSupervisionRecipients(
  room: CollaborationRoom,
  mentions: readonly string[],
  proposalMemberId?: string | null,
) {
  if (mentions.length > 0) {
    return collaborationRecipients(room, mentions, true);
  }
  const selected = [...collaborationRecipients(room, [], true)];
  if (
    proposalMemberId &&
    !selected.includes(proposalMemberId) &&
    room.members.some((member) => member.id === proposalMemberId && member.mode !== "paused")
  ) {
    selected.unshift(proposalMemberId);
  }
  if (selected.length > 0) return selected;
  const active = room.members.filter(
    (member) => member.mode !== "paused" && member.mode !== "silent",
  );
  return active.length === 1 ? [active[0]!.id] : [];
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
  const hostLabel = yield* HostProcess.Hostname;
  const config = yield* ServerConfig.ServerConfig;
  const attachmentDeps = yield* Effect.context<
    ServerConfig.ServerConfig | DocumentText | FileSystem.FileSystem
  >();
  const settings = yield* Settings.ServerSettingsService;
  const serviceScope = yield* Effect.scope;
  const titleGenerator = yield* makeBotTitleGenerator;
  const titlingRooms = new Set<string>();
  const lock = yield* Semaphore.make(1);
  const wake = yield* Queue.dropping<void>(1);
  const busyRooms = new Set<string>();
  const busyMembers = new Set<string>();
  const autoOriginCounts = new Map<ThreadId, number>();
  const gate = settings.getSettings.pipe(
    Effect.mapError(() => collaborationFailure("forbidden", "Enable Bots to use collaboration.")),
    Effect.flatMap((s) =>
      s.botsEnabled
        ? Effect.void
        : Effect.fail(collaborationFailure("forbidden", "Enable Bots to use collaboration.")),
    ),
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
        // Read stored unexpired peer links locally without network-probing offline peers.
        const unexpired = yield* peerLinks.names.pipe(Effect.orElseSucceed(() => []));
        const storedLinks = yield* Effect.forEach(
          unexpired,
          (entry) => peerLinks.get(entry.environmentId).pipe(Effect.orElseSucceed(Option.none)),
          { concurrency: "unbounded" },
        );
        return {
          rooms,
          roomControls: true,
          channel,
          linkedEnvironmentIds: storedLinks.flatMap((link) =>
            Option.isSome(link) && link.value.access !== "read-only"
              ? [link.value.environmentId]
              : [],
          ),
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
              tool: "bottega_collaboration_peer_roster",
              arguments: {},
              limits: { runtimeMode: "approval-required", interactionMode: "default" },
              success: DiscussionPeerRoster,
            })
            .pipe(
              Effect.mapError(() =>
                collaborationFailure(
                  "forbidden",
                  "Link the remote Bottega environment and authorize its collaboration Gateway before inviting Bots.",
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
  const buildWorkerBriefing = Effect.fn("Collaboration.buildWorkerBriefing")(function* (
    threadId: ThreadId,
  ): Effect.fn.Return<WorkerBriefing | undefined> {
    const shell = yield* projection.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));
    if (!shell || shell.deletedAt || shell.archivedAt) return undefined;
    const [project, records] = yield* Effect.all([
      projects.get(shell.projectId).pipe(Effect.orElseSucceed(Option.none)),
      projection
        .getThreadRecords(threadId, ["runs", "messages", "turnItems", "providerTurns"])
        .pipe(Effect.orElseSucceed(() => null)),
    ]);
    const latestRun = records?.runs.findLast((entry) => entry.status !== "queued");
    const status = shell.pendingRuntimeRequest
      ? "waiting_for_user_input"
      : shell.activeRunId
        ? "running"
        : (latestRun?.status ?? "idle");
    const initialGoal =
      records?.messages
        .find((entry) => entry.role === "user" && !entry.notification && entry.text.trim())
        ?.text.trim()
        .slice(0, 600) ?? null;
    let latestSummary: string | null = null;
    if (records && latestRun) {
      const extracted = subagentResultForRun(records, latestRun).text.trim();
      if (extracted) {
        latestSummary = extracted.slice(0, 1200);
      } else if (latestRun.status === "failed") {
        const failure = records.turnItems.findLast(
          (item) => item.runId === latestRun.id && item.type === "error",
        );
        if (failure && failure.type === "error") {
          latestSummary = failure.failure.message.slice(0, 1200);
        }
      }
    }
    const workspacePath =
      shell.worktreePath ?? (Option.isSome(project) ? project.value.workspaceRoot : null);
    const pendingInput = shell.pendingRuntimeRequest
      ? `${shell.pendingRuntimeRequest.kind} (${shell.pendingRuntimeRequest.id})`
      : null;
    return {
      threadId,
      title: shell.title,
      status,
      workspacePath,
      branch: shell.branch,
      initialGoal,
      latestSummary,
      pendingInput,
    };
  });

  const dispatchOriginLifecycle = Effect.fn("Collaboration.dispatchOriginLifecycle")(function* (
    threadId: ThreadId,
    threadTitle: string,
    status: OpenClawNotificationStatus,
    message: string,
    sinceMs: number,
    requestId: string,
  ) {
    yield* gate;
    const origin = yield* openClaw.getThreadOrigin(threadId);
    if (!origin) return;
    if (yield* openClaw.hasThreadNotificationSince(threadId, sinceMs)) return;
    const count = autoOriginCounts.get(threadId) ?? 0;
    if (count >= 6) return;
    autoOriginCounts.set(threadId, count + 1);
    if (!origin.environmentId || origin.environmentId === environmentId) {
      yield* openClaw
        .notifySession({
          sourceThreadId: threadId,
          status,
          message,
          agentId: origin.agentId,
          sessionKey: origin.sessionKey,
          requestId,
        })
        .pipe(Effect.ignore);
      return;
    }
    yield* peer
      .call({
        environmentId: origin.environmentId,
        tool: "bottega_openclaw_peer_notify",
        arguments: {
          message,
          status,
          agentId: origin.agentId,
          sessionKey: origin.sessionKey,
          requestId,
        },
        limits: { runtimeMode: "full-access", interactionMode: "default" },
        sender: { environmentId, threadId, title: threadTitle },
        success: OpenClawNotifyReceipt,
      })
      .pipe(Effect.ignore);
  });

  const refreshWorker = Effect.fn("Collaboration.refreshWorker")(function* (
    threadId: ThreadId,
    runId?: RunId,
  ) {
    const linked = yield* store.linkedRooms(threadId);
    const shell = yield* projection.getThreadShell(threadId);
    if (!shell || shell.deletedAt || shell.archivedAt) return;
    const { runs } = yield* projection.getThreadRecords(threadId, ["runs"]);
    const run = runId
      ? runs.find((entry) => entry.id === runId)
      : runs.findLast((entry) => entry.status !== "queued");
    if (!run || !["completed", "failed", "interrupted", "cancelled"].includes(run.status)) return;
    const runStartedAtMs = DateTime.toEpochMillis(orchestrationV2RunWorkStartedAt(run));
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
    } else if (run.status === "failed") {
      const records = yield* projection.getThreadRecords(threadId, [
        "messages",
        "turnItems",
        "providerTurns",
      ]);
      const failureItem = records.turnItems.findLast(
        (item) => item.runId === run.id && item.type === "error",
      );
      const detail =
        failureItem && failureItem.type === "error"
          ? failureItem.failure.message.trim()
          : subagentResultForRun(records, run).text.trim();
      if (detail) text += `\n\n${detail.slice(0, 12_000)}`;
    }
    if (linked.length === 0) {
      if (
        (run.status === "completed" || run.status === "failed") &&
        !shell.latestRunStopRequested
      ) {
        yield* dispatchOriginLifecycle(
          threadId,
          shell.title,
          run.status === "completed" ? "completed" : "failed",
          text,
          runStartedAtMs,
          `auto-lifecycle:${run.id}:${run.status}`,
        ).pipe(Effect.ignore);
      }
      return;
    }
    yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          for (const link of linked) {
            const current = yield* store.readRoom(link.roomId);
            if (current.archived) continue;
            const id = yield* collaborationId("worker-result", current.id, run.id);
            const added = yield* store.addMessage({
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
            } else if (added && (run.status === "completed" || run.status === "failed")) {
              const alreadyReported =
                runStartedAtMs > 0
                  ? yield* store.hasRecentWorkerReport(current.id, threadId, runStartedAtMs, id)
                  : false;
              if (!alreadyReported) {
                const proposalAuthor = yield* store.proposalAuthorForRun(current.id, run.id);
                const recipients = workerSupervisionRecipients(current, [], proposalAuthor);
                if (recipients.length > 0) {
                  const budget = yield* store.workerSupervisionBudget(current.id);
                  if (budget.canContinue) {
                    yield* store.enqueue(id, recipients);
                  }
                }
              }
            }
          }
        }),
      ),
    );
    yield* changed;
  });

  const notifyWorkerBlocked = Effect.fn("Collaboration.notifyWorkerBlocked")(function* (
    threadId: ThreadId,
    request: OrchestrationV2RuntimeRequest,
  ) {
    if (request.status !== "pending") return;
    const shell = yield* projection.getThreadShell(threadId);
    if (!shell || shell.deletedAt || shell.archivedAt) return;
    const linked = yield* store.linkedRooms(threadId);
    const createdAtMs = DateTime.toEpochMillis(request.createdAt);
    const text = `Worker is waiting for user action (${request.kind}).`;
    if (linked.length === 0) {
      yield* dispatchOriginLifecycle(
        threadId,
        shell.title,
        "needs_user",
        text,
        createdAtMs,
        `auto-request:${request.id}`,
      ).pipe(Effect.ignore);
      return;
    }
    yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          for (const link of linked) {
            const current = yield* store.readRoom(link.roomId);
            if (current.archived) continue;
            const id = yield* collaborationId("worker-blocked", current.id, request.id);
            const added = yield* store.addMessage({
              id,
              roomId: current.id,
              author: { kind: "worker", threadId, name: shell.title },
              kind: "worker-result",
              text,
              mentions: [],
            });
            if (added) {
              const proposalAuthor = shell.activeRunId
                ? yield* store.proposalAuthorForRun(current.id, shell.activeRunId)
                : null;
              const recipients = workerSupervisionRecipients(current, [], proposalAuthor);
              if (
                recipients.length > 0 &&
                (yield* store.workerSupervisionBudget(current.id)).canContinue
              ) {
                yield* store.enqueue(id, recipients);
              }
            }
          }
        }),
      ),
    );
    yield* changed;
  });

  const claimUploads = Effect.fn("Collaboration.claimUploads")(function* (
    roomId: string,
    requestId: string,
    files: readonly ChatAttachment[],
    destinations: readonly CollaborationAgentRef[],
  ) {
    if (!files.length) return [];
    if (files.some((file) => file.type !== "image" && file.type !== "file"))
      return yield* collaborationFailure(
        "invalid",
        "This attachment type is not supported in a room.",
      );
    if (
      files.reduce((sum, file) => sum + Math.ceil(file.sizeBytes / 3) * 4, 0) >
      ROOM_UPLOAD_CONTENT_LIMIT
    )
      return yield* collaborationFailure(
        "invalid",
        "These attachments exceed the OpenClaw Gateway message size limit.",
      );
    for (const host of new Set(destinations.map((agent) => agent.environmentId))) {
      const capability =
        host === environmentId
          ? yield* updateChannel
          : yield* peer.call({
              environmentId: host,
              tool: "bottega_collaboration_peer_roster",
              arguments: {},
              limits: { runtimeMode: "approval-required", interactionMode: "default" },
              success: DiscussionPeerRoster,
            });
      if (!("uploads" in capability) || capability.uploads !== true)
        return yield* collaborationFailure(
          "unavailable",
          "Update the destination's Bottega Collaboration channel to send attachments.",
        );
    }
    return yield* claimOpenClawAttachments(roomId, requestId, files).pipe(
      Effect.provide(attachmentDeps),
      Effect.mapError(() =>
        collaborationFailure("invalid", "This attachment is unavailable for delivery to the room."),
      ),
    );
  });
  const stop = Effect.fn("Collaboration.stop")(function* (
    input: Extract<CollaborationCommand, { kind: "stop" }>,
  ) {
    const signature = encodeCommand(input);
    const targets = yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          if (!(yield* store.ensureRequest(input.requestId, signature))) {
            const room = yield* activeRoom(input.roomId);
            if (input.memberId && !room.members.some((member) => member.id === input.memberId))
              return yield* collaborationFailure("missing", "The Bot is no longer in this room.");
            const queued = yield* store.captureStop(input.requestId, room.id, input.memberId);
            if (queued)
              yield* store.addMessage({
                id: yield* collaborationId("stopped-queue", input.requestId),
                roomId: room.id,
                author: { kind: "system", name: "Bottega" },
                kind: "notice",
                text: `Cancelled queued replies: ${queued}`,
                mentions: [],
              });
            yield* store.recordRequest(input.requestId, signature, room.id);
          }
          return yield* store.activeStopTargets(input.requestId);
        }),
      ),
    );
    yield* store.changed;
    for (const target of targets) {
      const ref = { deliveryId: target.id, roomId: input.roomId, agentId: target.agentId };
      const result =
        target.environmentId === environmentId
          ? yield* openClaw.stopDiscussion(target.bindingId, ref)
          : yield* peer.call({
              environmentId: target.environmentId,
              tool: "bottega_collaboration_peer_stop",
              arguments: { bindingId: target.bindingId, target: ref },
              limits: { runtimeMode: "approval-required", interactionMode: "default" },
              success: DiscussionStopReceipt,
            });
      if (!result.stopped && (yield* store.deliveryIsSending(target.id)))
        return yield* collaborationFailure(
          "conflict",
          "The Gateway could not confirm stopping this run. Refresh the room and try again.",
        );
      if (result.stopped)
        yield* lock.withPermit(
          store.sql.withTransaction(
            store.finishStopped({
              id: target.id,
              roomId: input.roomId,
              memberId: target.memberId,
              name: target.name,
              agent: {
                environmentId: target.environmentId,
                bindingId: target.bindingId,
                agentId: target.agentId,
              },
              text: result.text,
            }),
          ),
        );
    }
    yield* changed;
    return { roomId: input.roomId };
  });
  const settingsForMembers = Effect.fn("Collaboration.settingsForMembers")(function* (
    room: CollaborationRoom,
    draft: CollaborationSettings,
    expectedVersion: number,
  ) {
    const routing = draft.replies;
    if (
      routing.kind === "lead" &&
      !room.members.some((member) => agentKey(member.agent) === agentKey(routing.agent))
    )
      return yield* collaborationFailure("invalid", "Choose a lead Bot from this room.");
    yield* store.configure(
      room.id,
      { ...draft, purpose: draft.purpose.trim(), context: draft.context.trim() },
      expectedVersion,
    );
  });
  const scheduleRoomAutoTitle = (input: {
    readonly roomId: string;
    readonly message: string;
    readonly attachments: readonly ChatAttachment[];
    readonly projectId: CollaborationRoom["projectId"];
  }) => {
    if (!titleGenerator.available || titlingRooms.has(input.roomId)) return Effect.void;
    titlingRooms.add(input.roomId);
    return titleGenerator
      .generate({
        message: input.message,
        attachments: input.attachments,
        projectId: input.projectId,
        retry: true,
      })
      .pipe(
        Effect.flatMap((title) =>
          title
            ? store
                .renameRoom(input.roomId, title, "auto", true)
                .pipe(Effect.flatMap((updated) => (updated ? store.changed : Effect.void)))
            : Effect.void,
        ),
        Effect.catchCause((cause) =>
          Effect.logDebug("Collaboration room title generation skipped", cause),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            titlingRooms.delete(input.roomId);
          }),
        ),
        Effect.forkIn(serviceScope),
        Effect.asVoid,
      );
  };
  const regenerateRoomTitle = Effect.fn("Collaboration.regenerateTitle")(function* (
    roomId: string,
  ) {
    const snapshot = yield* store.snapshot({ roomId, limit: 30 });
    if (snapshot.room.archived)
      return yield* collaborationFailure("conflict", "Restore this chat before making changes.");
    const context = formatBotTitleContext(
      snapshot.messages.flatMap((entry) =>
        entry.kind === "chat" && (entry.author.kind === "user" || entry.author.kind === "bot")
          ? [
              {
                role: entry.author.kind === "user" ? ("user" as const) : ("assistant" as const),
                text: entry.text,
              },
            ]
          : [],
      ),
    );
    const uploads = snapshot.messages.flatMap((entry) => entry.uploads ?? []).slice(0, 6);
    if (!context && uploads.length === 0)
      return yield* collaborationFailure("invalid", "This chat has no messages to title yet.");
    const nextTitle = yield* titleGenerator
      .generate({
        message: context,
        attachments: uploads,
        projectId: snapshot.room.projectId,
        previousTitle: snapshot.room.title,
      })
      .pipe(
        Effect.mapError(() =>
          collaborationFailure("unavailable", "Could not generate a title for this chat."),
        ),
      );
    if (nextTitle) {
      yield* store.renameRoom(roomId, nextTitle, "auto");
      yield* store.changed;
    }
    return { roomId };
  });
  const command = Effect.fn("Collaboration.command")(function* (input: CollaborationCommand) {
    yield* gate;
    if (input.kind === "stop") return yield* stop(input);
    if (input.kind === "regenerateTitle") return yield* regenerateRoomTitle(input.roomId);
    const target = yield* lock.withPermit(
      Effect.gen(function* () {
        const signature = encodeCommand(input);
        const requestId = "requestId" in input ? input.requestId : undefined;
        if (requestId) {
          const previous = yield* store.ensureRequest(requestId, signature);
          if (previous) return { roomId: previous, refresh: null, autoTitle: null };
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
        let roomId: string;
        if (input.kind === "create") {
          roomId = yield* collaborationId("chat", environmentId, input.requestId);
        } else if (input.kind === "attach") {
          const existingWorkerRoom = yield* store.findWorkerRoomId(input.threadId);
          if (existingWorkerRoom) {
            roomId = existingWorkerRoom;
          } else {
            const defaultWorkerRoom = yield* collaborationId(
              "worker",
              environmentId,
              input.threadId,
            );
            roomId = (yield* store.roomExists(defaultWorkerRoom))
              ? yield* collaborationId("worker", environmentId, input.threadId, input.requestId)
              : defaultWorkerRoom;
          }
        } else {
          roomId = input.roomId;
        }
        let uploads: readonly ChatAttachment[] = [];
        if ((input.kind === "attach" || input.kind === "send") && input.attachments?.length) {
          const current = input.kind === "send" ? yield* activeRoom(roomId) : null;
          if (
            current &&
            input.kind === "send" &&
            input.expectedSettingsVersion !== undefined &&
            current.settingsVersion !== input.expectedSettingsVersion
          )
            return yield* collaborationFailure(
              "conflict",
              "Room reply settings changed. Review the recipients and send again.",
            );
          const participants =
            current && input.kind === "send"
              ? collaborationRecipients(
                  current,
                  input.mentions,
                  input.expectedSettingsVersion !== undefined,
                )
              : [];
          uploads = yield* claimUploads(
            roomId,
            input.requestId,
            input.attachments,
            current
              ? current.members.filter((m) => participants.includes(m.id)).map((m) => m.agent)
              : agents.map((m) => m.agent),
          );
        }
        return yield* store.sql.withTransaction(
          Effect.gen(function* () {
            let newlyCreated = false;
            if (input.kind === "create") {
              newlyCreated = (yield* store.createRoom({
                id: roomId,
                title: input.title,
                projectId: input.projectId,
                workerThreadId: null,
                titleSource: input.autoTitle ? null : "manual",
              })).created;
            } else if (input.kind === "attach" && linkedWorker) {
              newlyCreated = (yield* store.createRoom({
                id: roomId,
                title: linkedWorker.title.slice(0, 200),
                projectId: linkedWorker.projectId,
                workerThreadId: linkedWorker.id,
                titleSource: null,
              })).created;
            }
            const current =
              input.kind === "archive" ? yield* store.readRoom(roomId) : yield* activeRoom(roomId);
            let refresh: ThreadId | null = null;
            let autoTitle: {
              readonly roomId: string;
              readonly message: string;
              readonly attachments: readonly ChatAttachment[];
              readonly projectId: CollaborationRoom["projectId"];
            } | null = null;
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
                if (input.kind === "create" && input.settings) {
                  yield* settingsForMembers(yield* store.readRoom(roomId), input.settings, 0);
                } else if (input.kind === "attach" && newlyCreated && agents.length === 1) {
                  yield* settingsForMembers(
                    yield* store.readRoom(roomId),
                    { ...defaultCollaborationSettings, replies: { kind: "all" } },
                    0,
                  );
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
                      author: { kind: "system", name: "Bottega" },
                      kind: "notice",
                      text: `You have joined the existing Worker “${shell.title}”. It is ${shell.activeRunId ? "currently running" : "idle"}. Future results and proposed Worker instructions appear in this room.`,
                      mentions: invited,
                    });
                  }
                }
                if (input.kind === "attach" && (input.text || input.attachments?.length)) {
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
                      text: input.text ?? "",
                      ...(uploads.length && { uploads }),
                      mentions,
                    })
                  ) {
                    yield* store.enqueue(messageId, discussionRecipients(withMembers, mentions));
                    if (yield* store.titleEligible(roomId)) {
                      autoTitle = {
                        roomId,
                        message: input.text ?? "",
                        attachments: uploads,
                        projectId: withMembers.projectId,
                      };
                    }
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
                const removed = current.members.find((m) => m.id === input.memberId);
                const settings = current.settings;
                if (
                  settings?.replies.kind === "lead" &&
                  removed &&
                  agentKey(settings.replies.agent) === agentKey(removed.agent)
                ) {
                  yield* store.configure(
                    roomId,
                    { ...settings, replies: { kind: "mentions" } },
                    current.settingsVersion ?? 0,
                  );
                }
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
              case "configure":
                yield* settingsForMembers(current, input.settings, input.expectedVersion);
                break;
              case "rename": {
                yield* store.renameRoom(roomId, input.title, "manual");
                break;
              }
              case "promote": {
                yield* store.promoteRoom(roomId);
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
                if (!input.text.trim() && !input.attachments?.length)
                  return yield* collaborationFailure(
                    "invalid",
                    "Type a message or add an attachment.",
                  );
                if (input.replyToId && (yield* store.getMessage(input.replyToId)).roomId !== roomId)
                  return yield* collaborationFailure(
                    "invalid",
                    "The quoted message is not in this room.",
                  );
                if (
                  input.expectedSettingsVersion !== undefined &&
                  input.expectedSettingsVersion !== current.settingsVersion
                )
                  return yield* collaborationFailure(
                    "conflict",
                    "Room reply settings changed. Review the recipients and send again.",
                  );
                const recipients = collaborationRecipients(
                  current,
                  input.mentions,
                  input.expectedSettingsVersion !== undefined,
                );
                const id = yield* collaborationId("human-message", roomId, input.requestId);
                if (
                  yield* store.addMessage({
                    id,
                    roomId,
                    author: { kind: "user", name: "You" },
                    kind: "chat",
                    text: input.text,
                    mentions: recipients,
                    ...(uploads.length && { uploads }),
                    ...(input.replyToId && { replyToId: input.replyToId }),
                  })
                ) {
                  yield* store.enqueue(id, recipients);
                  if (yield* store.titleEligible(roomId)) {
                    autoTitle = {
                      roomId,
                      message: input.text,
                      attachments: uploads,
                      projectId: current.projectId,
                    };
                  }
                }
                break;
              }
            }
            if (requestId) yield* store.recordRequest(requestId, signature, roomId);
            return { roomId, refresh, autoTitle };
          }),
        );
      }),
    );
    yield* changed;
    if (target.autoTitle) yield* scheduleRoomAutoTitle(target.autoTitle);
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
          const messageId = yield* collaborationId("worker-message", link.roomId, requestId);
          if (
            yield* store.addMessage({
              id: messageId,
              roomId: link.roomId,
              author: { kind: "worker", threadId, name: shell.title },
              kind: "chat",
              text: input.text,
              mentions: [...new Set(input.mentions)],
            })
          ) {
            yield* store.enqueue(messageId, workerSupervisionRecipients(current, input.mentions));
          }
          yield* store.recordRequest(requestId, signature, link.roomId);
          return { roomId: link.roomId };
        }),
      ),
    );
    yield* changed;
    return receipt;
  });

  const deliverThreadReport = Effect.fn("Collaboration.deliverThreadReport")(function* (input: {
    readonly roomId: string;
    readonly bindingId?: string | undefined;
    readonly agentId: string;
    readonly sessionKey: string;
    readonly sourceThreadId: ThreadId;
    readonly sourceEnvironmentId?: EnvironmentId | undefined;
    readonly sourceThreadTitle?: string | null | undefined;
    readonly status: OpenClawNotificationStatus;
    readonly message: string;
    readonly requestId?: string | undefined;
  }) {
    yield* gate;
    const body = input.message.trim();
    if (!body) return yield* collaborationFailure("invalid", "Report message cannot be empty.");
    if (!(yield* store.roomExists(input.roomId))) return null;
    const sourceEnv = input.sourceEnvironmentId ?? environmentId;
    const rawReqId =
      input.requestId?.trim() ||
      `${sourceEnv}:${input.sourceThreadId}:${input.status}:${body.slice(0, 128)}`;
    const signature = [
      input.roomId,
      input.agentId,
      input.sessionKey,
      sourceEnv,
      input.sourceThreadId,
      input.status,
      body,
    ]
      .map((part) => `${part.length}:${part}`)
      .join("|");
    const delivered = yield* lock.withPermit(
      store.sql.withTransaction(
        Effect.gen(function* () {
          const current = yield* store.readRoom(input.roomId);
          if (current.archived) return null;
          const targetMember = current.members.find(
            (member) =>
              member.mode !== "paused" &&
              member.agent.agentId === input.agentId &&
              (!input.bindingId || member.agent.bindingId === input.bindingId),
          );
          if (!targetMember) return null;
          const reqId = yield* collaborationId(
            "thread-report-req",
            input.roomId,
            sourceEnv,
            input.sourceThreadId,
            rawReqId,
          );
          const msgId = yield* collaborationId("thread-report-msg", input.roomId, reqId);
          const previous = yield* store.ensureRequest(reqId, signature);
          if (previous) {
            return {
              bindingId: targetMember.agent.bindingId,
              agentId: targetMember.agent.agentId,
              sessionKey: input.sessionKey,
              runId: msgId,
              status: input.status,
            };
          }
          const authorName =
            input.sourceThreadTitle?.trim() ||
            (sourceEnv === environmentId
              ? (yield* projection
                  .getThreadShell(input.sourceThreadId)
                  .pipe(Effect.orElseSucceed(() => null)))?.title
              : null) ||
            input.sourceThreadId;
          const kind =
            input.status === "completed" || input.status === "failed" ? "worker-result" : "chat";
          const added = yield* store.addMessage({
            id: msgId,
            roomId: current.id,
            author: { kind: "worker", threadId: input.sourceThreadId, name: authorName },
            kind,
            text: `[${input.status}] ${body}`,
            mentions: [targetMember.id],
          });
          if (added) {
            const recipients = collaborationRecipients(current, [targetMember.id], true);
            if (recipients.length > 0 && (yield* store.botHandoffBudget(current.id)).canContinue) {
              yield* store.enqueue(msgId, recipients);
            }
          }
          yield* store.recordRequest(reqId, signature, current.id);
          return {
            bindingId: targetMember.agent.bindingId,
            agentId: targetMember.agent.agentId,
            sessionKey: input.sessionKey,
            runId: msgId,
            status: input.status,
          };
        }),
      ),
    );
    if (delivered) yield* changed;
    return delivered;
  });

  // Interactive and automatic decisions share exact target checks and idempotent Worker delivery.
  const decide = Effect.fn("Collaboration.decide")(function* (
    input: CollaborationDecision,
    automatic = false,
  ) {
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
          const resumeDecision =
            proposal.state === "approved" &&
            proposal.runId === null &&
            proposal.requestId === input.requestId &&
            input.decision === "approve";
          if (proposal.state !== "pending" && !resumeDecision) {
            if (proposal.requestId === input.requestId) return { proposal, projectId: null };
            return yield* collaborationFailure(
              "conflict",
              "The suggestion has already been resolved.",
            );
          }
          const current = yield* activeRoom(input.roomId);
          if (
            automatic &&
            proposal.state === "pending" &&
            (!proposal.automatic || current.settings?.autoDispatch === false)
          ) {
            return { proposal, projectId: null };
          }
          if (
            resumeDecision &&
            (proposal.dispatchedInstruction ?? proposal.instruction) !==
              (input.editedInstruction ?? input.instruction)
          )
            return yield* collaborationFailure("conflict", "The approved instruction has changed.");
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
              input.decision === "approve" ? input.editedInstruction : undefined,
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
          text: admission.proposal.dispatchedInstruction ?? admission.proposal.instruction,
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
    proposal: CollaborationProposal & { requestId?: string | null },
  ) {
    yield* decide(
      {
        roomId: proposal.roomId,
        requestId: proposal.requestId ?? `collaboration-auto:${proposal.id}`,
        proposalId: proposal.id,
        workerThreadId: proposal.workerThreadId,
        instruction: proposal.instruction,
        ...(proposal.dispatchedInstruction && {
          editedInstruction: proposal.dispatchedInstruction,
        }),
        decision: "approve",
      },
      true,
    ).pipe(
      Effect.catch((error) =>
        store
          .failProposal(proposal.id, toCollaborationError(error).message)
          .pipe(Effect.andThen(changed)),
      ),
    );
  });

  const processDelivery = Effect.fn("Collaboration.processDelivery")(function* (row: DeliveryRow) {
    yield* gate;
    const preflight = yield* store.readRoom(row.roomId).pipe(Effect.orElseSucceed(() => null));
    const preflightRecipient = preflight?.members.find((m) => m.id === row.memberId);
    const peerAgentTools =
      preflightRecipient &&
      preflightRecipient.agent.environmentId !== environmentId &&
      !row.inputJson
        ? yield* peer
            .call({
              environmentId: preflightRecipient.agent.environmentId,
              tool: "bottega_collaboration_peer_roster",
              arguments: {},
              limits: { runtimeMode: "full-access", interactionMode: "default" },
              success: DiscussionPeerRoster,
            })
            .pipe(
              Effect.map((roster) => roster.agentTools === true),
              Effect.orElseSucceed(() => false),
            )
        : false;
    const workerBriefing =
      preflight?.workerThreadId && !row.inputJson
        ? yield* buildWorkerBriefing(preflight.workerThreadId)
        : undefined;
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
          const isLocalRecipient = recipient.agent.environmentId === environmentId;
          const agentTools = isLocalRecipient
            ? !("agentTools" in channel) || channel.agentTools !== false
            : peerAgentTools;
          const lastSeenOrdinal =
            recipient.sessionKey !== null || recipient.sessionId !== null
              ? yield* store.memberSeenOrdinal(current.id, recipient.id)
              : 0;
          discussion = prepareRoomDelivery({
            deliveryId: row.id,
            room: current,
            recipient,
            source,
            ...(source.replyToId && { quote: yield* store.getMessage(source.replyToId) }),
            history,
            environmentId,
            hostLabel,
            agentTools,
            lastSeenOrdinal,
            ...(workerBriefing && { workerBriefing }),
            ...(project && {
              projectTitle: project.title,
              projectWorkspacePath: project.workspaceRoot,
            }),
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
    const { current, recipient } = prepared;
    const source = yield* store.getMessage(row.messageId);
    const discussion = prepared.discussion;
    const local = recipient.agent.environmentId === environmentId;
    const invoke = (
      discussion: RoomDeliveryInput,
    ): Effect.Effect<RoomDeliveryResult, OpenClawError | CollaborationError> =>
      local
        ? discussion.policy === "agent-tools"
          ? openClaw
              .chatInRoom(recipient.agent.bindingId, discussion)
              .pipe(Effect.mapError(OpenClaw.toError))
          : openClaw
              .discuss(recipient.agent.bindingId, discussion)
              .pipe(Effect.mapError(OpenClaw.toError))
        : peer
            .call({
              environmentId: recipient.agent.environmentId,
              tool: "bottega_collaboration_peer_discuss",
              arguments: { bindingId: recipient.agent.bindingId, discussion },
              limits: {
                runtimeMode:
                  discussion.policy === "agent-tools" ? "full-access" : "approval-required",
                interactionMode: "default",
              },
              success: RoomDeliveryResult,
            })
            .pipe(
              Effect.mapError(() =>
                collaborationFailure(
                  "unavailable",
                  "The linked Gateway or collaboration permission is unavailable.",
                ),
              ),
            );
    const invocation = source.uploads?.length
      ? Effect.tryPromise({
          try: () =>
            resolveOpenClawAttachments(config.attachmentsDir, source.uploads ?? [], current.id),
          catch: () =>
            collaborationFailure("unavailable", "The room attachment is no longer available."),
        }).pipe(Effect.flatMap((attachments) => invoke({ ...discussion, attachments })))
      : invoke(discussion);
    const messageId = yield* collaborationId("bot-reply", row.id);
    const author: CollaborationLiveReply["author"] = {
      kind: "bot",
      memberId: recipient.id,
      agent: recipient.agent,
      name: recipient.name,
    };
    const startedAt = yield* Clock.currentTimeMillis;
    yield* store.setProgress(row.id, current.id, {
      id: messageId,
      author,
      text: "",
      startedAt,
      activityAt: startedAt,
      ...(local && "stop" in channel && channel.stop === true && { canStop: true }),
    });
    const target = { deliveryId: row.id, roomId: current.id, agentId: recipient.agent.agentId };
    const progress: Effect.Effect<DiscussionProgress, CollaborationError> = local
      ? openClaw
          .discussionProgress(recipient.agent.bindingId, target)
          .pipe(Effect.mapError(toCollaborationError))
      : peer
          .call({
            environmentId: recipient.agent.environmentId,
            tool: "bottega_collaboration_peer_progress",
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
          ? store.setProgress(row.id, current.id, {
              id: messageId,
              author,
              text: value.text,
              ...(value.sessionId !== undefined && { sessionId: value.sessionId }),
              ...(value.startedAt !== undefined ? { startedAt: value.startedAt } : { startedAt }),
              ...(value.activityAt !== undefined && { activityAt: value.activityAt }),
              ...(value.tool && { tool: value.tool }),
              ...(value.thinking && { thinking: value.thinking }),
              ...(value.thinkingEndedAt !== undefined && {
                thinkingEndedAt: value.thinkingEndedAt,
              }),
              ...(value.activity?.length && { activity: value.activity }),
              ...(value.questions?.length && { questions: value.questions }),
              ...(value.approvals?.length && { approvals: value.approvals }),
              ...(value.canStop === true && { canStop: true }),
            })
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
          ? "Update and reload the Bottega Collaboration channel plugin to use the Agent's tools in this chat."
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
                author: { kind: "system", name: "Bottega", severity: "error" },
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
          const runActivity = "activity" in value ? value.activity : undefined;
          if (value.stopped) {
            yield* store.finishStopped({
              id: row.id,
              roomId: current.id,
              memberId: recipient.id,
              name: recipient.name,
              agent: recipient.agent,
              text: value.text,
              ...(runActivity?.length && { activity: runActivity }),
            });
            return null;
          }
          if (value.error !== null) {
            yield* store.setMemberState(recipient.id, "unavailable");
            yield* store.setDelivery(row.id, "failed");
            yield* store.addMessage({
              id: yield* collaborationId("delivery-error", row.id),
              roomId: current.id,
              author: { kind: "system", name: "Bottega", severity: "error" },
              kind: "notice",
              text: `${recipient.name}: ${value.error}`,
              mentions: [],
            });
            return null;
          }
          const trimmedText = value.text.trim();
          const isSilent =
            value.silent === true || (trimmedText === "NO_REPLY" && !value.attachments?.length);
          if (!isSilent && (trimmedText || value.attachments?.length || runActivity?.length)) {
            const text = trimmedText;
            const mentions = resolveCollaborationMentions(text, updated.members);
            const added = yield* store.addMessage({
              id: messageId,
              roomId: current.id,
              author,
              kind: "chat",
              text,
              mentions,
              ...(value.attachments?.length && { attachments: value.attachments }),
              ...(runActivity?.length && { activity: [...runActivity] }),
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
                  author: { kind: "system", name: "Bottega" },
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
              automatic:
                updated.settings?.autoDispatch ?? defaultCollaborationSettings.autoDispatch,
            });
            proposal = yield* store.getProposal(current.id, id);
          }
          yield* store.setDelivery(row.id, "done");
          return updated.settings?.autoDispatch === false ? null : proposal;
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
    // Serialize turns within each room so subsequent participants see earlier speakers' replies, while running distinct rooms concurrently.
    while (busyMembers.size < 6) {
      const row = yield* store.nextDelivery(
        channel.state === "ready" ? undefined : environmentId,
        [...busyRooms],
        [...busyMembers],
      );
      if (!row) return;
      busyRooms.add(row.roomId);
      busyMembers.add(row.memberId);
      yield* processDelivery(row).pipe(
        Effect.ensuring(store.clearProgress(row.id).pipe(Effect.andThen(store.changed))),
        Effect.ensuring(
          Effect.sync(() => {
            busyRooms.delete(row.roomId);
            busyMembers.delete(row.memberId);
          }),
        ),
        Effect.tap(() => Queue.offer(wake, undefined)),
        Effect.catchCause((cause) => Effect.logDebug("Collaboration delivery deferred", cause)),
        Effect.forkScoped,
      );
    }
  });
  yield* openClaw.registerCollaborationBridge({
    listRooms: ({ bindingId, agentIds }) =>
      store.rooms().pipe(
        Effect.map((rooms): ReadonlyArray<OpenClawVisibleSession> =>
          rooms.flatMap((entry) => {
            if (entry.archived) return [];
            return entry.members.flatMap((member): ReadonlyArray<OpenClawVisibleSession> => {
              if (
                member.mode === "paused" ||
                member.agent.environmentId !== environmentId ||
                member.agent.bindingId !== bindingId ||
                !agentIds.has(member.agent.agentId)
              ) {
                return [];
              }
              return [
                {
                  agentId: member.agent.agentId,
                  sessionKey: `agent:${member.agent.agentId}:t3:group:${entry.id}`,
                  kind: "room" as const,
                  title: entry.title,
                  updatedAt: entry.updatedAt,
                  active: member.state === "running",
                  ...(entry.projectId ? { projectId: entry.projectId } : {}),
                  roomId: entry.id,
                },
              ];
            });
          }),
        ),
        Effect.orElseSucceed((): ReadonlyArray<OpenClawVisibleSession> => []),
      ),
    notifyRoom: (report) =>
      deliverThreadReport(report).pipe(
        Effect.map((receipt) => (receipt ? { runId: receipt.runId } : null)),
        Effect.orElseSucceed(() => null),
      ),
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
        (event.type === "runtime-request.updated" && event.payload.status === "pending") ||
        (event.type === "message.updated" &&
          event.payload.role === "user" &&
          !event.payload.notification &&
          event.payload.createdBy === "user") ||
        event.type === "checkpoint.captured" ||
        event.type === "subagent.updated",
    ),
    Stream.runForEach(({ event }) => {
      if (!event.threadId) return Effect.void;
      if (event.type === "message.updated") {
        return Effect.sync(() => {
          autoOriginCounts.delete(event.threadId!);
        });
      }
      if (event.type === "runtime-request.updated") {
        return notifyWorkerBlocked(event.threadId, event.payload).pipe(
          Effect.catchCause((cause) =>
            Effect.logDebug("Collaboration worker blocked notice deferred", cause),
          ),
        );
      }
      return refreshWorker(
        event.threadId,
        event.type === "run.updated" ? event.payload.id : undefined,
      ).pipe(
        Effect.catchCause((cause) =>
          Effect.logDebug("Collaboration worker refresh deferred", cause),
        ),
      );
    }),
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
    deliverThreadReport: (input: Parameters<typeof deliverThreadReport>[0]) =>
      deliverThreadReport(input).pipe(Effect.mapError(toCollaborationError)),
  };
});
export class CollaborationService extends Context.Service<
  CollaborationService,
  Effect.Success<typeof make>
>()("bottega/bots/collaboration/service/CollaborationService") {}
export const layer = Layer.effect(CollaborationService, make);

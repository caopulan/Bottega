import {
  type EnvironmentId,
  type OpenClawBotOrigin,
  type OpenClawNotifyReceipt,
  type OpenClawStoredThreadOrigin,
  openClawAllows,
  openClawCollaborationRoomId,
  OrchestratorMcpFailure,
} from "@renaissancemind/contracts";
import { formatBotLink } from "@renaissancemind/shared/botLinks";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import * as OpenClaw from "../../../bots/openclaw/service.ts";
import { assertFullAccess, assertLiveCaller, readCaller, type Caller } from "../../threadAccess.ts";
import { fencingLinkOrigin } from "../../linkOrigin.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import {
  BotToolkit,
  CollaborationRuntime,
  CollaborationPeerRuntime,
  OpenClawPeerGateway,
  type OpenClawPeerGatewayService,
  OpenClawRuntime,
  type ProjectOpenClaw,
} from "./tools.ts";
import { toCollaborationError } from "../../../bots/collaboration/store.ts";
export const requireOpenClawProjectThread = Effect.fn("BotToolkit.requireOpenClawProjectThread")(
  function* (context: Pick<Caller, "caller" | "scope" | "limits">) {
    const { caller, scope } = context;
    if (
      !caller ||
      caller.deletedAt !== null ||
      caller.id !== scope.thread?.threadId ||
      scope.client !== undefined ||
      fencingLinkOrigin(context) !== undefined ||
      (scope.runtimeModeCeiling !== undefined && scope.runtimeModeCeiling !== "full-access")
    )
      return yield* new OrchestratorMcpFailure({
        code: "capability_denied",
        message: "OpenClaw project work requires a local full-access project thread.",
      });
    yield* assertLiveCaller(context);
    yield* assertFullAccess(context, "OpenClaw project work requires full-access/default mode.");
    return caller;
  },
);
const openClawCaller = Effect.fn("BotToolkit.openClawCaller")(function* () {
  const context = yield* readCaller();
  const caller = yield* requireOpenClawProjectThread(context);
  const service = yield* OpenClawRuntime;
  const peerGateway = yield* OpenClawPeerGateway;
  if (!service && !peerGateway)
    return yield* new OrchestratorMcpFailure({
      code: "orchestration_error",
      message: "OpenClaw is unavailable in this environment.",
    });
  return { caller, scope: context.scope, service, peerGateway };
});
const localOpenClawCaller = Effect.fn("BotToolkit.localOpenClawCaller")(function* () {
  const { caller, service, scope } = yield* openClawCaller();
  if (!service)
    return yield* new OrchestratorMcpFailure({
      code: "orchestration_error",
      message: "OpenClaw is unavailable in this environment.",
    });
  return { caller, service, environmentId: scope.environmentId };
});
const openClawFailure = (error: unknown) => {
  const cause = OpenClaw.toError(error);
  return new OrchestratorMcpFailure({
    code: cause.reason === "forbidden" ? "capability_denied" : "invalid_request",
    message: cause.message,
  });
};
const assistants = Effect.fn("BotToolkit.openClawAssistants")(function* (service: ProjectOpenClaw) {
  const directory = yield* Stream.runHead(service.directory()).pipe(
    Effect.mapError(openClawFailure),
  );
  if (Option.isNone(directory) || directory.value.state !== "ready" || !directory.value.bindingId)
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "Connect OpenClaw in Bots before assigning project work.",
    });
  if (!openClawAllows(directory.value.scopes, "chat"))
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "This Gateway connection cannot assign work.",
    });
  return { bindingId: directory.value.bindingId, agents: directory.value.agents };
});
const localReadyAssistants = (service: ProjectOpenClaw | null) =>
  service === null
    ? Effect.succeed(
        Option.none<{
          readonly bindingId: string;
          readonly agents: ReadonlyArray<{ readonly id: string; readonly name: string }>;
        }>(),
      )
    : Stream.runHead(service.directory()).pipe(
        Effect.map((directory) =>
          Option.isSome(directory) &&
          directory.value.state === "ready" &&
          directory.value.bindingId &&
          openClawAllows(directory.value.scopes, "chat")
            ? Option.some({
                bindingId: directory.value.bindingId,
                agents: directory.value.agents.map(({ id, name }) => ({ id, name })),
              })
            : Option.none(),
        ),
        Effect.orElseSucceed(Option.none),
      );
const discoverPeerGateway = Effect.fn("BotToolkit.discoverPeerGateway")(function* (
  peerGateway: OpenClawPeerGatewayService | null,
) {
  if (!peerGateway) return Option.none();
  const peerIds = yield* peerGateway.listFullAccessPeers.pipe(Effect.orElseSucceed(() => []));
  if (peerIds.length === 0) return Option.none();
  const probed = yield* Effect.forEach(
    peerIds,
    (environmentId) =>
      peerGateway.assistants(environmentId).pipe(
        Effect.map((result) => ({ environmentId, result })),
        Effect.option,
      ),
    { concurrency: 4 },
  );
  for (const candidate of probed) {
    if (
      Option.isSome(candidate) &&
      candidate.value.result.ready &&
      candidate.value.result.bindingId !== null
    ) {
      return Option.some({
        environmentId: candidate.value.environmentId,
        bindingId: candidate.value.result.bindingId,
        agents: candidate.value.result.agents,
      });
    }
  }
  return Option.none();
});
const conversationGateway = Effect.fn("BotToolkit.conversationGateway")(function* (
  localEnvironmentId: EnvironmentId,
  service: ProjectOpenClaw | null,
  peerGateway: OpenClawPeerGatewayService | null,
  origin: OpenClawStoredThreadOrigin | null,
) {
  if (origin?.environmentId && origin.environmentId !== localEnvironmentId) {
    if (!peerGateway) {
      return yield* new OrchestratorMcpFailure({
        code: "orchestration_error",
        message: "The originating OpenClaw environment is unavailable.",
      });
    }
    return { environmentId: origin.environmentId, peerGateway, service: null };
  }
  if (peerGateway && Option.isNone(yield* localReadyAssistants(service))) {
    const peer = yield* discoverPeerGateway(peerGateway);
    if (Option.isSome(peer)) {
      return { environmentId: peer.value.environmentId, peerGateway, service: null };
    }
  }
  if (service) return { environmentId: localEnvironmentId, service, peerGateway: null };
  return yield* new OrchestratorMcpFailure({
    code: "invalid_request",
    message: "Connect OpenClaw in Bots before using a bot session.",
  });
});

function sessionLink(
  environmentId: EnvironmentId,
  bindingId: string,
  session: OpenClawBotOrigin & { readonly title?: string; readonly roomId?: string },
) {
  const { agentId, sessionKey } = session;
  const roomId = session.roomId ?? openClawCollaborationRoomId(sessionKey);
  return roomId
    ? formatBotLink({ view: "room", environmentId, roomId }, session.title ?? "Bot room")
    : formatBotLink(
        { view: "chat", environmentId, bindingId, agentId, sessionKey },
        session.title && session.title !== sessionKey ? session.title : "OpenClaw",
      );
}

function linkedReceipt(environmentId: EnvironmentId, receipt: OpenClawNotifyReceipt) {
  return {
    ...receipt,
    environmentId,
    link: sessionLink(environmentId, receipt.bindingId, receipt),
  };
}

const requireFullAccessLinkedPeer = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  if (scope.client?.linked !== true || scope.client.access !== "full-access")
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "Only authorized full-access linked environments can access this OpenClaw Gateway.",
    });
  return scope;
});

export const layer = McpToolAccess.toLayer(BotToolkit, {
  bottega_collaboration_peer_roster: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.client?.linked !== true)
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Only authorized linked environments can read this roster.",
        });
      const service = yield* CollaborationPeerRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const directory = yield* Stream.runHead(service.directory()).pipe(
        Effect.mapError(openClawFailure),
      );
      if (
        Option.isNone(directory) ||
        directory.value.state !== "ready" ||
        !directory.value.bindingId
      ) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "The linked OpenClaw Gateway is unavailable.",
        });
      }
      const query = input.query?.toLowerCase();
      const features = yield* service.collaborationStatus().pipe(Effect.mapError(openClawFailure));
      return {
        agentTools:
          scope.client.access === "full-access" &&
          "agentTools" in features &&
          features.agentTools === true,
        uploads: "uploads" in features && features.uploads === true,
        stop: "stop" in features && features.stop === true,
        bindingId: directory.value.bindingId,
        agents: directory.value.agents
          .filter(
            (agent) =>
              !query ||
              agent.id.toLowerCase().includes(query) ||
              agent.name.toLowerCase().includes(query),
          )
          .map(({ id, name }) => ({ id, name })),
      };
    }),
  ),
  bottega_collaboration_peer_discuss: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.client?.linked !== true)
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: "Only authorized linked environments can deliver discussion messages.",
          });
        const service = yield* CollaborationPeerRuntime;
        if (!service)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Collaboration is unavailable.",
          });
        if (input.discussion.policy === "agent-tools") {
          if (scope.client.access !== "full-access")
            return yield* new OrchestratorMcpFailure({
              code: "capability_denied",
              message:
                "Only full-access linked environments can run room deliveries with agent tools.",
            });
          return yield* service
            .chatInRoom(input.bindingId, input.discussion, scope.client.sessionId)
            .pipe(Effect.mapError(openClawFailure));
        }
        return yield* service
          .discuss(input.bindingId, input.discussion, scope.client.sessionId)
          .pipe(Effect.mapError(openClawFailure));
      }),
    { linkedCallers: "allowed" },
  ),
  bottega_collaboration_peer_stop: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.client?.linked !== true || scope.client.access === "read-only")
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: "Only the authorized discussion sender can stop its delivery.",
          });
        const service = yield* CollaborationPeerRuntime;
        if (!service)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Collaboration is unavailable.",
          });
        return yield* service
          .stopDiscussion(input.bindingId, input.target, scope.client.sessionId)
          .pipe(Effect.mapError(openClawFailure));
      }),
    { linkedCallers: "allowed" },
  ),
  bottega_collaboration_peer_progress: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.client?.linked !== true || scope.client.access === "read-only")
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Only the authorized discussion sender can read its progress.",
        });
      const service = yield* CollaborationPeerRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const progress = yield* service
        .discussionProgress(input.bindingId, input.target, scope.client.sessionId)
        .pipe(Effect.mapError(openClawFailure));
      return { progress };
    }),
  ),
  bottega_collaboration_read: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const context = yield* readCaller();
      if (
        !context.caller ||
        context.scope.client ||
        context.caller.id !== context.scope.thread?.threadId
      ) {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Use this tool inside the attached T3 Worker.",
        });
      }
      const service = yield* CollaborationRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const chat = yield* service.readForWorker(context.caller.id, input.limit).pipe(
        Effect.mapError(
          (error) =>
            new OrchestratorMcpFailure({
              code: "invalid_request",
              message: toCollaborationError(error).message,
            }),
        ),
      );
      return {
        chat,
        link: chat
          ? formatBotLink(
              { view: "room", environmentId: context.scope.environmentId, roomId: chat.room.id },
              chat.room.title,
            )
          : null,
      };
    }),
  ),
  bottega_collaboration_post: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const context = yield* readCaller();
      if (
        !context.caller ||
        context.scope.client ||
        context.caller.id !== context.scope.thread?.threadId ||
        context.limits.interactionMode === "plan"
      ) {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Use this tool inside the attached operating T3 Worker.",
        });
      }
      yield* assertLiveCaller(context);
      const service = yield* CollaborationRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Collaboration is unavailable.",
        });
      const receipt = yield* service.postFromWorker(context.caller.id, input).pipe(
        Effect.mapError(
          (error) =>
            new OrchestratorMcpFailure({
              code: "invalid_request",
              message: toCollaborationError(error).message,
            }),
        ),
      );
      return {
        ...receipt,
        link: formatBotLink(
          { view: "room", environmentId: context.scope.environmentId, roomId: receipt.roomId },
          "Bot room",
        ),
      };
    }),
  ),
  bottega_openclaw_peer_assistants: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      yield* requireFullAccessLinkedPeer;
      const service = yield* OpenClawRuntime;
      const ready = yield* localReadyAssistants(service);
      if (Option.isNone(ready)) return { ready: false, bindingId: null, agents: [] };
      const query = input.query?.trim().toLowerCase();
      const agents = query
        ? ready.value.agents.filter(
            (agent) =>
              agent.name.toLowerCase().includes(query) || agent.id.toLowerCase().includes(query),
          )
        : ready.value.agents;
      return { ready: true, bindingId: ready.value.bindingId, agents: [...agents] };
    }),
  ),
  bottega_openclaw_peer_sessions: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      yield* requireFullAccessLinkedPeer;
      const service = yield* OpenClawRuntime;
      if (!service)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "OpenClaw is unavailable on the linked environment.",
        });
      return yield* service
        .visibleSessions({
          originOverride: input.origin ?? null,
          ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
        })
        .pipe(Effect.mapError(openClawFailure));
    }),
  ),
  bottega_openclaw_peer_notify: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const scope = yield* requireFullAccessLinkedPeer;
        const sender = scope.client?.senderThread;
        if (
          !sender ||
          (scope.client?.environmentId !== undefined &&
            sender.environmentId !== scope.client.environmentId)
        )
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Linked OpenClaw notifications require an authenticated sender thread.",
          });
        const service = yield* OpenClawRuntime;
        if (!service)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "OpenClaw is unavailable on the linked environment.",
          });
        return yield* service
          .notifySession({
            sourceThreadId: sender.threadId,
            sourceEnvironmentId: sender.environmentId,
            sourceThreadTitle: sender.title,
            message: input.message,
            status: input.status,
            ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
            ...(input.sessionKey !== undefined ? { sessionKey: input.sessionKey } : {}),
            ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
          })
          .pipe(Effect.mapError(openClawFailure));
      }),
    { linkedCallers: "allowed" },
  ),
  bottega_openclaw_assistants: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope, service, peerGateway } = yield* openClawCaller();
      const local = yield* localReadyAssistants(service);
      const discovered = Option.isSome(local)
        ? Option.none()
        : yield* discoverPeerGateway(peerGateway);
      const directory = Option.isSome(local)
        ? local.value
        : Option.isSome(discovered)
          ? discovered.value
          : service
            ? yield* assistants(service)
            : yield* new OrchestratorMcpFailure({
                code: "invalid_request",
                message: "Connect OpenClaw in Bots before assigning project work.",
              });
      const query = input.query?.trim().toLowerCase();
      const agents = query
        ? directory.agents.filter(
            (agent) =>
              agent.name.toLowerCase().includes(query) || agent.id.toLowerCase().includes(query),
          )
        : directory.agents;
      const environmentId = Option.isSome(discovered)
        ? discovered.value.environmentId
        : scope.environmentId;
      const { bindingId } = directory;
      return {
        bindingId,
        environmentId,
        agents: agents.slice(0, 50).map(({ id, name }) => ({
          id,
          name,
          link: formatBotLink({ view: "agent", environmentId, bindingId, agentId: id }, name),
        })),
      };
    }),
  ),
  bottega_openclaw_assign: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, service, environmentId } = yield* localOpenClawCaller();
      const directory = yield* assistants(service);
      if (
        directory.bindingId !== input.bindingId ||
        !directory.agents.some((agent) => agent.id === input.agentId)
      )
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message:
            "The selected OpenClaw assistant or Gateway changed. List the connected assistants again.",
        });
      const receipt = yield* service
        .assign(
          {
            ...input,
            bindingId: directory.bindingId,
            sourceThreadId: caller.id,
            projectId: caller.projectId,
          },
          "mcp",
        )
        .pipe(Effect.mapError(openClawFailure));
      return {
        runId: receipt.runId,
        link: sessionLink(environmentId, directory.bindingId, {
          agentId: input.agentId,
          sessionKey: receipt.sessionKey,
          title:
            directory.agents.find((agent) => agent.id === input.agentId)?.name ?? input.agentId,
        }),
      };
    }),
  ),
  bottega_openclaw_results: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { service, caller, environmentId } = yield* localOpenClawCaller();
      const source = yield* Stream.runHead(service.source({ threadId: caller.id })).pipe(
        Effect.mapError(openClawFailure),
      );
      if (Option.isNone(source)) return { items: [] };
      return {
        items: source.value.items
          .filter((item) => !input.id || item.id === input.id)
          .slice(0, 20)
          .map((item) => ({
            id: item.id,
            agentId: item.agentId,
            title: item.title,
            status: item.status,
            preview: item.preview.slice(0, input.id ? 4000 : 600),
            runId: item.runId,
            link: sessionLink(environmentId, item.bindingId, item),
          })),
      };
    }),
  ),
  bottega_openclaw_sessions: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, scope, service, peerGateway } = yield* openClawCaller();
      const origin = service ? yield* service.getThreadOrigin(caller.id) : null;
      const target = yield* conversationGateway(scope.environmentId, service, peerGateway, origin);
      const { environmentId } = target;
      const page = target.peerGateway
        ? yield* target.peerGateway.sessions(environmentId, {
            ...input,
            origin: origin ? { agentId: origin.agentId, sessionKey: origin.sessionKey } : null,
          })
        : yield* target.service
            .visibleSessions({ ...input, sourceThreadId: caller.id })
            .pipe(Effect.mapError(openClawFailure));
      const sessions = page.sessions.map((session) => ({
        ...session,
        link: sessionLink(environmentId, page.bindingId, session),
      }));
      const source = page.origin;
      const original = source && sessions.find((item) => item.sessionKey === source.sessionKey);
      return {
        environmentId,
        bindingId: page.bindingId,
        origin: source && {
          ...source,
          link: original?.link ?? sessionLink(environmentId, page.bindingId, source),
        },
        sessions,
      };
    }),
  ),
  bottega_openclaw_notify: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, scope, service, peerGateway } = yield* openClawCaller();
      const collaboration = yield* CollaborationRuntime;
      const origin = service ? yield* service.getThreadOrigin(caller.id) : null;
      const sender = {
        environmentId: scope.environmentId,
        threadId: caller.id,
        title: caller.title,
      };
      const candidateSessionKey =
        input.sessionKey?.trim() || (!input.agentId && origin ? origin.sessionKey : undefined);
      const localRoomId = candidateSessionKey
        ? openClawCollaborationRoomId(candidateSessionKey)
        : null;
      const candidateAgentId =
        input.agentId?.trim() ||
        (candidateSessionKey ? /^agent:([^:]+):/.exec(candidateSessionKey)?.[1] : undefined) ||
        origin?.agentId;
      if (collaboration && localRoomId && candidateAgentId && candidateSessionKey) {
        const delivered = yield* collaboration
          .deliverThreadReport({
            roomId: localRoomId,
            agentId: candidateAgentId,
            sessionKey: candidateSessionKey,
            sourceThreadId: caller.id,
            sourceEnvironmentId: scope.environmentId,
            sourceThreadTitle: caller.title,
            status: input.status,
            message: input.message,
            ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
          })
          .pipe(
            Effect.mapError(
              (error) =>
                new OrchestratorMcpFailure({
                  code: "invalid_request",
                  message: toCollaborationError(error).message,
                }),
            ),
          );
        if (delivered !== null) {
          return linkedReceipt(scope.environmentId, delivered);
        }
      }
      const target = yield* conversationGateway(scope.environmentId, service, peerGateway, origin);
      const { environmentId } = target;
      if (target.peerGateway) {
        const useOrigin = !input.agentId && !input.sessionKey && origin !== null;
        const receipt = yield* target.peerGateway.notify(environmentId, sender, {
          ...input,
          ...(useOrigin ? { agentId: origin.agentId, sessionKey: origin.sessionKey } : {}),
        });
        return linkedReceipt(environmentId, receipt);
      }
      const receipt = yield* target.service
        .notifySession({ ...input, sourceThreadId: caller.id })
        .pipe(Effect.mapError(openClawFailure));
      return linkedReceipt(environmentId, receipt);
    }),
  ),
});

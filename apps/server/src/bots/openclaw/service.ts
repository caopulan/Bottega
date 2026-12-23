import * as HostProcess from "@renaissancemind/shared/HostProcess";
import { readTailscaleStatus } from "@renaissancemind/tailscale";
import { FetchHttpClient, HttpClient } from "effect/http";
import {
  type ChatAttachment,
  type CollaborationWorkStep,
  type OpenClawBotOrigin,
  type OpenClawChat,
  type OpenClawStoredThreadOrigin,
  type PrivateBotPushAvatar,
  type ProjectId,
  type ThreadId,
  isOpenClawIndependentChatKey,
  isOpenClawProjectSessionKey,
  OpenClawError,
  type OpenClawVisibleSession,
  type OpenClawPanelRequest,
  type OpenClawPanelUpdate,
  type OpenClawPanelTarget,
  isOpenClawSessionFileMethod,
  openClawAllows,
  type OpenClawAgentRef,
  type OpenClawAssign,
  type OpenClawChatInput,
  type OpenClawChatUpdate,
  type OpenClawConfigure,
  OpenClawDirectory,
  type OpenClawFileInput,
  type OpenClawControlsInput,
  type OpenClawSetSession,
  type OpenClawJobsInput,
  OpenClawManage,
  type OpenClawOperate,
  type OpenClawMediaPart,
  type OpenClawRunHistoryInput,
  type OpenClawRunsInput,
  type OpenClawSessionsInput,
  type OpenClawSource,
  type OpenClawProjectSessionSettle,
} from "@renaissancemind/contracts";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Clock from "effect/Clock";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as Secrets from "../../auth/ServerSecretStore.ts";
import * as SqlClient from "effect/sql/SqlClient";
import * as Settings from "../../serverSettings.ts";
import { makeAssignments, type ActiveGateway } from "./assignments.ts";
import { makeChatOutbox, outboxTargetKey, type OutboxTarget } from "./chatOutbox.ts";
import { ServerConfig } from "../../config.ts";
import { makeOpenClawActivity } from "./activity.ts";
import { makeConversationSidebar } from "./conversationSidebar.ts";
import {
  Binding,
  DeviceToken,
  type GatewayEvent,
  connectGateway,
  createBinding,
  gatewayHealthUrl,
  isLocalHostGateway,
  mapGatewayError,
  isOpenClawError,
  isPanelEvent,
} from "./gateway.ts";
import { readOpenClawLiveActivity } from "./transcript.ts";
import { makeOpenClawOperations, openClawChatEvent } from "./operations.ts";
import {
  DiscussionCapability,
  DiscussionStopReceipt,
  RoomDeliveryResult,
  DiscussionProgress,
  type AgentRoomInput,
  type DiscussionProgressTarget,
  type DiscussionInput,
} from "../collaboration/gatewayProtocol.ts";

import { makeBotPushAvatarResolver } from "../../privatePush/BotPushAvatar.ts";
import {
  mainMessageAgent,
  openClawMainMessage,
  readMessageEvent,
  trackMainMessageRuns,
} from "./mainMessages.ts";
import {
  makeThreadNotifications,
  type CollaborationRoomNotificationBridge,
  type ThreadNotificationInput,
} from "./threadNotifications.ts";
import { openClawDownload } from "./fileDownload.ts";
import { scopedKey } from "./wire.ts";
import { formatBotTitleContext, makeBotTitleGenerator } from "../botTitleGeneration.ts";

export const toError = mapGatewayError;
const isDiscussionCapability = Schema.is(DiscussionCapability);
const isDiscussionStopReceipt = Schema.is(DiscussionStopReceipt);
const decodeRoomDeliveryResult = Schema.decodeUnknownEffect(RoomDeliveryResult);
const decodeDiscussionProgress = Schema.decodeUnknownEffect(DiscussionProgress);
const roomArtifacts = Schema.decodeUnknownEffect(
  Schema.Struct({
    artifacts: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        type: Schema.String,
        title: Schema.String,
        sessionKey: Schema.optional(Schema.String),
        runId: Schema.optional(Schema.String),
        mimeType: Schema.optional(Schema.String),
        sizeBytes: Schema.optional(Schema.Number),
        download: Schema.Struct({ mode: Schema.String }),
      }),
    ),
  }),
);
const usagePublication = Schema.Struct({
  agentId: Schema.String,
  usageUpdatedAt: Schema.Number,
  usageRefreshFailed: Schema.optionalKey(Schema.Boolean),
});
const isUsagePublication = Schema.is(usagePublication);
const readUsagePublication = Schema.decodeUnknownSync(usagePublication);
const decodePanelJson = Schema.decodeUnknownEffect(Schema.Json);
const decodeCanvasDocumentView = Schema.decodeUnknownEffect(
  Schema.Struct({
    html: Schema.String,
    embedSandbox: Schema.optionalKey(Schema.Literals(["strict", "scripts", "trusted"])),
  }),
);
const panelJson = (value: unknown) =>
  decodePanelJson(value).pipe(Effect.mapError(() => new OpenClawError({ reason: "unsupported" })));
const storedBinding = Schema.decodeUnknownEffect(Schema.fromJsonString(Binding));
const storedToken = Schema.decodeUnknownEffect(Schema.fromJsonString(DeviceToken));
const readBinding = (value: Uint8Array) =>
  storedBinding(new TextDecoder().decode(value)).pipe(
    Effect.mapError(() => new OpenClawError({ reason: "invalid" })),
  );
const encodeManagement = Schema.encodeSync(Schema.fromJsonString(OpenClawManage));
const bindingName = "openclaw-binding";
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const remote = <A>(call: () => Promise<A>) => Effect.tryPromise({ try: call, catch: toError });
const emptyDirectory: typeof OpenClawDirectory.Type = {
  state: "unconfigured",
  auth: null,
  bindingId: null,
  url: null,
  consoleUrl: null,
  publicConsoleUrl: null,
  detail: null,
  scopes: [],
  agents: [],
};
type BoundEvent = GatewayEvent & { readonly eventSource?: symbol; readonly eventOrder?: number };
const syncEvent: BoundEvent = { event: "t3.resync" };
const matchesSessionAgent = (event: GatewayEvent, agentId: string) =>
  typeof event.payload === "object" &&
  event.payload !== null &&
  "agentId" in event.payload &&
  event.payload.agentId === agentId;
const matchesSession = (e: GatewayEvent, agentId: string, key: string) => {
  const p = e.payload;
  if (typeof p !== "object" || p === null) return false;
  const session = "sessionKey" in p ? p.sessionKey : "key" in p ? p.key : undefined;
  return session === key && (!("agentId" in p) || !p.agentId || p.agentId === agentId);
};
const inputUpdate = (e: GatewayEvent) =>
  e.event === "session.approval" ||
  e.event === "session.question" ||
  e.event.startsWith("question.") ||
  e.event.startsWith("approval.") ||
  e.event.startsWith("exec.approval.") ||
  e.event.startsWith("plugin.approval.") ||
  e.event.startsWith("openclaw.approval.");
const serverUpdate = (e: GatewayEvent) => e.event === "t3.connection" || e.event === "t3.resync";

function extractRoomRunActivity(chat: typeof OpenClawChat.Type, runId: string) {
  const activity = chat.messages
    .flatMap((m): CollaborationWorkStep[] => {
      if (m.runId !== runId || !m.id.trim()) return [];
      if (m.presentation?.kind === "tool" || m.role === "tool") {
        const tool = m.presentation?.kind === "tool" ? m.presentation : undefined;
        return [
          {
            id: m.id.slice(0, 256),
            ...(m.at > 0 && { at: m.at }),
            kind: "tool",
            text: m.text.slice(0, 8192),
            ...(tool?.title && { title: tool.title.slice(0, 512) }),
            ...(tool?.status && { status: tool.status }),
            ...(tool?.command && { command: tool.command.slice(0, 4096) }),
            ...(tool?.filePath && { filePath: tool.filePath.slice(0, 1024) }),
            ...(tool?.exitCode !== undefined && { exitCode: tool.exitCode }),
            ...(tool?.childSessionKey && { childSessionKey: tool.childSessionKey.slice(0, 1024) }),
          },
        ];
      }
      if (m.presentation?.kind === "reasoning" || m.presentation?.kind === "commentary") {
        return [
          {
            id: m.id.slice(0, 256),
            ...(m.at > 0 && { at: m.at }),
            kind: m.presentation.kind,
            text: m.text.slice(0, 8192),
          },
        ];
      }
      return [];
    })
    .slice(-128);
  const live = chat.liveReplies.find((reply) => reply.runId === runId);
  const thinking = live?.activity?.findLast((entry) => entry.kind === "thinking")?.text;
  const liveTool = live?.activity?.findLast((entry) => entry.kind === "tool")?.name;
  return {
    activity,
    ...(thinking && { thinking: thinking.slice(0, 4096) }),
    ...(live?.thinkingEndedAt !== undefined && { thinkingEndedAt: live.thinkingEndedAt }),
    ...(liveTool && { liveTool: liveTool.slice(0, 128) }),
  };
}

export interface CollaborationRoomBridge extends CollaborationRoomNotificationBridge {
  readonly listRooms: (input: {
    readonly bindingId: string;
    readonly agentIds: ReadonlySet<string>;
  }) => Effect.Effect<ReadonlyArray<OpenClawVisibleSession>>;
}

const make = Effect.gen(function* () {
  let collaborationBridge: CollaborationRoomBridge | null = null;
  const registerCollaborationBridge = (bridge: CollaborationRoomBridge) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        collaborationBridge = bridge;
      }),
      () =>
        Effect.sync(() => {
          if (collaborationBridge === bridge) collaborationBridge = null;
        }),
    );
  const clock = yield* Clock.Clock;
  const secrets = yield* Secrets.ServerSecretStore;
  const runSecret = Effect.runPromiseWith(yield* Effect.context<never>());
  const settings = yield* Settings.ServerSettingsService;
  const enabled = settings.getSettings.pipe(Effect.map((s) => s.botsEnabled));
  const gatewayContext = yield* Effect.context<Effect.Services<typeof readTailscaleStatus>>();
  const work = yield* makeAssignments;
  const threadNotifications = yield* makeThreadNotifications;
  const outbox = yield* makeChatOutbox;
  const { attachmentsDir } = yield* ServerConfig;
  const conversationSidebar = yield* makeConversationSidebar;
  const serviceScope = yield* Effect.scope;
  const titleGenerator = yield* makeBotTitleGenerator;
  const titlingSessions = new Set<string>();
  const digest = yield* Digest.Digest;
  const jobLocks = yield* KeyedLock.make<string>();
  const sql = yield* SqlClient.SqlClient;
  const lock = yield* Semaphore.make(1);
  let active: (ActiveGateway & { readonly eventSource: symbol }) | null = null;
  let loaded = false;
  const listeners = new Set<(event: BoundEvent) => void>();
  let nextEventOrder = 0;
  const publish = (event: BoundEvent) => {
    const stamped = { ...event, eventOrder: ++nextEventOrder };
    for (const visit of listeners) visit(stamped);
  };
  const gate = enabled.pipe(
    Effect.mapError(() => new OpenClawError({ reason: "forbidden" })),
    Effect.flatMap((on) =>
      on ? Effect.void : Effect.fail(new OpenClawError({ reason: "forbidden" })),
    ),
  );
  const open = Effect.fn("OpenClawBots.connect")(function* (binding: Binding) {
    const eventSource = Symbol(binding.id);
    const name = "openclaw-device-" + binding.id;
    const saved = yield* secrets.get(name);
    const token = Option.isSome(saved)
      ? yield* storedToken(new TextDecoder().decode(saved.value)).pipe(
          Effect.mapError(() => new OpenClawError({ reason: "invalid" })),
        )
      : null;
    if (token && binding.credential)
      yield* secrets.set(bindingName, bytes({ ...binding, credential: null }));
    const tailscale = new URL(binding.url).hostname.endsWith(".ts.net")
      ? yield* readTailscaleStatus.pipe(
          Effect.provideContext(gatewayContext),
          Effect.orElseSucceed(() => null),
        )
      : null;
    const local = isLocalHostGateway(
      binding.url,
      yield* HostProcess.Hostname,
      tailscale?.running ? tailscale.magicDnsName : null,
    );
    const gateway = yield* remote(() =>
      connectGateway(
        binding,
        token,
        (next) =>
          runSecret(
            next
              ? secrets
                  .set(name, bytes(next))
                  .pipe(
                    Effect.andThen(
                      binding.credential
                        ? secrets.set(bindingName, bytes({ ...binding, credential: null }))
                        : Effect.void,
                    ),
                  )
              : secrets.remove(name),
          ),
        (event) => publish({ ...event, eventSource }),
        local,
      ),
    );
    return {
      eventSource,
      gateway,
      operations: makeOpenClawOperations(gateway.request, () => gateway.scopes, {
        attachmentsDir,
        clock,
        supports: gateway.supports,
        attachmentLimits: () => gateway.attachmentLimits,
      }),
    };
  });
  const get = lock.withPermit(
    Effect.gen(function* () {
      if (!loaded) {
        const record = yield* secrets.get(bindingName);
        if (Option.isSome(record)) active = yield* open(yield* readBinding(record.value));
        loaded = true;
      }
      return active;
    }),
  );
  const selected = Effect.fn("OpenClawBots.select")(function* (id: string) {
    yield* gate;
    const a = yield* get;
    if (!a) return yield* new OpenClawError({ reason: "unconfigured" });
    if (a.gateway.binding.id !== id) return yield* new OpenClawError({ reason: "conflict" });
    return a;
  });
  const close = Effect.fn("OpenClawBots.close")(function* () {
    const previous = active;
    active = null;
    if (previous) yield* remote(() => previous.gateway.close());
  });
  yield* Effect.addFinalizer(() => close().pipe(Effect.ignore));
  const configure = Effect.fn("OpenClawBots.configure")(function* (
    input: typeof OpenClawConfigure.Type,
  ) {
    if (input.kind === "probe") {
      yield* gate;
      const url = yield* Effect.try({ try: () => gatewayHealthUrl(input.url), catch: toError });
      const response = yield* HttpClient.head(url).pipe(
        Effect.provideService(FetchHttpClient.RequestInit, {
          redirect: "error",
          credentials: "omit",
        }),
        Effect.provide(FetchHttpClient.layer),
        Effect.timeout("5 seconds"),
        Effect.mapError(() => new OpenClawError({ reason: "unavailable" })),
      );
      if (response.status < 200 || response.status >= 300)
        return yield* new OpenClawError({ reason: "unavailable" });
      return;
    }
    if (input.kind === "createAgent") {
      const a = yield* selected(input.bindingId);
      yield* remote(() => a.operations.createAgent(input));
      publish({ event: "agents.changed" });
      return;
    }
    yield* gate;
    yield* get.pipe(
      Effect.catchIf(
        (error) => input.kind === "connect" && isOpenClawError(error) && error.reason === "invalid",
        () => Effect.succeed(null),
      ),
    );
    yield* lock.withPermit(
      Effect.gen(function* () {
        const previous = active?.gateway.binding ?? null;
        if (input.kind === "disconnect") {
          if (previous?.id !== input.bindingId)
            return yield* new OpenClawError({ reason: "conflict" });
          yield* close();
          loaded = false;
          yield* secrets.remove(bindingName);
          yield* secrets.remove("openclaw-device-" + input.bindingId);
          loaded = true;
        } else {
          const binding = yield* Effect.try({
            try: () => createBinding(input, previous),
            catch: toError,
          });
          yield* close();
          loaded = false;
          // A successful pairing retires the bootstrap credential, including while stopAndWait drains.
          const stored =
            previous?.id === binding.id && !input.credential
              ? yield* secrets.get(bindingName)
              : Option.none();
          const next = Option.isSome(stored)
            ? {
                ...binding,
                credential: (yield* readBinding(stored.value)).credential,
              }
            : binding;
          yield* secrets.set(bindingName, bytes(next));
          if (previous && (previous.id !== binding.id || input.credential !== undefined))
            yield* secrets.remove("openclaw-device-" + previous.id);
          active = yield* open(next);
          loaded = true;
        }
        publish({ event: "t3.connection" });
      }),
    );
  });
  const events = (accept: (e: BoundEvent) => boolean, coalesce: boolean | "each" = true) =>
    Stream.callback<BoundEvent>(
      (queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const visit = (e: BoundEvent) => {
              if (!accept(e) || Queue.offerUnsafe(queue, e) || !Queue.isFullUnsafe(queue)) return;
              // A dropped terminal frame must still replace the projected run, even if no further events arrive.
              while (Queue.sizeUnsafe(queue) > 0) Queue.takeUnsafe(queue);
              Queue.offerUnsafe(queue, syncEvent);
            };
            listeners.add(visit);
            Queue.offerUnsafe(queue, syncEvent);
            return visit;
          }),
          (visit) =>
            Effect.sync(() => {
              listeners.delete(visit);
            }),
        ),
      coalesce === "each"
        ? undefined
        : coalesce
          ? { bufferSize: 1, strategy: "sliding" }
          : { bufferSize: 256 },
    );
  const rosterChanged = (e: GatewayEvent) =>
    serverUpdate(e) ||
    e.event === "agents.changed" ||
    e.event === "agent.identity.changed" ||
    e.event === "config.changed" ||
    e.event === "t3.managed";
  const mainMessages = Stream.unwrap(
    Effect.gen(function* () {
      const resolveAvatar = makeBotPushAvatarResolver();
      const runs = trackMainMessageRuns();
      const warmer = yield* FiberHandle.make<void>();
      const noAvatar: PrivateBotPushAvatar = { kind: "none" };
      let owner: ActiveGateway | null = null;
      let roster: Awaited<ReturnType<ActiveGateway["operations"]["agents"]>> | undefined;
      const subscriptions = new Map<string, { key: string; stop: () => void }>();
      const release = () => {
        for (const { stop } of subscriptions.values()) stop();
        subscriptions.clear();
        runs.clear();
        roster = undefined;
      };
      return events((event) => {
        if (rosterChanged(event)) {
          roster = undefined;
          return true;
        }
        const message = readMessageEvent(event);
        return (
          message !== null &&
          (roster === undefined || mainMessageAgent(roster, message) !== undefined)
        );
      }, "each").pipe(
        Stream.mapEffect(
          Effect.fnUntraced(
            function* (event) {
              const gateway = (yield* enabled) ? yield* get : null;
              if (gateway !== owner) release();
              owner = gateway;
              if (
                !gateway ||
                gateway.gateway.status().state !== "ready" ||
                !openClawAllows(gateway.gateway.scopes, "read")
              ) {
                release();
                return null;
              }
              if (!roster || rosterChanged(event)) {
                roster = yield* remote(() => gateway.operations.agents({ avatars: "roster" }));
                if (active !== gateway) return null;
                yield* FiberHandle.run(
                  warmer,
                  Effect.forEach(
                    roster.filter(
                      (agent) =>
                        agent.avatar?.kind === "image" && agent.avatar.url.startsWith("data:"),
                    ),
                    (agent) => remote(() => resolveAvatar(agent.avatar)).pipe(Effect.ignore),
                    { concurrency: 2, discard: true },
                  ),
                );
                const current = new Set(roster.map((agent) => agent.id));
                for (const agent of roster) {
                  const previous = subscriptions.get(agent.id);
                  if (previous?.key === agent.mainSessionKey) continue;
                  previous?.stop();
                  subscriptions.set(agent.id, {
                    key: agent.mainSessionKey,
                    stop: gateway.gateway.watchSession(agent.id, agent.mainSessionKey),
                  });
                }
                for (const [id, { stop }] of subscriptions) {
                  if (current.has(id)) continue;
                  stop();
                  subscriptions.delete(id);
                }
              }
              if (event.eventSource !== gateway.eventSource) return null;
              const candidate = readMessageEvent(event);
              if (!candidate) return null;
              const agent = mainMessageAgent(roster, candidate);
              if (!agent) return null;
              const reply = runs.candidate(gateway.gateway.binding.id, agent.id, candidate);
              return reply ? { gateway, agent, candidate: reply } : null;
            },
            Effect.catch(() =>
              Effect.logWarning("Could not read the OpenClaw notification directory").pipe(
                Effect.as(null),
              ),
            ),
          ),
        ),
        Stream.filter((value) => value !== null),
        Stream.groupByKey(
          ({ gateway, agent, candidate }) =>
            `${gateway.gateway.binding.id}/${agent.id}/${candidate.sessionKey}`,
          {
            idleTimeToLive: "1 minute",
          },
        ),
        Stream.flatMap(
          ([, replies]) =>
            replies.pipe(
              Stream.mapEffect(
                Effect.fnUntraced(
                  function* ({ gateway, agent, candidate }) {
                    const bindingId = gateway.gateway.binding.id;
                    if (
                      candidate.kind === "completed" &&
                      runs.wasSent(bindingId, agent.id, candidate)
                    )
                      return null;
                    const now = yield* Clock.currentTimeMillis;
                    const readTerminal = (
                      event: Extract<typeof candidate, { kind: "completed" }>,
                    ) =>
                      remote(() =>
                        gateway.operations.completedRunResult(
                          {
                            agentId: agent.id,
                            sessionKey: event.sessionKey,
                            sessionId: event.sessionId,
                            runId: event.runId,
                          },
                          event.publication,
                        ),
                      );
                    const terminal =
                      candidate.kind === "posted"
                        ? Effect.succeed(candidate)
                        : (candidate.publication === "chat.final"
                            ? readTerminal(candidate).pipe(
                                Effect.timeoutOrElse({
                                  duration: "200 millis",
                                  orElse: () =>
                                    Effect.succeed({ status: "unavailable", preview: "" } as const),
                                }),
                              )
                            : readTerminal(candidate).pipe(
                                Effect.retry({
                                  times: 2,
                                  schedule: Schedule.spaced("100 millis"),
                                  while: (error) => error.reason === "unavailable",
                                }),
                                Effect.repeat({
                                  times: 2,
                                  schedule: Schedule.spaced("100 millis"),
                                  while: (result) =>
                                    result.status === "running" || result.status === "unavailable",
                                }),
                              )
                          ).pipe(Effect.map((result) => ({ ...candidate, result })));
                    const avatar = remote(async () =>
                      resolveAvatar(await gateway.operations.agentAvatar(agent.id)),
                    ).pipe(
                      Effect.orElseSucceed(() => noAvatar),
                      Effect.timeoutOrElse({
                        duration: "200 millis",
                        orElse: () => Effect.succeed(noAvatar),
                      }),
                    );
                    const [resolved, image] = yield* Effect.all([terminal, avatar], {
                      concurrency: 2,
                    });
                    if (active !== gateway || !openClawAllows(gateway.gateway.scopes, "read"))
                      return null;
                    const reply = openClawMainMessage(bindingId, agent, resolved, now, image);
                    if (reply && candidate.kind === "completed")
                      runs.markSent(bindingId, agent.id, candidate);
                    return reply;
                  },
                  Effect.catch(() =>
                    Effect.logWarning("Could not read an OpenClaw main conversation reply").pipe(
                      Effect.as(null),
                    ),
                  ),
                ),
              ),
            ),
          { concurrency: "unbounded" },
        ),
        Stream.filter((message) => message !== null),
        Stream.ensuring(Effect.sync(release)),
      );
    }),
  );

  const directory = yield* Stream.suspend(() => {
    const activity = makeOpenClawActivity();
    let pendingInput = new Map<string, Set<string>>();
    let roster: Awaited<ReturnType<ActiveGateway["operations"]["agents"]>> | undefined;
    let needsSnapshot = true;
    let owner: ActiveGateway | null = null;
    return events(
      (e) =>
        rosterChanged(e) ||
        inputUpdate(e) ||
        e.event === "sessions.changed" ||
        e.event === "session.message" ||
        e.event === "t3.source" ||
        e.event === "t3.projectSession.changed" ||
        e.event === "t3.session.changed",
      false,
    ).pipe(
      Stream.mapEffect(
        Effect.fnUntraced(function* (event): Effect.fn.Return<
          typeof OpenClawDirectory.Type,
          OpenClawError
        > {
          yield* gate;
          const a = yield* get.pipe(Effect.mapError(toError));
          if (owner !== a) {
            roster = undefined;
            needsSnapshot = true;
            pendingInput.clear();
            owner = a;
          }
          const readLinked = (onlineBindingId: string | null) =>
            work
              .linkedSessions(
                onlineBindingId,
                (agentId, sessionKey) =>
                  pendingInput.get(agentId)?.has(sessionKey)
                    ? "needs_you"
                    : activity.sessionStatus(agentId, sessionKey),
                activity.sessionTimes,
              )
              .pipe(
                Effect.mapError(toError),
                Effect.map((sessions) => ({
                  projectSessions: sessions.filter((session) => session.sourceThreadId !== null),
                  nativeProjectSessions: sessions.filter(
                    (session) => session.sourceThreadId === null,
                  ),
                })),
              );
          if (!a) {
            return { ...emptyDirectory, ...(yield* readLinked(null)) };
          }
          const status = a.gateway.status();
          if (status.state !== "ready") {
            needsSnapshot = true;
            return { ...status, agents: [], ...(yield* readLinked(null)) };
          }
          const directory = yield* remote(async () => {
            const reload = rosterChanged(event) || !roster;
            if (reload) roster = await a.operations.agents({ avatars: true });
            if (
              reload ||
              needsSnapshot ||
              (!inputUpdate(event) &&
                event.event !== "t3.projectSession.changed" &&
                !activity.apply(event.payload, a.operations.observeHookSession))
            ) {
              needsSnapshot = true;
              await activity.load(a.gateway.request, a.operations.observeHookSession);
              needsSnapshot = false;
            }
            if (reload || inputUpdate(event) || event.event === "t3.session.changed") {
              pendingInput = await a.operations.pendingSessions();
            }
            return {
              ...status,
              agents: (roster ?? []).map((agent) => {
                const sessionKey = agent.mainSessionKey ?? `agent:${agent.id}:main`;
                const pending = pendingInput.get(agent.id);
                const pendingSessionKeys = [...(pending ?? [])].filter(
                  (key) => key !== sessionKey && isOpenClawIndependentChatKey(key),
                );
                const status = pending?.has(sessionKey)
                  ? "needs_you"
                  : activity.sessionStatus(agent.id, sessionKey);
                return {
                  ...agent,
                  ...(activity.agentRunning(agent.id) ? { running: true } : {}),
                  ...(pendingSessionKeys.length ? { pendingSessionKeys } : {}),
                  ...(status ? { activity: { kind: status, sessionKey }, mainStatus: status } : {}),
                };
              }),
            };
          }).pipe(
            Effect.catch((error) =>
              Effect.succeed({ ...status, agents: roster ?? [], detail: error.message }),
            ),
          );
          return {
            ...directory,
            ...(yield* readLinked(status.bindingId)),
          };
        }),
      ),
    );
  }).pipe(
    Stream.changesWith(Schema.toEquivalence(OpenClawDirectory)),
    Stream.share({ capacity: 1, replay: 1 }),
  );
  const watch = <A>(
    id: string,
    accept: (e: GatewayEvent) => boolean,
    read: (o: ActiveGateway["operations"]) => Promise<A>,
  ) =>
    events((e) => serverUpdate(e) || accept(e)).pipe(
      Stream.mapEffect(
        Effect.fnUntraced(function* () {
          const a = yield* selected(id);
          if (a.gateway.status().state !== "ready") return Option.none<A>();
          return Option.some(yield* remote(() => read(a.operations)));
        }),
      ),
      Stream.filter(Option.isSome),
      Stream.map((x) => x.value),
    );
  const sessions = (input: typeof OpenClawSessionsInput.Type) => {
    const pages = watch(
      input.bindingId,
      (e) =>
        e.event === "sessions.changed" ||
        e.event === "t3.session.changed" ||
        e.event === "t3.projectSession.changed",
      (o) => o.sessions(input),
    );
    const preferences = events(
      (e) =>
        serverUpdate(e) ||
        (e.event === "t3.conversation.sidebar" && matchesSessionAgent(e, input.agentId)),
    ).pipe(Stream.mapEffect(() => conversationSidebar.list(input).pipe(Effect.mapError(toError))));
    if (input.conversationMainKey === undefined) {
      return Stream.zipLatestWith(pages, preferences, (page, sidebar) => {
        const titles = new Map(
          sidebar.flatMap((item) => (item.title ? [[item.key, item.title]] : [])),
        );
        if (titles.size === 0) return page;
        return {
          ...page,
          sessions: page.sessions.map((session) => ({
            ...session,
            title: titles.get(session.key) ?? session.title,
          })),
        };
      });
    }
    return Stream.zipLatestWith(pages, preferences, (page, sidebar) => ({ ...page, sidebar }));
  };
  const jobUpdate = (e: GatewayEvent) =>
    e.event === "cron" || e.event.startsWith("cron.") || e.event === "t3.managed";
  const jobs = (input: typeof OpenClawJobsInput.Type) =>
    watch(input.bindingId, jobUpdate, (o) => o.jobs(input));
  const runHistory = (input: typeof OpenClawRunHistoryInput.Type) =>
    watch(input.bindingId, jobUpdate, (o) => o.runHistory(input));
  const runs = (input: typeof OpenClawRunsInput.Type) =>
    watch(input.bindingId, jobUpdate, (o) => o.runs(input));
  const manageUpdate = (e: GatewayEvent) =>
    e.event === "t3.managed" ||
    e.event.startsWith("skills.") ||
    e.event === "config.changed" ||
    e.event.startsWith("agents.files.");
  const controls = (input: typeof OpenClawControlsInput.Type) =>
    watch(
      input.bindingId,
      (e) =>
        manageUpdate(e) ||
        e.event === "t3.session.settings" ||
        e.event === "chat.metadata.changed" ||
        (e.event === "sessions.changed" &&
          !!input.sessionKey &&
          matchesSession(e, input.agentId, input.sessionKey)),
      (o) => o.controls(input),
    );
  const setSession = Effect.fn("OpenClawBots.setSession")(function* (
    input: typeof OpenClawSetSession.Type,
  ) {
    const a = yield* selected(input.bindingId);
    const receipt = yield* remote(() => a.operations.setSession(input));
    publish({
      event: "t3.session.settings",
      payload: { agentId: input.agentId, sessionKey: input.sessionKey },
    });
    return receipt;
  });
  const skills = (input: typeof OpenClawAgentRef.Type) =>
    watch(input.bindingId, manageUpdate, (o) => o.skills(input));
  const file = (input: typeof OpenClawFileInput.Type) =>
    watch(input.bindingId, manageUpdate, (o) => o.file(input));
  const chat = (input: typeof OpenClawChatInput.Type, includePending: boolean) =>
    Stream.suspend(() => {
      let attached: ActiveGateway | null = null;
      let release: undefined | (() => void);
      const seq = new Map<string, number>();
      const activitySeq = new Map<string, number>();
      const completedActivityRuns = new Set<string>();
      const nextThinkingAt = new Map<string, number>();
      const snapshotLiveText = new Map<string, string>();
      let snapshotWatermark = 0;
      let snapshotCompletedAt = 0;
      const accept = (e: GatewayEvent) =>
        serverUpdate(e) ||
        (includePending && inputUpdate(e)) ||
        matchesSession(e, input.agentId, input.sessionKey);
      return events(accept, false).pipe(
        Stream.mapEffect(
          Effect.fnUntraced(function* (event): Effect.fn.Return<
            Option.Option<typeof OpenClawChatUpdate.Type>,
            OpenClawError
          > {
            const a = yield* selected(input.bindingId).pipe(Effect.mapError(toError));
            if (a.gateway.status().state !== "ready") {
              seq.clear();
              snapshotLiveText.clear();
              return Option.none();
            }
            if (serverUpdate(event)) {
              seq.clear();
              activitySeq.clear();
              completedActivityRuns.clear();
              nextThinkingAt.clear();
              snapshotLiveText.clear();
            }
            if (a !== attached) {
              release?.();
              release = a.gateway.watchSession(input.agentId, input.sessionKey);
              attached = a;
            }
            const eventOrder = event.eventOrder ?? 0;
            if (event.event === "agent") {
              if (input.before || (eventOrder > 0 && eventOrder <= snapshotWatermark))
                return Option.none();
              const delta = readOpenClawLiveActivity(event.payload);
              if (
                !delta ||
                completedActivityRuns.has(delta.runId) ||
                (delta.seq != null && delta.seq <= (activitySeq.get(delta.runId) ?? -1))
              )
                return Option.none();
              if (delta.seq != null) activitySeq.set(delta.runId, delta.seq);
              if (delta.change.kind === "thinking" && delta.at != null && delta.change.text) {
                if (delta.at < (nextThinkingAt.get(delta.runId) ?? 0)) return Option.none();
                nextThinkingAt.set(delta.runId, delta.at + 250);
              }
              return Option.some({
                kind: "progress",
                runId: delta.runId,
                text: "",
                replace: false,
                activity: delta.change,
                ...(delta.at != null && { startedAt: delta.at }),
              });
            }
            if (event.event === "chat") {
              const delta = openClawChatEvent(event.payload);
              if (delta?.state === "delta" && !input.before) {
                if (
                  completedActivityRuns.has(delta.runId) ||
                  delta.seq <= (seq.get(delta.runId) ?? -1)
                )
                  return Option.none();
                seq.set(delta.runId, delta.seq);
                if (eventOrder > 0 && eventOrder <= snapshotWatermark) return Option.none();
                if (eventOrder > 0 && eventOrder <= snapshotCompletedAt) {
                  const snapText = snapshotLiveText.get(delta.runId);
                  if (snapText !== undefined) {
                    if (
                      delta.replace &&
                      snapText.length >= delta.deltaText.length &&
                      snapText.startsWith(delta.deltaText)
                    )
                      return Option.none();
                    if (
                      !delta.replace &&
                      delta.deltaText.length >= 4 &&
                      snapText.endsWith(delta.deltaText)
                    )
                      return Option.none();
                  }
                }
                snapshotLiveText.delete(delta.runId);
                return Option.some({
                  kind: "progress",
                  runId: delta.runId,
                  text: delta.deltaText,
                  observedAt: yield* Clock.currentTimeMillis,
                  replace: delta.replace,
                });
              }
              if (delta?.state === "delta") return Option.none();
              if (delta) {
                seq.delete(delta.runId);
                snapshotLiveText.delete(delta.runId);
                if (delta.state !== "status") {
                  completedActivityRuns.add(delta.runId);
                  if (completedActivityRuns.size > 64)
                    completedActivityRuns.delete(completedActivityRuns.values().next().value!);
                  activitySeq.delete(delta.runId);
                  nextThinkingAt.delete(delta.runId);
                }
              }
            } else if (
              !(
                serverUpdate(event) ||
                inputUpdate(event) ||
                [
                  "session.message",
                  "sessions.changed",
                  "progressCard.changed",
                  "t3.session.ready",
                  "t3.session.changed",
                  "t3.outbox.changed",
                  "t3.session.failure",
                ].includes(event.event)
              )
            )
              return Option.none();
            const snapshotRequestedAt = nextEventOrder;
            const native = yield* remote(() => a.operations.chat(input, includePending));
            const withAssignments = yield* work
              .presentChat(input, native)
              .pipe(Effect.mapError(toError));
            const snapshot = yield* threadNotifications
              .presentChat(input, withAssignments)
              .pipe(Effect.mapError(toError));
            const waiting =
              includePending && !input.before && snapshot.sessionId
                ? yield* outbox
                    .listing({ ...input, sessionId: snapshot.sessionId })
                    .pipe(Effect.mapError(toError))
                : [];
            const activeRunIds = snapshot.activeRunIds.filter(
              (id) => !completedActivityRuns.has(id),
            );
            const liveReplies = snapshot.liveReplies.filter(
              (reply) => !completedActivityRuns.has(reply.runId),
            );
            snapshotWatermark = Math.max(snapshotWatermark, snapshotRequestedAt);
            snapshotCompletedAt = Math.max(snapshotCompletedAt, nextEventOrder);
            snapshotLiveText.clear();
            for (const reply of liveReplies) {
              if (reply.text) snapshotLiveText.set(reply.runId, reply.text);
            }
            return Option.some({
              kind: "snapshot",
              chat: {
                ...snapshot,
                activeRunIds,
                active:
                  snapshot.active && (!snapshot.activeRunIds.length || activeRunIds.length > 0),
                liveReplies,
                pendingInputs: includePending ? (snapshot.pendingInputs ?? []) : [],
                outbox: waiting,
              },
            });
          }),
        ),
        Stream.filter(Option.isSome),
        Stream.map((x) => x.value),
        Stream.ensuring(Effect.sync(() => release?.())),
      );
    });
  const scheduleSessionAutoTitle = (input: {
    readonly bindingId: string;
    readonly agentId: string;
    readonly sessionKey: string;
    readonly message: string;
    readonly attachments?: ReadonlyArray<ChatAttachment> | undefined;
    readonly projectId?: ProjectId | null | undefined;
    readonly isIndependent: boolean;
    readonly isProject: boolean;
  }) => {
    const lockKey = `${input.bindingId}:${input.agentId}:${input.sessionKey}`;
    if (!titleGenerator.available || titlingSessions.has(lockKey)) return Effect.void;
    titlingSessions.add(lockKey);
    const ref = {
      bindingId: input.bindingId,
      agentId: input.agentId,
      sessionKey: input.sessionKey,
    };
    return titleGenerator
      .generate({
        message: input.message,
        ...(input.attachments ? { attachments: input.attachments } : {}),
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        retry: true,
      })
      .pipe(
        Effect.flatMap((title) => {
          if (!title) return Effect.void;
          return Effect.gen(function* () {
            let updated = false;
            if (input.isIndependent) {
              if (yield* conversationSidebar.setTitle(ref, title, "auto", true)) {
                updated = true;
                publish({ event: "t3.conversation.sidebar", payload: { agentId: input.agentId } });
              }
            }
            if (input.isProject) {
              if (yield* work.sidebar.setTitle(ref, title, "auto", true)) {
                updated = true;
                publish({
                  event: "t3.projectSession.changed",
                  payload: { agentId: input.agentId, sessionKey: input.sessionKey },
                });
              }
            }
            if (updated) {
              publish({
                event: "t3.session.changed",
                payload: { agentId: input.agentId, sessionKey: input.sessionKey },
              });
            }
          });
        }),
        Effect.catchCause((cause) =>
          Effect.logDebug("OpenClaw session title generation skipped", cause),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            titlingSessions.delete(lockKey);
          }),
        ),
        Effect.forkIn(serviceScope),
        Effect.asVoid,
      );
  };
  const operate = Effect.fn("OpenClawBots.operate")(function* (input: typeof OpenClawOperate.Type) {
    const a = yield* selected(input.bindingId);
    if (input.kind === "outbox") {
      yield* Effect.try({ try: () => scopedKey(input.agentId, input.sessionKey), catch: toError });
      if (!openClawAllows(a.gateway.scopes, "chat"))
        return yield* new OpenClawError({ reason: "forbidden" });
      yield* outbox.change(a, input).pipe(Effect.mapError(toError));
      const target = { agentId: input.agentId, sessionKey: input.sessionKey };
      publish({ event: "t3.outbox.wake", payload: target });
      publish({ event: "t3.outbox.changed", payload: target });
      return { sessionId: input.sessionId, sessionKey: input.sessionKey, runId: null };
    }
    if (input.kind === "organize") {
      yield* Effect.try({ try: () => scopedKey(input.agentId, input.sessionKey), catch: toError });
      if (!isOpenClawIndependentChatKey(input.sessionKey)) {
        const agents = yield* remote(() => a.operations.agents());
        if (
          !agents.some(
            (agent) => agent.id === input.agentId && agent.mainSessionKey === input.sessionKey,
          )
        )
          return yield* new OpenClawError({ reason: "missing" });
      }
      yield* conversationSidebar.organize(input).pipe(Effect.mapError(toError));
      publish({ event: "t3.conversation.sidebar", payload: { agentId: input.agentId } });
      return { sessionKey: input.sessionKey, sessionId: null, runId: null };
    }
    if (input.kind === "rename") {
      yield* Effect.try({ try: () => scopedKey(input.agentId, input.sessionKey), catch: toError });
      yield* conversationSidebar
        .setTitle(input, input.title, "manual")
        .pipe(Effect.mapError(toError));
      yield* work.sidebar.setTitle(input, input.title, "manual").pipe(Effect.mapError(toError));
      publish({ event: "t3.conversation.sidebar", payload: { agentId: input.agentId } });
      publish({
        event: "t3.projectSession.changed",
        payload: { agentId: input.agentId, sessionKey: input.sessionKey },
      });
      publish({
        event: "t3.session.changed",
        payload: { agentId: input.agentId, sessionKey: input.sessionKey },
      });
      return { sessionKey: input.sessionKey, sessionId: null, runId: null };
    }
    if (input.kind === "regenerateTitle") {
      yield* Effect.try({ try: () => scopedKey(input.agentId, input.sessionKey), catch: toError });
      const native = yield* remote(() =>
        a.operations.chat(
          {
            bindingId: input.bindingId,
            agentId: input.agentId,
            sessionKey: input.sessionKey,
            limit: 30,
          },
          false,
        ),
      );
      const withAssignments = yield* work
        .presentChat(
          { bindingId: input.bindingId, agentId: input.agentId, sessionKey: input.sessionKey },
          native,
        )
        .pipe(Effect.mapError(toError));
      const snapshot = yield* threadNotifications
        .presentChat(
          { bindingId: input.bindingId, agentId: input.agentId, sessionKey: input.sessionKey },
          withAssignments,
        )
        .pipe(Effect.mapError(toError));
      const context = formatBotTitleContext(
        snapshot.messages.flatMap((entry) =>
          entry.role === "user" || entry.role === "assistant"
            ? [{ role: entry.role, text: entry.text }]
            : [],
        ),
      );
      if (!context) return yield* new OpenClawError({ reason: "invalid" });
      const projectInfo = yield* work.sidebar.projectInfo(input).pipe(Effect.mapError(toError));
      const storedTitle = yield* conversationSidebar.getTitle(input).pipe(Effect.mapError(toError));
      const nextTitle = yield* titleGenerator
        .generate({
          message: context,
          projectId: projectInfo?.project_id ?? null,
          ...(storedTitle || projectInfo?.title
            ? { previousTitle: (storedTitle ?? projectInfo?.title)! }
            : {}),
        })
        .pipe(Effect.mapError(() => new OpenClawError({ reason: "unavailable" })));
      if (nextTitle) {
        yield* conversationSidebar
          .setTitle(input, nextTitle, "auto")
          .pipe(Effect.mapError(toError));
        if (projectInfo) {
          yield* work.sidebar.setTitle(input, nextTitle, "auto").pipe(Effect.mapError(toError));
          publish({
            event: "t3.projectSession.changed",
            payload: { agentId: input.agentId, sessionKey: input.sessionKey },
          });
        }
        publish({ event: "t3.conversation.sidebar", payload: { agentId: input.agentId } });
        publish({
          event: "t3.session.changed",
          payload: { agentId: input.agentId, sessionKey: input.sessionKey },
        });
      }
      return { sessionKey: input.sessionKey, sessionId: null, runId: null };
    }
    if (input.kind === "create" && input.project) {
      if (!openClawAllows(a.gateway.scopes, "chat"))
        return yield* new OpenClawError({ reason: "forbidden" });
      const created = yield* work.createProjectSession(a, input).pipe(Effect.mapError(toError));
      publish({
        event: "t3.projectSession.changed",
        payload: { agentId: input.agentId, sessionKey: created.sessionKey },
      });
      publish({
        event: "t3.session.changed",
        payload: { agentId: input.agentId, sessionKey: created.sessionKey },
      });
      return created;
    }
    const sentAt = yield* Clock.currentTimeMillis;
    const preparedInput =
      input.kind === "send"
        ? yield* work.prepareProjectSend(input).pipe(Effect.mapError(toError))
        : input;
    const resumesQueue =
      preparedInput.kind === "send" &&
      preparedInput.resumeQueue === true &&
      preparedInput.queueMode !== "steer";
    const result = yield* (preparedInput.kind === "stop" || preparedInput.kind === "stopAll") &&
    preparedInput.sessionId
      ? outbox
          .stop(a, { ...preparedInput, sessionId: preparedInput.sessionId })
          .pipe(Effect.mapError(toError))
      : preparedInput.kind === "send" && resumesQueue && preparedInput.sessionId
        ? outbox
            .send(a, { ...preparedInput, sessionId: preparedInput.sessionId })
            .pipe(Effect.mapError(toError))
        : remote(() => a.operations.operate(preparedInput));
    if (resumesQueue && result.sessionId) {
      publish({
        event: "t3.outbox.wake",
        payload: { agentId: input.agentId, sessionKey: result.sessionKey },
      });
    }
    if (input.kind === "send") {
      yield* work.sidebar
        .recordSend(input, `send:${input.requestId}`, sentAt)
        .pipe(Effect.mapError(toError));
      const isIndependent = isOpenClawIndependentChatKey(input.sessionKey);
      const independentEligible =
        isIndependent &&
        (yield* conversationSidebar.titleEligible(input).pipe(Effect.orElseSucceed(() => false)));
      const projectInfo = yield* work.sidebar
        .projectInfo(input)
        .pipe(Effect.orElseSucceed(() => null));
      const projectEligible = projectInfo !== null && projectInfo.title_source === null;
      if (independentEligible || projectEligible) {
        yield* scheduleSessionAutoTitle({
          bindingId: input.bindingId,
          agentId: input.agentId,
          sessionKey: input.sessionKey,
          message: input.text,
          attachments: input.attachments,
          projectId: projectInfo?.project_id ?? null,
          isIndependent: independentEligible,
          isProject: projectEligible,
        });
      }
    }
    if (input.kind === "fork") {
      if (isOpenClawProjectSessionKey(result.sessionKey)) {
        const cloned = yield* work
          .forkProjectSession({
            bindingId: input.bindingId,
            agentId: input.agentId,
            parentSessionKey: input.sessionKey,
            sessionKey: result.sessionKey,
            sessionId: result.sessionId,
            title: input.title,
          })
          .pipe(Effect.mapError(toError));
        if (cloned) {
          publish({
            event: "t3.projectSession.changed",
            payload: { agentId: input.agentId, sessionKey: result.sessionKey },
          });
        }
      } else if (input.title) {
        yield* conversationSidebar
          .setTitle(
            {
              bindingId: input.bindingId,
              agentId: input.agentId,
              sessionKey: result.sessionKey,
            },
            input.title,
            "manual",
          )
          .pipe(Effect.mapError(toError));
        publish({ event: "t3.conversation.sidebar", payload: { agentId: input.agentId } });
      }
    }
    publish({
      event: "t3.session.changed",
      payload: { agentId: input.agentId, sessionKey: result.sessionKey },
    });
    return result;
  });
  const settleProjectSession = Effect.fn("OpenClawBots.settleProjectSession")(function* (
    input: typeof OpenClawProjectSessionSettle.Type,
  ) {
    yield* gate;
    yield* work.sidebar.setSettled(input).pipe(Effect.mapError(toError));
    publish({
      event: "t3.projectSession.changed",
      payload: { agentId: input.agentId, sessionKey: input.sessionKey },
    });
  });
  const collaborationStatus = Effect.fn("OpenClawBots.collaborationStatus")(function* () {
    yield* gate;
    const a = yield* get;
    if (!a || a.gateway.status().state !== "ready") {
      return { state: "offline" as const, detail: "Connect an OpenClaw Gateway." };
    }
    return yield* remote(() => a.gateway.request("bottega.collaboration.status", {})).pipe(
      Effect.map((value) =>
        isDiscussionCapability(value)
          ? {
              state: "ready" as const,
              detail: null,
              uploads: value.uploads === true,
              stop: value.stop === true,
              agentTools: value.agentTools === true,
            }
          : {
              state: "unsupported" as const,
              detail: "The installed channel does not prove a tool-disabled discussion surface.",
            },
      ),
      Effect.catch((error) =>
        Effect.succeed({
          state: error.reason === "unsupported" ? ("missing" as const) : ("offline" as const),
          detail:
            error.reason === "unsupported"
              ? "Install and enable the Bottega Collaboration channel plugin on this OpenClaw Gateway."
              : error.message,
        }),
      ),
    );
  });
  const peerDiscussions = new Map<
    string,
    {
      owner: string;
      bindingId: string;
      roomId: string;
      agentId: string;
      count: number;
    }
  >();
  const discussionProgress = Effect.fn("OpenClawBots.discussionProgress")(function* (
    bindingId: string,
    target: DiscussionProgressTarget,
    owner?: string,
  ) {
    if (owner !== undefined) {
      const pending = peerDiscussions.get(target.deliveryId);
      if (
        !pending ||
        pending.owner !== owner ||
        pending.bindingId !== bindingId ||
        pending.roomId !== target.roomId ||
        pending.agentId !== target.agentId
      )
        return null;
    }
    const a = yield* selected(bindingId);
    const sessionKey = `agent:${target.agentId}:t3:group:${target.roomId}`;
    const [raw, nativeChat] = yield* Effect.all(
      [
        remote(() => a.gateway.request("bottega.collaboration.progress", target)),
        remote(() =>
          a.operations.chat({ bindingId, agentId: target.agentId, sessionKey, limit: 40 }, true),
        ).pipe(Effect.orElseSucceed(() => null)),
      ],
      { concurrency: 2 },
    );
    const value = yield* decodeDiscussionProgress(raw).pipe(
      Effect.mapError(() => new OpenClawError({ reason: "invalid" })),
    );
    if (
      value &&
      (value.deliveryId !== target.deliveryId ||
        value.roomId !== target.roomId ||
        value.agentId !== target.agentId)
    )
      return yield* new OpenClawError({ reason: "conflict" });
    if (!value || !nativeChat) return value;
    const liveRun = extractRoomRunActivity(nativeChat, target.deliveryId);
    const activeTool = value.tool ?? liveRun.liveTool;
    return {
      ...value,
      ...(nativeChat.sessionId !== undefined && { sessionId: nativeChat.sessionId }),
      ...(activeTool && { tool: activeTool }),
      ...(liveRun.thinking && { thinking: liveRun.thinking }),
      ...(liveRun.thinkingEndedAt !== undefined && { thinkingEndedAt: liveRun.thinkingEndedAt }),
      ...(liveRun.activity.length > 0 && { activity: liveRun.activity }),
      ...(nativeChat.questions.length > 0 && { questions: nativeChat.questions }),
      ...(nativeChat.approvals.length > 0 && { approvals: nativeChat.approvals }),
    };
  });
  const stopDiscussion = Effect.fn("OpenClawBots.stopDiscussion")(function* (
    bindingId: string,
    target: DiscussionProgressTarget,
    owner?: string,
  ) {
    if (owner !== undefined) {
      const entry = peerDiscussions.get(target.deliveryId);
      if (
        !entry ||
        entry.owner !== owner ||
        entry.bindingId !== bindingId ||
        entry.roomId !== target.roomId ||
        entry.agentId !== target.agentId
      )
        return yield* new OpenClawError({ reason: "forbidden" });
    }
    const a = yield* selected(bindingId);
    const result = yield* remote(() => a.gateway.request("bottega.collaboration.stop", target));
    if (!isDiscussionStopReceipt(result)) return yield* new OpenClawError({ reason: "invalid" });
    return result;
  });
  const deliverRoom = Effect.fn("OpenClawBots.deliverRoom")(function* (
    bindingId: string,
    input: DiscussionInput & { readonly cwd?: string | undefined },
    policy: RoomDeliveryResult["policy"],
    owner?: string,
  ) {
    const a = yield* selected(bindingId);
    const proof = yield* remote(() => a.gateway.request("bottega.collaboration.status", {}));
    if (
      !isDiscussionCapability(proof) ||
      (policy === "agent-tools" && !proof.agentTools) ||
      (input.attachments?.length && !proof.uploads)
    )
      return yield* new OpenClawError({ reason: "unsupported" });
    const agents = yield* remote(() => a.operations.agents());
    if (!agents.some((agent) => agent.id === input.agentId))
      return yield* new OpenClawError({ reason: "missing" });
    const pending = peerDiscussions.get(input.deliveryId);
    if (
      pending &&
      (pending.owner !== owner ||
        pending.bindingId !== bindingId ||
        pending.roomId !== input.roomId ||
        pending.agentId !== input.agentId)
    )
      return yield* new OpenClawError({ reason: "conflict" });
    if (owner !== undefined) {
      if (pending) pending.count++;
      else
        peerDiscussions.set(input.deliveryId, {
          owner,
          bindingId,
          roomId: input.roomId,
          agentId: input.agentId,
          count: 1,
        });
    }
    const roomSessionKey = `agent:${input.agentId}:t3:group:${input.roomId}`;
    const sessionCwd = input.cwd;
    if (owner === undefined && policy === "agent-tools" && sessionCwd && a.gateway.local) {
      yield* remote(() =>
        a.operations.ensureSession({
          agentId: input.agentId,
          requestId: roomSessionKey,
          sessionKey: roomSessionKey,
          displayName: input.title.replace(/\s+/g, " ").slice(0, 96),
          cwd: sessionCwd,
          prefix: "project",
        }),
      );
    }
    const { cwd: _cwd, ...gatewayInput } = input;
    // The native write is still admitted once and returns its terminal receipt.
    const watchRelease = a.gateway.watchSession(input.agentId, roomSessionKey);
    const result = yield* remote(() =>
      a.gateway.request(
        policy === "agent-tools" ? "bottega.collaboration.chat" : "bottega.collaboration.discuss",
        gatewayInput,
        { timeoutMs: null },
      ),
    ).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          watchRelease?.();
          const entry = peerDiscussions.get(input.deliveryId);
          if (owner !== undefined && entry?.owner === owner && --entry.count === 0)
            peerDiscussions.delete(input.deliveryId);
        }),
      ),
    );
    const decoded = yield* decodeRoomDeliveryResult(result).pipe(
      Effect.mapError(() => new OpenClawError({ reason: "invalid" })),
    );
    if (
      decoded.policy !== policy ||
      decoded.agentId !== input.agentId ||
      decoded.sessionKey !== `agent:${input.agentId}:t3:group:${input.roomId}`
    ) {
      return yield* new OpenClawError({ reason: "conflict" });
    }
    if (decoded.error) return decoded;
    const files = yield* remote(() =>
      a.gateway.request("artifacts.list", {
        sessionKey: decoded.sessionKey,
        agentId: decoded.agentId,
        runId: input.deliveryId,
        messageRole: "assistant",
      }),
    ).pipe(
      Effect.flatMap(roomArtifacts),
      Effect.map((value): OpenClawMediaPart[] =>
        value.artifacts
          .flatMap((artifact): OpenClawMediaPart[] => {
            if (
              artifact.sessionKey !== decoded.sessionKey ||
              artifact.runId !== input.deliveryId ||
              !["image", "audio", "video", "file", "document"].includes(artifact.type) ||
              !["url", "bytes"].includes(artifact.download.mode) ||
              !artifact.id ||
              artifact.id.length > 1024
            )
              return [];
            const type =
              artifact.type === "image" || artifact.type === "audio" || artifact.type === "video"
                ? artifact.type
                : "file";
            return [
              {
                type,
                name: artifact.title.split(/[\\/]/).at(-1)?.slice(0, 180) || "",
                ...(artifact.mimeType && { mimeType: artifact.mimeType }),
                ...(artifact.sizeBytes !== undefined && { sizeBytes: artifact.sizeBytes }),
                reference: { kind: "artifact", artifactId: artifact.id },
              },
            ];
          })
          .slice(0, 32),
      ),
      Effect.orElseSucceed((): OpenClawMediaPart[] => []),
    );
    const nativeRun = yield* remote(() =>
      a.operations.chat(
        {
          bindingId,
          agentId: decoded.agentId,
          sessionKey: decoded.sessionKey,
          limit: 40,
        },
        false,
      ),
    ).pipe(
      Effect.map((chat) => {
        const scoped = chat.sessionId === decoded.sessionId ? chat : null;
        const parts = (scoped?.messages ?? []).flatMap((message): OpenClawMediaPart[] =>
          message.runId === input.deliveryId &&
          message.role === "assistant" &&
          message.presentation?.kind === "content"
            ? message.presentation.parts.filter(
                (part): part is OpenClawMediaPart => part.type !== "text",
              )
            : [],
        );
        const activity =
          scoped && policy === "agent-tools"
            ? extractRoomRunActivity(scoped, input.deliveryId).activity
            : [];
        return { parts, activity };
      }),
      Effect.orElseSucceed(() => ({
        parts: [] as OpenClawMediaPart[],
        activity: [] as CollaborationWorkStep[],
      })),
    );
    const byReference = new Map<string, OpenClawMediaPart>();
    for (const part of [...nativeRun.parts, ...files, ...(decoded.attachments ?? [])]) {
      const ref = part.reference;
      const key =
        ref?.kind === "artifact"
          ? "artifact:" + ref.artifactId
          : ref?.kind === "canvas"
            ? "canvas:" + ref.docId
            : ref?.kind === "external"
              ? "external:" + ref.url
              : ref?.kind === "message-media"
                ? "message:" + ref.messageId + "\0" + ref.source
                : part.type + ":name:" + part.name;
      if (!byReference.has(key)) byReference.set(key, part);
    }
    const attachments = [...byReference.values()].slice(0, 32);
    const withAttachments = attachments.length ? { ...decoded, attachments } : decoded;
    return withAttachments.policy === "agent-tools" && nativeRun.activity.length > 0
      ? { ...withAttachments, activity: nativeRun.activity }
      : withAttachments;
  });
  const discuss = Effect.fn("OpenClawBots.discuss")(function* (
    bindingId: string,
    input: DiscussionInput,
    owner?: string,
  ) {
    const reply = yield* deliverRoom(bindingId, input, "text-only", owner);
    if (reply.policy !== "text-only") return yield* new OpenClawError({ reason: "conflict" });
    return reply;
  });
  const chatInRoom = (bindingId: string, input: AgentRoomInput, owner?: string) =>
    deliverRoom(bindingId, input, "agent-tools", owner);
  const createJob = Effect.fn("OpenClawBots.createJob")(function* (
    a: ActiveGateway,
    input: Extract<typeof OpenClawManage.Type, { kind: "createJob" }>,
  ) {
    const { bindingId, agentId, requestId } = input;
    const signature = Hex.encode(
      yield* digest.digest(Digest.sha256, new TextEncoder().encode(encodeManagement(input))),
    );
    return yield* jobLocks.withLock(
      requestId,
      Effect.gen(function* () {
        const inserted =
          yield* sql`INSERT INTO openclaw_job_creations(binding_id,agent_id,request_id,signature) VALUES(${bindingId},${agentId},${requestId},${signature})
        ON CONFLICT(binding_id,agent_id,request_id) DO NOTHING RETURNING request_id`;
        if (!inserted.length) {
          const [previous] = yield* sql<{
            signature: string;
            completed: number;
          }>`SELECT signature,completed FROM openclaw_job_creations WHERE binding_id=${bindingId} AND agent_id=${agentId} AND request_id=${requestId}`;
          if (!previous || previous.signature !== signature)
            return yield* new OpenClawError({ reason: "conflict" });
          if (previous.completed) return;
          if (!(yield* remote(() => a.operations.hasJobDeclaration(input))))
            return yield* new OpenClawError({ reason: "unknown_delivery" });
        } else {
          yield* remote(() => a.operations.manage(input)).pipe(
            Effect.tapError((error) => {
              if (
                [
                  "disconnected",
                  "pairing",
                  "forbidden",
                  "invalid",
                  "conflict",
                  "missing",
                  "unsupported",
                ].includes(error.reason)
              )
                return sql`DELETE FROM openclaw_job_creations WHERE binding_id=${bindingId} AND agent_id=${agentId} AND request_id=${requestId} AND completed=0`;
              return Effect.void;
            }),
          );
        }
        yield* sql`UPDATE openclaw_job_creations SET completed=1 WHERE binding_id=${bindingId} AND agent_id=${agentId} AND request_id=${requestId}`;
      }),
    );
  });
  const validateFileSession = (agentId: string, key: string) =>
    Effect.try({ try: () => scopedKey(agentId, key), catch: toError });
  const panelGateway = Effect.fn("OpenClawBots.panelGateway")(function* (
    id: string,
    files: boolean,
  ) {
    const activeGateway = yield* selected(id);
    if (activeGateway.gateway.status().state !== "ready")
      return yield* new OpenClawError({ reason: "disconnected" });
    if (!openClawAllows(activeGateway.gateway.scopes, files ? "read" : "admin"))
      return yield* new OpenClawError({ reason: "forbidden" });
    return activeGateway;
  });
  const panel = (input: typeof OpenClawPanelTarget.Type, canWrite: boolean) =>
    events(
      (event) =>
        serverUpdate(event) ||
        (input.fileSession !== undefined
          ? ((event.event === "chat" && openClawChatEvent(event.payload)?.state !== "delta") ||
              event.event === "session.message" ||
              event.event === "artifacts.changed") &&
            matchesSession(event, input.agentId, input.fileSession)
          : isPanelEvent(event.event) &&
            (event.event !== "chat.metadata.changed" || isUsagePublication(event.payload))),
      false,
    ).pipe(
      Stream.mapEffect(
        Effect.fnUntraced(function* (event) {
          const files = input.fileSession !== undefined;
          const a = yield* panelGateway(input.bindingId, files);
          if (serverUpdate(event)) {
            if (
              !(yield* remote(() => a.operations.agents())).some(
                (agent) => agent.id === input.agentId,
              )
            )
              return yield* new OpenClawError({ reason: "missing" });
            if (input.fileSession !== undefined)
              yield* validateFileSession(input.agentId, input.fileSession);
            const hello = a.gateway.panelHello();
            return {
              kind: "connected",
              hello: files
                ? {
                    ...hello,
                    scopes: canWrite ? hello.scopes : ["operator.read"],
                    methods: hello.methods.filter(isOpenClawSessionFileMethod),
                    events: [],
                  }
                : hello,
            } satisfies typeof OpenClawPanelUpdate.Type;
          }
          if (files) return { kind: "event", event: "files.changed", payload: null } as const;
          return {
            kind: "event",
            event: event.event,
            payload:
              event.event === "chat.metadata.changed"
                ? readUsagePublication(event.payload)
                : yield* panelJson(event.payload ?? null),
          } satisfies typeof OpenClawPanelUpdate.Type;
        }),
      ),
    );
  const panelRequest = Effect.fn("OpenClawBots.panelRequest")(function* (
    input: typeof OpenClawPanelRequest.Type,
  ) {
    const files = input.fileSession !== undefined;
    if (files !== isOpenClawSessionFileMethod(input.method))
      return yield* new OpenClawError({ reason: "forbidden" });
    const a = yield* panelGateway(input.bindingId, files);
    let params = input.params;
    if (input.fileSession !== undefined) {
      const key = input.fileSession;
      yield* validateFileSession(input.agentId, key);
      if (
        (params.sessionKey !== undefined && params.sessionKey !== key) ||
        (params.agentId !== undefined && params.agentId !== input.agentId)
      )
        return yield* new OpenClawError({ reason: "forbidden" });
      if (input.method === "sessions.files.set" && !openClawAllows(a.gateway.scopes, "admin"))
        return yield* new OpenClawError({ reason: "forbidden" });
      params = { ...params, sessionKey: key, agentId: input.agentId };
    }
    if (input.method === "canvas.document.view" && input.fileSession !== undefined) {
      const { docId } = input.params;
      if (typeof docId !== "string" || !/^(?!\.{1,2}$)[A-Za-z0-9._-]{1,256}$/.test(docId))
        return yield* new OpenClawError({ reason: "invalid" });
      // CanvasDocumentViewParamsSchema is a closed object without agentId.
      const rawView = yield* remote(() =>
        a.gateway.request("canvas.document.view", { docId, sessionKey: input.fileSession! }),
      );
      const view = yield* decodeCanvasDocumentView(rawView).pipe(
        Effect.mapError(() => new OpenClawError({ reason: "invalid" })),
      );
      return yield* panelJson({
        html: view.html,
        embedSandbox: view.embedSandbox ?? "scripts",
      });
    }
    if (input.method === "chat.message.get" && input.fileSession !== undefined) {
      const { messageId } = input.params;
      if (typeof messageId !== "string" || !messageId.trim() || messageId.length > 1024)
        return yield* new OpenClawError({ reason: "invalid" });
      const message = yield* remote(() =>
        a.operations.chatMessage({
          agentId: input.agentId,
          sessionKey: input.fileSession!,
          messageId,
        }),
      );
      return yield* panelJson(message);
    }
    if (input.method === "assistant.media.get" && input.fileSession !== undefined) {
      const { source, messageId, filename } = params;
      if (
        typeof source !== "string" ||
        source.length > 1024 ||
        !/^media:\/\/inbound\/[a-z0-9%._~-]+$/iu.test(source) ||
        typeof messageId !== "string" ||
        !messageId ||
        messageId.length > 256 ||
        typeof filename !== "string" ||
        !filename ||
        filename.length > 180 ||
        /[\\/\r\n]/u.test(filename)
      )
        return yield* new OpenClawError({ reason: "invalid" });
      const ticket = yield* remote(() =>
        a.gateway.messageMedia({
          source,
          messageId,
          filename,
          agentId: input.agentId,
          sessionKey: input.fileSession!,
        }),
      ).pipe(Effect.flatMap(panelJson));
      return yield* openClawDownload(a.gateway.binding.url, input.fileSession, ticket);
    }
    if (input.method === "artifacts.download") params = { ...params, transport: "http" };
    const value = yield* remote(() => a.gateway.request(input.method, params)).pipe(
      Effect.flatMap(panelJson),
    );
    return input.fileSession !== undefined &&
      (input.method === "sessions.files.download" || input.method === "artifacts.download")
      ? yield* openClawDownload(a.gateway.binding.url, input.fileSession, value)
      : value;
  });
  const manage = Effect.fn("OpenClawBots.manage")(function* (input: typeof OpenClawManage.Type) {
    const a = yield* selected(input.bindingId);
    if (input.kind === "createJob") yield* createJob(a, input);
    else yield* remote(() => a.operations.manage(input));
    publish({ event: "t3.managed", payload: { agentId: input.agentId } });
  });
  const assign = Effect.fn("OpenClawBots.assign")(function* (
    input: typeof OpenClawAssign.Type,
    origin: "user" | "mcp" = "user",
  ) {
    const a = yield* selected(input.bindingId);
    return yield* work.assign(a, input, origin).pipe(
      Effect.tap((receipt) =>
        Effect.gen(function* () {
          const projectInfo = yield* work.sidebar
            .projectInfo({
              bindingId: input.bindingId,
              agentId: input.agentId,
              sessionKey: receipt.sessionKey,
            })
            .pipe(Effect.orElseSucceed(() => null));
          if (projectInfo && projectInfo.title_source === null) {
            yield* scheduleSessionAutoTitle({
              bindingId: input.bindingId,
              agentId: input.agentId,
              sessionKey: receipt.sessionKey,
              message: input.instruction,
              attachments: input.attachments,
              projectId: input.projectId,
              isIndependent: false,
              isProject: true,
            });
          }
          publish({
            event: "t3.session.changed",
            payload: { agentId: input.agentId, sessionKey: receipt.sessionKey },
          });
        }),
      ),
      Effect.ensuring(
        Effect.sync(() =>
          publish({ event: "t3.source", payload: { threadId: input.sourceThreadId } }),
        ),
      ),
    );
  });
  const source = (input: typeof OpenClawSource.Type) =>
    Stream.suspend(() => {
      let owner: ActiveGateway | null = null;
      const watches = new Map<string, { agentId: string; key: string; release: () => void }>();
      const clear = () => {
        for (const item of watches.values()) item.release();
        watches.clear();
      };
      const accept = (event: GatewayEvent) => {
        if (serverUpdate(event)) return true;
        if (event.event === "t3.source") {
          const p = event.payload;
          return !p || (typeof p === "object" && "threadId" in p && p.threadId === input.threadId);
        }
        if (inputUpdate(event)) return watches.size > 0;
        if (event.event === "chat" && openClawChatEvent(event.payload)?.state === "delta")
          return false;
        if (
          ![
            "sessions.changed",
            "session.message",
            "chat",
            "t3.session.ready",
            "t3.session.changed",
          ].includes(event.event)
        )
          return false;
        return [...watches.values()].some((w) => matchesSession(event, w.agentId, w.key));
      };
      return events(accept).pipe(
        Stream.mapEffect(
          Effect.fnUntraced(function* () {
            yield* gate;
            const a = yield* get;
            const result = yield* work.source(a, input);
            if (owner !== a) {
              clear();
              owner = a;
            }
            const pending = new Set<string>();
            for (const item of result.items) {
              if (
                !a ||
                a.gateway.binding.id !== item.bindingId ||
                ["done", "stopped", "failed"].includes(item.status)
              )
                continue;
              pending.add(item.id);
              if (!watches.has(item.id))
                watches.set(item.id, {
                  agentId: item.agentId,
                  key: item.sessionKey,
                  release: a.gateway.watchSession(item.agentId, item.sessionKey),
                });
            }
            for (const [id, watch] of watches)
              if (!pending.has(id)) {
                watch.release();
                watches.delete(id);
              }
            return result;
          }),
        ),
        Stream.changesWith(
          (a, b) =>
            a.items.length === b.items.length &&
            a.items.every((v, i) => {
              const other = b.items[i];
              return (
                other &&
                v.id === other.id &&
                v.status === other.status &&
                v.preview === other.preview &&
                v.runId === other.runId
              );
            }),
        ),
        Stream.ensuring(Effect.sync(clear)),
      );
    });
  const outboxWatches = new Map<string, { target: OutboxTarget; release: () => void }>();
  const clearOutboxWatches = () => {
    for (const watch of outboxWatches.values()) watch.release();
    outboxWatches.clear();
  };
  yield* Effect.addFinalizer(() => Effect.sync(clearOutboxWatches));
  yield* events(
    (e) =>
      serverUpdate(e) ||
      e.event === "t3.outbox.wake" ||
      (outboxWatches.size > 0 &&
        ["session.message", "sessions.changed", "chat"].includes(e.event) &&
        !(e.event === "chat" && openClawChatEvent(e.payload)?.state === "delta") &&
        [...outboxWatches.values()].some((w) =>
          matchesSession(e, w.target.agentId, w.target.sessionKey),
        )),
    false,
  ).pipe(
    Stream.runForEach((e) =>
      Effect.gen(function* () {
        const a = active;
        if (serverUpdate(e)) clearOutboxWatches();
        if (!a || a.gateway.status().state !== "ready" || !(yield* enabled)) return;
        const items = yield* outbox.targets(a.gateway.binding.id);
        const current = new Set(items.map(outboxTargetKey));
        for (const [key, w] of outboxWatches)
          if (!current.has(key)) {
            w.release();
            outboxWatches.delete(key);
          }
        for (const t of items) {
          const key = outboxTargetKey(t);
          if (!outboxWatches.has(key))
            outboxWatches.set(key, {
              target: t,
              release: a.gateway.watchSession(t.agentId, t.sessionKey),
            });
          if (serverUpdate(e) || matchesSession(e, t.agentId, t.sessionKey)) {
            if (yield* outbox.drain(a, t)) publish({ event: "t3.outbox.changed", payload: t });
          }
        }
      }).pipe(
        Effect.catchCause((cause) => Effect.logDebug("OpenClaw outbox refresh deferred", cause)),
      ),
    ),
    Effect.forkScoped,
  );
  yield* events((e) => e.event === "t3.connection").pipe(
    Stream.drop(1),
    Stream.runForEach(() =>
      Effect.gen(function* () {
        if (active?.gateway.status().state === "ready" && (yield* enabled)) {
          yield* work.recover(active);
          publish({ event: "t3.source" });
        }
      }).pipe(Effect.catchCause(() => Effect.logDebug("OpenClaw assignment recovery deferred"))),
    ),
    Effect.forkScoped,
  );
  yield* enabled.pipe(
    Effect.flatMap((enabled) => (enabled ? get : Effect.succeed(null))),
    Effect.ignore,
    Effect.forkScoped,
  );
  const recordThreadOrigin = Effect.fn("OpenClawBots.recordThreadOrigin")(function* (
    threadId: ThreadId,
    origin: OpenClawStoredThreadOrigin,
  ) {
    return yield* threadNotifications.recordOrigin(threadId, origin).pipe(Effect.mapError(toError));
  });
  const getThreadOrigin = Effect.fn("OpenClawBots.getThreadOrigin")(function* (threadId: ThreadId) {
    return yield* threadNotifications.getOrigin(threadId);
  });
  const hasThreadNotificationSince = Effect.fn("OpenClawBots.hasThreadNotificationSince")(
    function* (threadId: ThreadId, sinceMs: number) {
      return yield* threadNotifications.hasNotificationSince(threadId, sinceMs);
    },
  );
  const notifySession = Effect.fn("OpenClawBots.notifySession")(function* (
    input: ThreadNotificationInput,
  ) {
    yield* gate;
    const a = yield* get;
    if (!a) return yield* new OpenClawError({ reason: "unconfigured" });
    if (a.gateway.status().state !== "ready")
      return yield* new OpenClawError({ reason: "disconnected" });
    if (!openClawAllows(a.gateway.scopes, "chat"))
      return yield* new OpenClawError({ reason: "forbidden" });
    const receipt = yield* threadNotifications
      .notify(a, input, collaborationBridge)
      .pipe(Effect.mapError(toError));
    publish({
      event: "t3.session.changed",
      payload: { agentId: receipt.agentId, sessionKey: receipt.sessionKey },
    });
    return receipt;
  });
  const visibleSessions = Effect.fn("OpenClawBots.visibleSessions")(function* (input: {
    readonly sourceThreadId?: ThreadId | undefined;
    readonly originOverride?: OpenClawBotOrigin | null | undefined;
    readonly agentId?: string | undefined;
    readonly limit?: number | undefined;
  }) {
    yield* gate;
    const a = yield* get;
    if (!a) return yield* new OpenClawError({ reason: "unconfigured" });
    if (a.gateway.status().state !== "ready")
      return yield* new OpenClawError({ reason: "disconnected" });
    if (!openClawAllows(a.gateway.scopes, "read"))
      return yield* new OpenClawError({ reason: "forbidden" });
    const bindingId = a.gateway.binding.id;
    let origin: OpenClawBotOrigin | null = null;
    if (input.originOverride !== undefined) {
      origin = input.originOverride
        ? { agentId: input.originOverride.agentId, sessionKey: input.originOverride.sessionKey }
        : null;
    } else if (input.sourceThreadId !== undefined) {
      const stored = yield* threadNotifications.getOrigin(input.sourceThreadId);
      origin =
        stored && !stored.environmentId
          ? { agentId: stored.agentId, sessionKey: stored.sessionKey }
          : null;
    }
    const roster = yield* remote(() => a.operations.agents());
    const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
    const trimmedAgentId = input.agentId?.trim();
    if (trimmedAgentId && !roster.some((entry) => entry.id === trimmedAgentId))
      return yield* new OpenClawError({ reason: "missing" });
    const requestedAgentId = trimmedAgentId || origin?.agentId;
    const targetAgents = requestedAgentId
      ? roster.filter((entry) => entry.id === requestedAgentId)
      : roster;
    const projectRows = yield* work
      .linkedSessions(bindingId, () => undefined)
      .pipe(Effect.mapError(toError));
    const results: OpenClawVisibleSession[] = [];
    for (const agent of targetAgents) {
      const [page, sidebar] = yield* Effect.all([
        remote(() =>
          a.operations.sessions({
            bindingId,
            agentId: agent.id,
            conversationMainKey: agent.mainSessionKey,
            limit,
          }),
        ),
        conversationSidebar.list({ bindingId, agentId: agent.id }).pipe(Effect.mapError(toError)),
      ]);
      const sidebarTitles = new Map(
        sidebar.flatMap((item) => (item.title ? [[item.key, item.title]] : [])),
      );
      const seen = new Set<string>();
      for (const session of page.sessions) {
        if (session.key !== agent.mainSessionKey && !isOpenClawIndependentChatKey(session.key))
          continue;
        seen.add(session.key);
        results.push({
          agentId: agent.id,
          sessionKey: session.key,
          kind: session.key === agent.mainSessionKey ? "main" : "chat",
          title:
            sidebarTitles.get(session.key) ||
            session.title ||
            (session.key === agent.mainSessionKey ? agent.name : ""),
          updatedAt: session.lastActivityAt ?? session.updatedAt,
          active: session.active,
        });
      }
      if (!seen.has(agent.mainSessionKey)) {
        results.push({
          agentId: agent.id,
          sessionKey: agent.mainSessionKey,
          kind: "main",
          title: sidebarTitles.get(agent.mainSessionKey) || agent.name,
          updatedAt: 0,
          active: false,
        });
      }
      for (const projectSession of projectRows) {
        if (
          projectSession.agentId !== agent.id ||
          !isOpenClawProjectSessionKey(projectSession.sessionKey)
        )
          continue;
        results.push({
          agentId: agent.id,
          sessionKey: projectSession.sessionKey,
          kind: "project",
          title: projectSession.title,
          updatedAt: projectSession.sidebar?.updatedAt ?? projectSession.createdAt,
          active: projectSession.activity === "running",
          projectId: projectSession.projectId,
        });
      }
    }
    if (collaborationBridge) {
      const roomSessions = yield* collaborationBridge.listRooms({
        bindingId,
        agentIds: new Set(targetAgents.map((entry) => entry.id)),
      });
      for (const roomSession of roomSessions) {
        if (!results.some((entry) => entry.sessionKey === roomSession.sessionKey)) {
          results.push(roomSession);
        }
      }
    }
    results.sort((left, right) => right.updatedAt - left.updatedAt);
    return {
      bindingId,
      origin,
      sessions: results.slice(0, limit),
    };
  });
  return {
    mainMessages,
    panel,
    panelRequest,
    directory: () => directory,
    sessions,
    chat,
    jobs,
    runs,
    runHistory,
    controls,
    setSession,
    skills,
    file,
    source,
    configure,
    operate,
    settleProjectSession,
    collaborationStatus,
    collaborationChanges: () =>
      events(
        (event) =>
          serverUpdate(event) ||
          event.event === "config.changed" ||
          event.event === "plugins.changed",
      ).pipe(Stream.map(() => undefined)),
    discuss,
    chatInRoom,
    discussionProgress,
    stopDiscussion,
    manage,
    assign,
    recordThreadOrigin,
    getThreadOrigin,
    hasThreadNotificationSince,
    registerCollaborationBridge,
    notifySession,
    visibleSessions,
  };
});
export class OpenClawBots extends Context.Service<OpenClawBots, Effect.Success<typeof make>>()(
  "bottega/bots/openclaw/service/OpenClawBots",
) {}
export const layer = Layer.effect(OpenClawBots, make);

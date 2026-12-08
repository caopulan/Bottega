import type { OrchestrationV2DomainEvent } from "@renaissancemind/contracts";
import { makeDrainableWorker } from "@renaissancemind/shared/DrainableWorker";
import { turnItemCanChangeUserWait } from "@renaissancemind/shared/agentAwareness";
import { turnItemUpdateCanEndBackgroundWork } from "@renaissancemind/shared/orchestrationV2PendingBackgroundWork";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";

import * as OrchestratorV2 from "../orchestration-v2/Orchestrator.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { forkParked } from "../serverActivation.ts";
import * as UsageLimitSources from "../usage/UsageLimitSources.ts";
import * as PrivatePushService from "./PrivatePushService.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as OpenClawBots from "../bots/openclaw/service.ts";
import * as CollaborationStore from "../bots/collaboration/store.ts";
import { makeOpenClawAlerts, makeCollaborationAlerts, makeUsageAlerts } from "./OtherAlerts.ts";
import { makeThreadAlerts } from "./ThreadAlerts.ts";
import * as BotMainMessageSource from "./BotMainMessageSource.ts";

const SYNC_COALESCE_DELAY = Duration.millis(750);

function isRelevantDomainEvent(event: OrchestrationV2DomainEvent): boolean {
  switch (event.type) {
    case "thread.created":
    case "thread.archived":
    case "thread.unarchived":
    case "thread.deleted":
    case "thread.metadata-updated":
    case "thread.settled":
    case "thread.unsettled":
    case "thread.snoozed":
    case "thread.unsnoozed":
    case "thread.guest-share-updated":
    case "run.created":
    case "run.updated":
    case "runtime-request.updated":
    case "subagent.updated":
      return true;
    case "turn-item.updated":
      return (
        turnItemUpdateCanEndBackgroundWork(event.payload) ||
        turnItemCanChangeUserWait(event.payload)
      );
    default:
      return false;
  }
}

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const privatePush = yield* PrivatePushService.PrivatePushService;
    const botSource = yield* BotMainMessageSource.BotMainMessageSource;
    const orchestrator = yield* OrchestratorV2.OrchestratorV2;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const usageLimitSources = yield* UsageLimitSources.UsageLimitSources;

    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const environment = yield* ServerEnvironment.ServerEnvironment;
    const environmentId = yield* environment.getEnvironmentId;
    const startedAt = yield* Clock.currentTimeMillis;
    const threadAlerts = makeThreadAlerts(startedAt);
    const alertWake = yield* Queue.dropping<void>(1);
    yield* Queue.offer(alertWake, undefined);
    yield* forkParked(
      Effect.forever(
        Effect.gen(function* () {
          const { threads } = yield* projections.getAgentAwarenessSnapshot();
          const now = yield* Clock.currentTimeMillis;
          const { alerts, next } = threadAlerts(threads, environmentId, now);
          for (const alert of alerts) yield* privatePush.enqueueAlert(alert);
          if (Number.isFinite(next)) {
            yield* Queue.take(alertWake).pipe(
              Effect.timeoutOrElse({
                duration: Math.max(0, next - now),
                orElse: () => Effect.void,
              }),
            );
          } else {
            yield* Queue.take(alertWake);
          }
        }).pipe(Effect.retry({ schedule: Schedule.spaced("5 seconds") })),
      ),
    );

    const openClaw = yield* OpenClawBots.OpenClawBots;
    const openClawAlerts = makeOpenClawAlerts(environmentId);
    yield* forkParked(
      openClaw.directory().pipe(
        Stream.runForEach((directory) =>
          Clock.currentTimeMillis.pipe(
            Effect.flatMap((now) =>
              Effect.forEach(openClawAlerts(directory, now), privatePush.enqueueAlert, {
                discard: true,
              }),
            ),
          ),
        ),
        Effect.retry({ schedule: Schedule.spaced("5 seconds") }),
      ),
    );
    const rooms = yield* CollaborationStore.CollaborationStore;
    const collaborationAlerts = makeCollaborationAlerts(environmentId, startedAt);
    const roomSnapshots = Effect.gen(function* () {
      return yield* Effect.forEach(
        (yield* rooms.rooms()).filter((room) => !room.archived),
        (room) =>
          Effect.gen(function* () {
            const snapshot = yield* rooms.snapshot({ roomId: room.id, limit: 60 });
            const manual = new Set<string>();
            for (const proposal of snapshot.proposals) {
              if (
                proposal.state === "pending" &&
                (yield* rooms.getProposal(room.id, proposal.id)).automatic === 0
              )
                manual.add(proposal.id);
            }
            return { snapshot, manual: [...manual] };
          }),
      );
    });
    yield* forkParked(
      rooms.watch(roomSnapshots).pipe(
        Stream.runForEach((snapshots) =>
          Effect.forEach(
            snapshots,
            ({ snapshot, manual }) =>
              Effect.forEach(
                collaborationAlerts(snapshot, new Set(manual)),
                privatePush.enqueueAlert,
                { discard: true },
              ),
            { discard: true },
          ),
        ),
        Effect.retry({ schedule: Schedule.spaced("5 seconds") }),
      ),
    );
    const usageAlerts = makeUsageAlerts(environmentId);
    const observeUsage = Effect.gen(function* () {
      const [list, sources, now] = yield* Effect.all([
        providers.getProviders,
        usageLimitSources.current,
        Clock.currentTimeMillis,
      ]);
      yield* Effect.forEach(usageAlerts.observe(list, sources, now), privatePush.enqueueAlert, {
        discard: true,
      });
    }).pipe(Effect.ignore);
    yield* forkParked(
      Effect.andThen(
        observeUsage,
        Stream.runForEach(
          Stream.merge(providers.streamChanges, usageLimitSources.streamChanges),
          () => observeUsage,
        ),
      ),
    );

    let pending = false;
    const worker = yield* makeDrainableWorker((_trigger: "sync") =>
      Effect.sleep(SYNC_COALESCE_DELAY).pipe(
        Effect.andThen(
          Effect.sync(() => {
            pending = false;
          }),
        ),
        Effect.andThen(privatePush.syncNow),
      ),
    );

    const scheduleSync = Effect.suspend(() => {
      if (pending) return Effect.void;
      pending = true;
      return worker.enqueue("sync");
    }).pipe(Effect.uninterruptible);

    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        Effect.gen(function* () {
          if (isRelevantDomainEvent(event)) {
            yield* Queue.offer(alertWake, undefined);
            yield* scheduleSync;
          }
          const failedRun =
            event.type === "run.updated" && event.payload.status === "failed"
              ? event.payload
              : null;
          const limitError =
            event.type === "turn-item.updated" &&
            event.payload.type === "error" &&
            event.payload.failure.class === "usage_limit" &&
            event.payload.retry === undefined
              ? event.payload
              : null;
          const threadId = failedRun?.threadId ?? limitError?.threadId;
          if (!threadId) return;
          const thread = yield* projections.getThreadShell(threadId);
          if (
            !thread ||
            (!limitError && thread.lastErrorClass !== "usage_limit") ||
            thread.latestRunStopRequested ||
            thread.archivedAt
          )
            return;
          const now = yield* Clock.currentTimeMillis;
          if (thread.snoozedUntil && DateTime.toEpochMillis(thread.snoozedUntil) > now) return;
          const instanceId = failedRun?.providerInstanceId ?? thread.modelSelection.instanceId;
          const provider = (yield* providers.getProviders).find(
            (item) => item.instanceId === instanceId,
          );
          if (!provider) return;
          const alert = usageAlerts.blocked(
            provider,
            limitError?.failure.resetAt ?? thread.usageLimitResetAt,
            threadId,
            now,
          );
          if (alert) yield* privatePush.enqueueAlert(alert);
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not observe private push event", cause),
          ),
        ),
      ),
    );
    yield* forkParked(Stream.runForEach(providers.streamChanges, () => scheduleSync));
    yield* forkParked(Stream.runForEach(usageLimitSources.streamChanges, () => scheduleSync));
    yield* forkParked(
      privatePush.botMessageSubscriptions.pipe(
        Stream.switchMap((enabled) => (enabled ? botSource.messages : Stream.empty)),
        Stream.runForEach(privatePush.enqueueBotMessage),
        Effect.retry({ schedule: Schedule.spaced("5 seconds") }),
      ),
    );
    yield* forkParked(
      Effect.forever(
        Effect.gen(function* () {
          const next = yield* privatePush.deliverPendingAlerts;
          if (next === null) return yield* privatePush.waitForAlert;
          const delay = Math.max(0, next - (yield* Clock.currentTimeMillis));
          if (delay > 0)
            yield* privatePush.waitForAlert.pipe(
              Effect.timeoutOrElse({ duration: delay, orElse: () => Effect.void }),
            );
        }).pipe(
          Effect.tapError(() => Effect.logWarning("Could not process private alert deliveries.")),
          Effect.retry({ schedule: Schedule.spaced("5 seconds") }),
        ),
      ),
    );
  }),
);

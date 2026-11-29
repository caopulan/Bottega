import type { OrchestrationV2DomainEvent } from "@t3tools/contracts";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import { turnItemCanChangeUserWait } from "@t3tools/shared/agentAwareness";
import { turnItemUpdateCanEndBackgroundWork } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as OrchestratorV2 from "../orchestration-v2/Orchestrator.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { forkParked } from "../serverActivation.ts";
import * as UsageLimitSources from "../usage/UsageLimitSources.ts";
import * as PrivatePushService from "./PrivatePushService.ts";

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
    const orchestrator = yield* OrchestratorV2.OrchestratorV2;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const usageLimitSources = yield* UsageLimitSources.UsageLimitSources;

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
        isRelevantDomainEvent(event) ? scheduleSync : Effect.void,
      ),
    );
    yield* forkParked(Stream.runForEach(providers.streamChanges, () => scheduleSync));
    yield* forkParked(Stream.runForEach(usageLimitSources.streamChanges, () => scheduleSync));
  }),
);

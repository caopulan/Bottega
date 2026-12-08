import { enabledEnvironmentIds } from "@renaissancemind/client-runtime/state/connections";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import { AtomRegistry } from "effect/reactivity";
import * as Stream from "effect/Stream";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { appAtomRegistry } from "../state/atom-registry";
import { recentThreadRefsAtom } from "../state/recent-thread-subscriptions";
import { environmentThreads } from "../state/threads";
import { wakeForBackgroundRefresh } from "./app-state-wakeups";
import { environmentCatalog } from "./catalog";

interface ThreadRefreshModule {
  pendingThreadRefresh(): Promise<string | null>;
  enableThreadRefresh(enabled: boolean): Promise<void>;
  finishThreadRefresh(id: string, success: boolean): Promise<void>;
  addListener(event: "threadRefreshChanged", listener: () => void): { remove(): void };
}

const refresh = Effect.gen(function* () {
  wakeForBackgroundRefresh();
  const targets = yield* AtomRegistry.toStream(appAtomRegistry, recentThreadRefsAtom).pipe(
    Stream.filter((threads) => threads.length > 0),
    Stream.runHead,
  );
  if (Option.isNone(targets)) return false;
  const saved = yield* Effect.forEach(
    targets.value,
    (ref) =>
      environmentThreads
        .refreshCache(appAtomRegistry, ref)
        .pipe(Effect.timeoutOrElse({ duration: "8 seconds", orElse: () => Effect.succeed(false) })),
    { concurrency: 2 },
  );
  return saved.some(Boolean);
}).pipe(Effect.timeoutOrElse({ duration: "22 seconds", orElse: () => Effect.succeed(false) }));

export function installBackgroundThreadRefresh(): () => void {
  const native =
    Platform.OS === "ios"
      ? requireOptionalNativeModule<ThreadRefreshModule>("T3NativeControls")
      : null;
  if (!native?.pendingThreadRefresh) return () => {};

  const enabled = AtomRegistry.toStream(appAtomRegistry, environmentCatalog.catalogValueAtom).pipe(
    Stream.filter((catalog) => catalog.isReady),
    Stream.map((catalog) => !enabledEnvironmentIds(catalog).next().done),
    Stream.changes,
    Stream.runForEach((value) => Effect.promise(() => native.enableThreadRefresh(value))),
  );
  const work = Stream.callback<void>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const signal = () => {
          Queue.offerUnsafe(queue, undefined);
        };
        const subscription = native.addListener("threadRefreshChanged", signal);
        signal();
        return subscription;
      }),
      (subscription) => Effect.sync(() => subscription.remove()),
    ),
  ).pipe(
    Stream.mapEffect(() => Effect.promise(() => native.pendingThreadRefresh())),
    Stream.changes,
    Stream.switchMap((id) =>
      id === null
        ? Stream.empty
        : Stream.fromEffect(
            refresh.pipe(
              Effect.flatMap((saved) =>
                Effect.promise(() => native.finishThreadRefresh(id, saved)),
              ),
            ),
          ),
    ),
    Stream.runDrain,
  );
  const fiber = Effect.runFork(Effect.all([enabled, work], { concurrency: "unbounded" }));
  return () => {
    Effect.runFork(Fiber.interrupt(fiber));
  };
}

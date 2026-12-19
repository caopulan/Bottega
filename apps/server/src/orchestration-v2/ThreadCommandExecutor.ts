import type { ThreadId } from "@renaissancemind/contracts";
import type * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";

export class ThreadCommandExecutor extends Context.Service<
  ThreadCommandExecutor,
  KeyedLock.KeyedLock<ThreadId> & {
    /** Reserve an idle group without waiting while holding some other thread's lock. */
    readonly withIdleThreads: <A, E, R>(
      ids: ReadonlyArray<ThreadId>,
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<Option.Option<A>, E, R>;
    /**
     * One thread deletion plans and commits at a time: each decides what its deleted fork
     * sources keep for the forks still alive. A fork takes it too, as it can add to what is kept.
     * Take it before any thread lock.
     */
    readonly withDeletionLock: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  }
>()("bottega/orchestration-v2/ThreadCommandExecutor") {}

export const make = Effect.gen(function* () {
  const deletion = yield* Semaphore.make(1);
  const locks = new Map<ThreadId, { semaphore: Semaphore.Semaphore; users: number }>();
  const claim = (id: ThreadId, permits: number) => {
    const entry = locks.get(id) ?? { semaphore: Semaphore.makeUnsafe(permits), users: 0 };
    entry.users++;
    locks.set(id, entry);
    return entry.semaphore;
  };
  const drop = (id: ThreadId) => {
    const entry = locks.get(id)!;
    if (--entry.users === 0) locks.delete(id);
  };
  return ThreadCommandExecutor.of({
    activeKeys: Effect.sync(() => Array.from(locks.keys())),
    withLock: Effect.fnUntraced(function* <A, E, R>(id: ThreadId, effect: Effect.Effect<A, E, R>) {
      return yield* Effect.acquireUseRelease(
        Effect.sync(() => claim(id, 1)),
        (lock) => lock.withPermit(effect),
        () => Effect.sync(() => drop(id)),
      );
    }),
    withIdleThreads: Effect.fn("ThreadCommandExecutor.withIdleThreads")(function* <A, E, R>(
      ids: ReadonlyArray<ThreadId>,
      effect: Effect.Effect<A, E, R>,
    ) {
      return yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          const keys = new Set(ids);
          if (Array.from(keys).some((id) => locks.has(id))) return undefined;
          return Array.from(keys, (id) => ({ id, lock: claim(id, 0) }));
        }),
        (held) => (held === undefined ? Effect.succeedNone : Effect.asSome(effect)),
        (held) =>
          Effect.forEach(
            held ?? [],
            ({ id, lock }) => lock.release(1).pipe(Effect.andThen(Effect.sync(() => drop(id)))),
            { discard: true },
          ),
      );
    }),
    withDeletionLock: Effect.fn("ThreadCommandExecutor.withDeletionLock")(function* <A, E, R>(
      effect: Effect.Effect<A, E, R>,
    ) {
      return yield* deletion.withPermit(effect);
    }),
  });
});

export const layer = Layer.effect(ThreadCommandExecutor, make);

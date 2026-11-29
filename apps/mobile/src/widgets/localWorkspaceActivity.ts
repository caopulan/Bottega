import type { WorkspaceActivityProps } from "./workspaceActivitySnapshot";

export interface LocalWorkspaceActivity {
  update(props: WorkspaceActivityProps, staleDate?: Date): Promise<void>;
  end(dismissalPolicy?: "immediate"): Promise<void>;
}
export interface LocalWorkspaceActivityFactory {
  getInstances(): ReadonlyArray<LocalWorkspaceActivity>;
  start(props: WorkspaceActivityProps, url?: string, staleDate?: Date): LocalWorkspaceActivity;
  dismissEnded(): void;
}
const STALE_AFTER_MS = 10 * 60_000;
const HEARTBEAT_MS = 5 * 60_000;

/** Serialize ActivityKit writes, including rapid state changes and user preference changes. */
export function createLocalWorkspaceActivityController(
  loadFactory: () => Promise<LocalWorkspaceActivityFactory>,
  reportError: (error: unknown) => void = () => {},
) {
  type Input = {
    readonly enabled: boolean;
    readonly appActive: boolean;
    readonly snapshot: WorkspaceActivityProps;
    readonly now: number;
  };
  let pending: Input | undefined;
  let draining: Promise<void> | undefined;
  let enabledLast = false;
  let activeLast = false;
  let attempted = false;
  let lastData = "";
  let lastWrite = 0;
  let previousAttention = 0;
  let failureReported = false;
  const update = async (input: Input) => {
    const factory = await loadFactory();
    const active = factory.getInstances();
    if (!input.enabled) {
      for (const instance of active) await instance.end("immediate");
      enabledLast = false;
      activeLast = input.appActive;
      attempted = false;
      lastData = "";
      previousAttention = 0;
      failureReported = false;
      return;
    }
    const foregroundEntry = input.appActive && !activeLast;
    if (!enabledLast || foregroundEntry || input.snapshot.attentionCount > previousAttention) {
      attempted = false;
      failureReported = false;
    }
    enabledLast = true;
    activeLast = input.appActive;
    previousAttention = input.snapshot.attentionCount;
    // Never create activities in the background, or revive a card repeatedly after dismissal.
    if (!input.appActive) return;
    const hasData = input.snapshot.quotas.length > 0 || input.snapshot.attentionCount > 0;
    if (!hasData) {
      for (const instance of active) await instance.end("immediate");
      lastData = "";
      attempted = false;
      return;
    }
    const serialized = JSON.stringify(input.snapshot);
    const staleDate = new Date(input.now + STALE_AFTER_MS);
    if (active.length === 0) {
      if (attempted || !input.snapshot.connected) return;
      attempted = true;
      try {
        factory.dismissEnded();
        factory.start(input.snapshot, input.snapshot.attentionUrl, staleDate);
        lastData = serialized;
        lastWrite = input.now;
      } catch (error) {
        if (!failureReported) {
          failureReported = true;
          reportError(error);
        }
      }
      return;
    }
    attempted = true;
    // Retain a single workspace activity, even after a previous native start raced app resume.
    for (const duplicate of active.slice(1)) await duplicate.end("immediate");
    if (serialized !== lastData || input.now - lastWrite >= HEARTBEAT_MS) {
      await active[0]!.update(input.snapshot, staleDate);
      lastData = serialized;
      lastWrite = input.now;
    }
  };
  const drain = async () => {
    while (pending) {
      const input = pending;
      pending = undefined;
      try {
        await update(input);
      } catch (error) {
        if (!failureReported) {
          failureReported = true;
          reportError(error);
        }
      }
    }
  };
  const ensureDrain = () => {
    if (!draining)
      draining = drain().finally(() => {
        draining = undefined;
        if (pending) void ensureDrain();
      });
    return draining;
  };
  return {
    sync(input: Input) {
      pending = input;
      return ensureDrain();
    },
  };
}

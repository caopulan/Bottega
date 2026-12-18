import { useSyncExternalStore } from "react";
import { AccessibilityInfo, AppState } from "react-native";

type Listener = () => void;

export function subscribeAppState(onChange: Listener): () => void {
  const subscription = AppState.addEventListener("change", () => onChange());
  return () => subscription.remove();
}

export function isAppActive(): boolean {
  return AppState.currentState === "active";
}

/** Runs `onActive` each time the app returns to the foreground. */
export function subscribeAppActive(onActive: Listener): () => void {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") onActive();
  });
  return () => subscription.remove();
}

export function useAppActive(): boolean {
  return useSyncExternalStore(subscribeAppState, isAppActive);
}

function isAppForeground(): boolean {
  return AppState.currentState !== "background";
}

/**
 * True unless the app is backgrounded. Unlike useAppActive, the transient
 * "inactive" state (Control Center, the app switcher, a system prompt) still
 * counts as foreground, so live streams do not reconnect around it.
 */
export function useAppForeground(): boolean {
  return useSyncExternalStore(subscribeAppState, isAppForeground);
}

export interface ForegroundGraceSnapshot {
  readonly live: boolean;
  readonly generation: number;
}

export const DEFAULT_FOREGROUND_GRACE_MS = 25_000;

export function createForegroundGraceStore(options?: {
  readonly graceMs?: number;
  readonly now?: () => number;
  readonly readAppState?: () => string;
  readonly subscribe?: (listener: (state: string) => void) => () => void;
}) {
  const graceMs = options?.graceMs ?? DEFAULT_FOREGROUND_GRACE_MS;
  const now = options?.now ?? Date.now;
  const readAppState = options?.readAppState ?? (() => AppState.currentState);
  const subscribeSource =
    options?.subscribe ??
    ((listener: (state: string) => void) => {
      const subscription = AppState.addEventListener("change", listener);
      return () => subscription.remove();
    });

  let snapshot: ForegroundGraceSnapshot = {
    live: readAppState() !== "background",
    generation: 0,
  };
  let backgroundedAtMs: number | null = snapshot.live ? null : now();
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribeSource: (() => void) | null = null;
  const listeners = new Set<Listener>();

  const emit = (next: ForegroundGraceSnapshot) => {
    if (next.live === snapshot.live && next.generation === snapshot.generation) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const clearGraceTimer = () => {
    if (graceTimer !== null) {
      clearTimeout(graceTimer);
      graceTimer = null;
    }
  };

  const handleAppState = (nextState: string) => {
    if (nextState === "background") {
      if (backgroundedAtMs === null) backgroundedAtMs = now();
      if (snapshot.live && graceTimer === null) {
        graceTimer = setTimeout(() => {
          graceTimer = null;
          emit({ live: false, generation: snapshot.generation });
        }, graceMs);
      }
      return;
    }

    const elapsed = backgroundedAtMs === null ? 0 : now() - backgroundedAtMs;
    backgroundedAtMs = null;
    clearGraceTimer();
    if (!snapshot.live) {
      emit({ live: true, generation: snapshot.generation });
    } else if (elapsed >= graceMs) {
      // If the OS suspended JS before the grace timer fired, bump generation so
      // mounted stream WebViews remount cleanly instead of keeping a dead socket.
      emit({ live: true, generation: snapshot.generation + 1 });
    }
  };

  const subscribe = (onChange: Listener) => {
    listeners.add(onChange);
    if (unsubscribeSource === null) {
      const live = readAppState() !== "background";
      snapshot = { live, generation: snapshot.generation };
      backgroundedAtMs = live ? null : now();
      unsubscribeSource = subscribeSource(handleAppState);
    }
    return () => {
      listeners.delete(onChange);
      if (listeners.size === 0) {
        clearGraceTimer();
        unsubscribeSource?.();
        unsubscribeSource = null;
        backgroundedAtMs = null;
      }
    };
  };

  const getSnapshot = () => snapshot;

  return { subscribe, getSnapshot };
}

const defaultForegroundGraceStore = createForegroundGraceStore();

/**
 * Keeps live stream views mounted through a brief background grace window so
 * quick app switches return without tearing down and reloading the WebView.
 */
export function useAppForegroundWithGrace(): ForegroundGraceSnapshot {
  return useSyncExternalStore(
    defaultForegroundGraceStore.subscribe,
    defaultForegroundGraceStore.getSnapshot,
  );
}

// Null until the native seed resolves; read as reduced so animated consumers
// never start motion a reduce-motion user has turned off.
let reduceMotionEnabled: boolean | null = null;
const reduceMotionListeners = new Set<Listener>();
let reduceMotionSubscription: { remove: () => void } | null = null;

function setReduceMotionEnabled(next: boolean) {
  if (next === reduceMotionEnabled) return;
  reduceMotionEnabled = next;
  for (const listener of reduceMotionListeners) listener();
}

export function subscribeReduceMotion(onChange: Listener): () => void {
  reduceMotionListeners.add(onChange);
  if (reduceMotionSubscription === null) {
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotionEnabled,
    );
    reduceMotionSubscription = subscription;
    // The native event only reports changes; seed the current value once per
    // observation, and drop a seed that resolves after observation stopped.
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (enabled) => {
        if (reduceMotionSubscription === subscription) setReduceMotionEnabled(enabled);
      },
      () => undefined,
    );
  }
  return () => {
    reduceMotionListeners.delete(onChange);
    if (reduceMotionListeners.size === 0) {
      reduceMotionSubscription?.remove();
      reduceMotionSubscription = null;
      // Changes made while nobody observed were never reported, so the cached
      // value can be stale; the next subscriber reseeds from native.
      reduceMotionEnabled = null;
    }
  };
}

export function readReduceMotionEnabled(): boolean {
  return reduceMotionEnabled ?? true;
}

export function useReduceMotionEnabled(): boolean {
  return useSyncExternalStore(subscribeReduceMotion, readReduceMotionEnabled);
}

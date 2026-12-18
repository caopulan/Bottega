import { describe, expect, it, vi } from "vite-plus/test";

const native = vi.hoisted(() => ({
  enabled: false,
  listeners: new Set<(enabled: boolean) => void>(),
}));

vi.mock("react-native", () => ({
  AppState: { currentState: "active", addEventListener: vi.fn() },
  AccessibilityInfo: {
    addEventListener: (_event: string, listener: (enabled: boolean) => void) => {
      native.listeners.add(listener);
      return { remove: () => native.listeners.delete(listener) };
    },
    isReduceMotionEnabled: () => Promise.resolve(native.enabled),
  },
}));

import {
  createForegroundGraceStore,
  readReduceMotionEnabled,
  subscribeReduceMotion,
} from "./appState";

describe("reduce motion store", () => {
  it("reseeds from native after observation stops and restarts", async () => {
    native.enabled = false;
    const unsubscribe = subscribeReduceMotion(() => undefined);
    await Promise.resolve();
    expect(readReduceMotionEnabled()).toBe(false);
    unsubscribe();

    // Changed while nobody listened: no event reaches the store.
    native.enabled = true;
    const unsubscribeAgain = subscribeReduceMotion(() => undefined);
    // Unknown until the reseed lands, which reads as reduced, not the stale false.
    expect(readReduceMotionEnabled()).toBe(true);
    await Promise.resolve();
    expect(readReduceMotionEnabled()).toBe(true);
    unsubscribeAgain();
  });

  it("ignores a seed that resolves after the last unsubscribe", async () => {
    native.enabled = false;
    subscribeReduceMotion(() => undefined)();
    await Promise.resolve();
    expect(readReduceMotionEnabled()).toBe(true);
  });
});

describe("foreground grace store", () => {
  it("keeps streams live across brief background switches without remounting", () => {
    vi.useFakeTimers();
    try {
      let current = "active";
      let nowMs = 1_000;
      const listeners = new Set<(state: string) => void>();
      const emitState = (next: string) => {
        current = next;
        for (const listener of listeners) listener(next);
      };
      const store = createForegroundGraceStore({
        graceMs: 25_000,
        now: () => nowMs,
        readAppState: () => current,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      });
      const notifications = vi.fn();
      const unsubscribe = store.subscribe(notifications);

      expect(store.getSnapshot()).toEqual({ live: true, generation: 0 });
      emitState("background");
      nowMs += 15_000;
      vi.advanceTimersByTime(15_000);
      expect(store.getSnapshot()).toEqual({ live: true, generation: 0 });

      emitState("inactive");
      expect(store.getSnapshot()).toEqual({ live: true, generation: 0 });
      expect(notifications).not.toHaveBeenCalled();

      // Returning cancels the pending grace timer.
      nowMs += 30_000;
      vi.advanceTimersByTime(30_000);
      expect(store.getSnapshot()).toEqual({ live: true, generation: 0 });
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("tears down after the grace window expires and recovers on return", () => {
    vi.useFakeTimers();
    try {
      let current = "active";
      let nowMs = 1_000;
      const listeners = new Set<(state: string) => void>();
      const emitState = (next: string) => {
        current = next;
        for (const listener of listeners) listener(next);
      };
      const store = createForegroundGraceStore({
        graceMs: 25_000,
        now: () => nowMs,
        readAppState: () => current,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      });
      const unsubscribe = store.subscribe(() => undefined);

      emitState("background");
      nowMs += 25_000;
      vi.advanceTimersByTime(25_000);
      expect(store.getSnapshot()).toEqual({ live: false, generation: 0 });

      emitState("active");
      expect(store.getSnapshot()).toEqual({ live: true, generation: 0 });
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("bumps generation if the OS suspended JS past grace before the timer ran", () => {
    vi.useFakeTimers();
    try {
      let current = "active";
      let nowMs = 1_000;
      const listeners = new Set<(state: string) => void>();
      const emitState = (next: string) => {
        current = next;
        for (const listener of listeners) listener(next);
      };
      const store = createForegroundGraceStore({
        graceMs: 25_000,
        now: () => nowMs,
        readAppState: () => current,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      });
      const unsubscribe = store.subscribe(() => undefined);

      emitState("background");
      // Wall clock advances past grace without JS timers running (simulating iOS suspension).
      nowMs += 120_000;
      emitState("inactive");
      expect(store.getSnapshot()).toEqual({ live: true, generation: 1 });
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });
});

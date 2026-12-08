import type { Wakeups } from "@renaissancemind/client-runtime/connection";

const MOBILE_LONG_BACKGROUND_AFTER_MS = 10_000;
const backgroundRefreshListeners = new Set<() => void>();

export function onBackgroundRefreshWake(listener: () => void) {
  backgroundRefreshListeners.add(listener);
  return () => backgroundRefreshListeners.delete(listener);
}

export function wakeForBackgroundRefresh() {
  for (const listener of backgroundRefreshListeners) listener();
}

export type MobileApplicationActiveWakeup = Extract<
  Wakeups.ConnectionWakeup,
  "application-active-probe" | "application-active-long"
>;

export function mobileApplicationActiveWakeup(
  backgroundedAtMs: number | null,
  activeAtMs: number,
): MobileApplicationActiveWakeup {
  return backgroundedAtMs !== null &&
    activeAtMs - backgroundedAtMs >= MOBILE_LONG_BACKGROUND_AFTER_MS
    ? "application-active-long"
    : "application-active-probe";
}

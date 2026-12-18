import type { Wakeups } from "@renaissancemind/client-runtime/connection";

// Align with iOS's ~30s beginBackgroundTask grace window so brief app switches
// probe the incumbent socket instead of forcing a full cursor resubscribe.
const MOBILE_LONG_BACKGROUND_AFTER_MS = 25_000;
const MOBILE_GRACE_ALIVE_CEILING_MS = 60_000;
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

export interface MobileForegroundWakeOptions {
  readonly graceExpired?: boolean | undefined;
}

export function mobileApplicationActiveWakeup(
  backgroundedAtMs: number | null,
  activeAtMs: number,
  options?: MobileForegroundWakeOptions,
): MobileApplicationActiveWakeup {
  if (options?.graceExpired === true) {
    return "application-active-long";
  }
  if (options?.graceExpired === false) {
    return backgroundedAtMs !== null &&
      activeAtMs - backgroundedAtMs >= MOBILE_GRACE_ALIVE_CEILING_MS
      ? "application-active-long"
      : "application-active-probe";
  }
  return backgroundedAtMs !== null &&
    activeAtMs - backgroundedAtMs >= MOBILE_LONG_BACKGROUND_AFTER_MS
    ? "application-active-long"
    : "application-active-probe";
}

import type { SidebarStatusRingMode } from "@renaissancemind/contracts/settings";

export const STATUS_RING_SIZE = 30;
export const STATUS_RING_GAP = 4;
const MIN_RING_SIZE = 24;
export function statusAccessorySize(count: number, size = STATUS_RING_SIZE) {
  return count === 0 ? 0 : count * size + (count - 1) * STATUS_RING_GAP;
}
export function fitStatusAccessory(
  count: number,
  space: number,
  options?: {
    readonly mode?: SidebarStatusRingMode;
    readonly showEmpty?: boolean;
  },
) {
  const mode = options?.mode ?? "auto";
  const showEmpty = options?.showEmpty ?? false;
  if (mode === "hidden" || space < MIN_RING_SIZE) return null;
  if (count === 0) {
    if (!showEmpty) return null;
    const size = Math.min(STATUS_RING_SIZE, space);
    return { compact: false, size, extent: size };
  }
  if (mode === "compact") {
    const size = Math.min(STATUS_RING_SIZE, space);
    return { compact: true, size, extent: size };
  }
  if (mode === "expanded") {
    const maxRing = Math.floor((space - (count - 1) * STATUS_RING_GAP) / count);
    const size = Math.max(MIN_RING_SIZE, Math.min(STATUS_RING_SIZE, maxRing));
    return { compact: false, size, extent: statusAccessorySize(count, size) };
  }
  const compact = statusAccessorySize(count) > space;
  return {
    compact,
    size: compact ? Math.min(STATUS_RING_SIZE, space) : STATUS_RING_SIZE,
    extent: compact ? Math.min(STATUS_RING_SIZE, space) : statusAccessorySize(count),
  };
}

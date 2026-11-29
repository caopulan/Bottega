export const STATUS_RING_SIZE = 30;
export const STATUS_RING_GAP = 4;
const MIN_RING_SIZE = 24;
export function statusAccessorySize(count: number, size = STATUS_RING_SIZE) {
  return count === 0 ? 0 : count * size + (count - 1) * STATUS_RING_GAP;
}
export function fitStatusAccessory(count: number, space: number) {
  if (count === 0 || space < MIN_RING_SIZE) return null;
  const compact = statusAccessorySize(count) > space;
  return {
    compact,
    size: compact ? Math.min(STATUS_RING_SIZE, space) : STATUS_RING_SIZE,
    extent: compact ? Math.min(STATUS_RING_SIZE, space) : statusAccessorySize(count),
  };
}

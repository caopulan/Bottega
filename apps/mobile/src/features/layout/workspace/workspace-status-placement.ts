import type { NativeLayoutMetrics } from "../../../lib/reserved-regions";

export interface WorkspaceBarRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface WorkspaceBarGeometry {
  readonly width: number;
  readonly height: number;
  readonly safeArea: NativeLayoutMetrics["safeArea"];
  readonly verticalBarEdge: NativeLayoutMetrics["verticalBarEdge"];
  readonly tabBar: WorkspaceBarRect;
  readonly occupied: ReadonlyArray<WorkspaceBarRect>;
}
export const STATUS_RING_SIZE = 30;
export const STATUS_RING_GAP = 4;
const BAR_GAP = 6;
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
const right = (rect: WorkspaceBarRect) => rect.x + rect.width;
const bottom = (rect: WorkspaceBarRect) => rect.y + rect.height;
const overlaps = (a: number, b: number, c: number, d: number) => a < d && c < b;

/** Use the actual tab-item group, not the native bar's enclosing full-window safe area. */
export function workspaceStatusPlacement(geometry: WorkspaceBarGeometry, count: number) {
  const { tabBar: tab, safeArea, width, height, occupied, verticalBarEdge } = geometry;
  if (count === 0 || tab.width <= 0 || tab.height <= 0) return null;
  if (verticalBarEdge !== "none") {
    const centerX = tab.x + tab.width / 2;
    // System rails can occupy the side safe area; align with their actual item centers.
    const left = Math.max(0, Math.min(width - STATUS_RING_SIZE, centerX - STATUS_RING_SIZE / 2));
    const end = tab.y - BAR_GAP;
    const blockers = occupied
      .filter(
        (rect) =>
          overlaps(left, left + STATUS_RING_SIZE, rect.x, right(rect)) &&
          rect.y < end &&
          bottom(rect) > safeArea.top,
      )
      .sort((a, b) => bottom(b) - bottom(a));
    let cursor = end;
    for (const rect of blockers) {
      const fit = fitStatusAccessory(count, cursor - Math.max(safeArea.top, bottom(rect)));
      if (fit)
        return {
          ...fit,
          direction: "column" as const,
          x: centerX - fit.size / 2,
          y: cursor - fit.extent,
        };
      cursor = Math.min(cursor, rect.y - BAR_GAP);
    }
    const fit = fitStatusAccessory(count, cursor - safeArea.top);
    if (!fit) return null;
    return {
      ...fit,
      direction: "column" as const,
      x: centerX - fit.size / 2,
      y: cursor - fit.extent,
    };
  }
  const centerY = tab.y + tab.height / 2;
  const top = Math.max(0, Math.min(height - STATUS_RING_SIZE, centerY - STATUS_RING_SIZE / 2));
  let leftEdge = safeArea.left;
  let rightEdge = width - safeArea.right;
  for (const rect of occupied) {
    if (!overlaps(top, top + STATUS_RING_SIZE, rect.y, bottom(rect))) continue;
    if (rect.x < tab.x) leftEdge = Math.max(leftEdge, Math.min(tab.x, right(rect)));
    if (right(rect) > right(tab)) rightEdge = Math.min(rightEdge, Math.max(right(tab), rect.x));
  }
  const leftSpace = tab.x - BAR_GAP - leftEdge;
  const rightSpace = rightEdge - right(tab) - BAR_GAP;
  const useLeft = leftSpace >= rightSpace;
  const fit = fitStatusAccessory(count, useLeft ? leftSpace : rightSpace);
  if (!fit) return null;
  return {
    ...fit,
    direction: "row" as const,
    x: useLeft ? tab.x - BAR_GAP - fit.extent : right(tab) + BAR_GAP,
    y: centerY - fit.size / 2,
  };
}

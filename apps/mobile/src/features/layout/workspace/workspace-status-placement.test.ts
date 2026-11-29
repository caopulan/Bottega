import { describe, expect, it } from "vite-plus/test";
import {
  workspaceStatusPlacement,
  fitStatusAccessory,
  type WorkspaceBarGeometry,
} from "./workspace-status-placement";
const geometry = (patch: Partial<WorkspaceBarGeometry> = {}): WorkspaceBarGeometry => ({
  width: 430,
  height: 900,
  safeArea: { top: 50, bottom: 34, left: 0, right: 0 },
  verticalBarEdge: "none",
  tabBar: { x: 70, y: 815, width: 240, height: 48 },
  occupied: [],
  ...patch,
});
describe("workspace status dock", () => {
  it("places rings beside the actual bottom tab group on the same line", () => {
    const result = workspaceStatusPlacement(geometry({ width: 540 }), 3)!;
    expect(result).toMatchObject({ direction: "row", compact: false, x: 316, y: 824 });
  });
  it("compacts to a single counter rather than covering the buttons on a narrow display", () => {
    const result = workspaceStatusPlacement(geometry(), 4)!;
    expect(result).toMatchObject({ direction: "row", compact: true, x: 316, y: 824 });
  });
  it("stacks above a right or left rail and follows the rail when the Duo changes edges", () => {
    for (const [edge, x] of [
      ["right", 830],
      ["left", 8],
    ] as const) {
      const result = workspaceStatusPlacement(
        geometry({
          width: 890,
          height: 690,
          verticalBarEdge: edge,
          tabBar: { x, y: 310, width: 48, height: 240 },
        }),
        4,
      )!;
      expect(result).toMatchObject({ direction: "column", compact: false, x: x + 9, y: 172 });
    }
  });
  it("avoids reserved space and other native toolbar controls", () => {
    const result = workspaceStatusPlacement(
      geometry({ occupied: [{ x: 310, y: 815, width: 120, height: 48 }] }),
      4,
    )!;
    expect(result).toMatchObject({ direction: "row", compact: true, x: 34 });
    expect(fitStatusAccessory(4, 12)).toBeNull();
  });
});

import { describe, expect, it } from "vite-plus/test";
import { fitStatusAccessory, statusAccessorySize } from "./workspace-status-placement";
describe("workspace status accessory", () => {
  it("retains individual status counts when the dock has room", () => {
    expect(fitStatusAccessory(3, 98)).toEqual({ compact: false, size: 30, extent: 98 });
    expect(statusAccessorySize(4)).toBe(132);
  });
  it("compacts on narrow docks without covering other controls", () => {
    expect(fitStatusAccessory(4, 60)).toEqual({ compact: true, size: 30, extent: 30 });
    expect(fitStatusAccessory(4, 12)).toBeNull();
  });
  it("honors explicit status ring display mode and empty ring preference", () => {
    expect(fitStatusAccessory(3, 120, { mode: "hidden" })).toBeNull();
    expect(fitStatusAccessory(3, 120, { mode: "compact" })).toEqual({
      compact: true,
      size: 30,
      extent: 30,
    });
    expect(fitStatusAccessory(3, 80, { mode: "expanded" })).toEqual({
      compact: false,
      size: 24,
      extent: 80,
    });
    expect(fitStatusAccessory(0, 80, { showEmpty: true })).toEqual({
      compact: false,
      size: 30,
      extent: 30,
    });
    expect(fitStatusAccessory(0, 80, { showEmpty: false })).toBeNull();
  });
});

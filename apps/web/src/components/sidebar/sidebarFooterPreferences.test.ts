import { describe, expect, it } from "vite-plus/test";
import {
  isDefaultSidebarFooterOrder,
  isDefaultSidebarFooterSettings,
  moveSidebarFooterItem,
  RESET_SIDEBAR_FOOTER_SETTINGS,
  resolveSidebarFooterOrder,
  resolveSidebarFooterVisibility,
  setSidebarFooterItem,
} from "./sidebarFooterPreferences";

describe("sidebar footer preferences", () => {
  it("defaults to all buttons visible in canonical order", () => {
    const defaults = { sidebarFooterItems: {}, sidebarFooterOrder: [] };
    expect(resolveSidebarFooterOrder(defaults.sidebarFooterOrder)).toEqual([
      "pullRequests",
      "issues",
      "usage",
    ]);
    expect(resolveSidebarFooterVisibility(defaults)).toEqual({
      pullRequests: true,
      issues: true,
      usage: true,
    });
    expect(isDefaultSidebarFooterSettings(defaults)).toBe(true);
  });

  it("stores sparse visibility overrides and cleans them when returning to default", () => {
    const hidden = setSidebarFooterItem({ sidebarFooterItems: {} }, "usage", false);
    expect(hidden).toEqual({ usage: false });
    expect(resolveSidebarFooterVisibility({ sidebarFooterItems: hidden })).toEqual({
      pullRequests: true,
      issues: true,
      usage: false,
    });
    expect(
      isDefaultSidebarFooterSettings({ sidebarFooterItems: hidden, sidebarFooterOrder: [] }),
    ).toBe(false);
    expect(setSidebarFooterItem({ sidebarFooterItems: hidden }, "usage", true)).toEqual({});
  });

  it("reorders buttons, ignores unknown ids, and clears order when moved back to default", () => {
    const moved = moveSidebarFooterItem([], "usage", 0);
    expect(moved).toEqual(["usage", "pullRequests", "issues"]);
    expect(isDefaultSidebarFooterOrder(moved)).toBe(false);
    expect(resolveSidebarFooterOrder(["usage", "unknown", "usage"])).toEqual([
      "usage",
      "pullRequests",
      "issues",
    ]);
    expect(moveSidebarFooterItem(moved, "usage", 2)).toEqual([]);
    expect(isDefaultSidebarFooterSettings(RESET_SIDEBAR_FOOTER_SETTINGS)).toBe(true);
  });
});

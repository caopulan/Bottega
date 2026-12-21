import { describe, expect, it } from "vite-plus/test";
import { buildWorkspaceRailStatusItems, type RailStatusGroup } from "./workspace-rail-status-items";

describe("UIKit workspace rail status controls", () => {
  const item = (id: string, onPress: () => void = () => {}) => ({ id, title: id, onPress });
  it("uses native menu buttons instead of re-hosted custom views, with lowest overflow priority", () => {
    let selected = "";
    const groups: RailStatusGroup[] = [
      {
        kind: "working",
        label: "Working",
        items: [
          item("one", () => {
            selected = "one";
          }),
          item("two"),
        ],
      },
      { kind: "done", label: "Done", items: [item("three")] },
    ];
    const controls = buildWorkspaceRailStatusItems({
      groups,
      dark: false,
      emptyLabel: "No active sessions",
      maxSeparate: 2,
    });
    expect(controls).toHaveLength(2);
    for (const control of controls) {
      expect(control).toMatchObject({
        type: "item",
        axisBehavior: "verticalPreferred",
        visibilityPriority: "low",
      });
      expect(control).not.toHaveProperty("render");
    }
    const control = controls[0]!;
    if (control.type !== "item" || "render" in control || !control.menu)
      throw Error("Expected a native menu");
    expect(control.icon).toEqual({ type: "sfSymbol", name: "2.circle" });
    const first = control.menu.children[0]!;
    if (first.type !== "menuItem") throw Error("Expected a session action");
    first.onPress?.();
    expect(selected).toBe("one");
  });
  it("combines excess groups in one native menu instead of crowding function keys", () => {
    const groups: RailStatusGroup[] = [
      { kind: "working", label: "Working", items: [item("one")] },
      { kind: "attention", label: "Input", items: [item("two")] },
      { kind: "done", label: "Done", items: [item("three")] },
    ];
    const controls = buildWorkspaceRailStatusItems({
      groups,
      dark: false,
      emptyLabel: "No active sessions",
      maxSeparate: 2,
    });
    expect(controls).toHaveLength(1);
    const control = controls[0]!;
    if (control.type !== "item" || "render" in control || !control.menu)
      throw Error("Expected a native menu");
    expect(control.icon).toEqual({ type: "sfSymbol", name: "3.circle" });
    expect(control.menu.children).toHaveLength(3);
  });
  it("shows a zero count without creating a nonfunctional interaction target", () => {
    expect(
      buildWorkspaceRailStatusItems({
        groups: [],
        dark: false,
        emptyLabel: "No active sessions",
        maxSeparate: 2,
      }),
    ).toMatchObject([
      {
        id: "workspace-status-empty",
        disabled: true,
        icon: { type: "sfSymbol", name: "0.circle" },
      },
    ]);
  });

  it("supports hidden, compact, expanded, and hidden-empty status ring preferences", () => {
    const groups: RailStatusGroup[] = [
      { kind: "working", label: "Working", items: [item("one")] },
      { kind: "attention", label: "Needs attention", items: [item("two")] },
      { kind: "done", label: "Done", items: [item("three")] },
    ];
    expect(
      buildWorkspaceRailStatusItems({
        groups,
        dark: false,
        emptyLabel: "No active sessions",
        maxSeparate: 2,
        mode: "hidden",
      }),
    ).toEqual([]);
    expect(
      buildWorkspaceRailStatusItems({
        groups: [],
        dark: false,
        emptyLabel: "No active sessions",
        maxSeparate: 2,
        showEmpty: false,
      }),
    ).toEqual([]);
    expect(
      buildWorkspaceRailStatusItems({
        groups,
        dark: false,
        emptyLabel: "No active sessions",
        maxSeparate: 2,
        mode: "expanded",
      }),
    ).toHaveLength(3);
    expect(
      buildWorkspaceRailStatusItems({
        groups: groups.slice(0, 2),
        dark: false,
        emptyLabel: "No active sessions",
        maxSeparate: 2,
        mode: "compact",
      }),
    ).toMatchObject([{ id: "workspace-status-summary" }]);
  });
});

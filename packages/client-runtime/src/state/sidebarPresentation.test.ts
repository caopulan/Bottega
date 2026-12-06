import { describe, expect, it } from "vite-plus/test";
import {
  resolveSidebarSessionFrame,
  resolveSidebarThreadSection,
  sidebarStatusHasFlow,
  type SidebarThreadStatus,
} from "./sidebarPresentation.ts";

describe("shared sidebar presentation", () => {
  it("gives snoozed and settled membership precedence over pins across clients", () => {
    expect(resolveSidebarThreadSection({ snoozed: true, settled: true, pinned: true })).toBe(
      "snoozed",
    );
    expect(resolveSidebarThreadSection({ snoozed: false, settled: true, pinned: true })).toBe(
      "settled",
    );
    expect(resolveSidebarThreadSection({ snoozed: false, settled: false, pinned: true })).toBe(
      "pinned",
    );
    expect(resolveSidebarThreadSection({ snoozed: false, settled: false, pinned: false })).toBe(
      "active",
    );
  });
  it("maps mobile and desktop status frames to the same categories", () => {
    const statuses = [
      "approval",
      "limited",
      "input",
      "request",
      "failed",
      "preparing",
      "working",
      "waiting",
      "ready",
    ] as const satisfies ReadonlyArray<SidebarThreadStatus>;
    expect(
      statuses.map((status) => resolveSidebarSessionFrame({ status, woke: false, unread: false })),
    ).toEqual([
      "approval",
      "approval",
      "input",
      "request",
      "failed",
      undefined,
      "working",
      "waiting",
      undefined,
    ]);
    expect(resolveSidebarSessionFrame({ status: "waiting", woke: false, unread: true })).toBe(
      "waiting",
    );
    expect(resolveSidebarSessionFrame({ status: "working", woke: false, unread: true })).toBe(
      "working",
    );
    expect(
      resolveSidebarSessionFrame({ status: "preparing", woke: true, unread: true }),
    ).toBeUndefined();
    expect(resolveSidebarSessionFrame({ status: "ready", woke: true, unread: true })).toBe("woke");
    expect(resolveSidebarSessionFrame({ status: "ready", woke: false, unread: true })).toBe("done");
    expect(
      (
        [
          "working",
          "waiting",
          "approval",
          "input",
          "request",
          "failed",
          "woke",
          "done",
          "attention",
          undefined,
        ] as const
      ).filter(sidebarStatusHasFlow),
    ).toEqual(["approval", "input", "request", "failed", "woke", "done", "attention"]);
  });
});

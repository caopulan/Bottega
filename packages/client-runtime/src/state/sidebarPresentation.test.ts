import { describe, expect, it } from "vite-plus/test";
import { ProviderInstanceId } from "@renaissancemind/contracts";
import {
  resolveSidebarRowStatus,
  resolveSidebarSessionFrame,
  resolveSidebarThreadSection,
  sidebarStatusHasFlow,
  type SidebarThreadStatus,
} from "./sidebarPresentation.ts";

describe("shared sidebar presentation", () => {
  it("shows a waiting coding session as working until its linked Bot work finishes", () => {
    const thread = {
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      pendingSubagentRequest: null,
      pendingGuestMessageCount: 0,
      latestRun: null,
      runtime: {
        status: "idle" as const,
        activeRunId: null,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: null,
        updatedAt: "2026-12-01T00:00:00Z",
      },
    };
    expect(resolveSidebarRowStatus(thread)).toBe("waiting");
    expect(resolveSidebarRowStatus({ ...thread, linkedBotRunning: true })).toBe("working");
    expect(resolveSidebarRowStatus({ ...thread, linkedBotRunning: false })).toBe("waiting");
  });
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
      statuses.map((status) =>
        resolveSidebarSessionFrame({ status, woke: true, unread: true, silent: true }),
      ),
    ).toEqual([
      "approval",
      undefined,
      "input",
      "request",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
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

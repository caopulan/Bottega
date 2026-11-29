import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { buildSidebarStatusGroups } from "@t3tools/client-runtime/state/sidebar-status-summary";
import { expect, it } from "vite-plus/test";
import { makeThreadShellFixture } from "../test-fixtures";
import { buildWorkspaceActivitySnapshot } from "./workspaceActivitySnapshot";
import type { SubscriptionUsageSnapshot } from "./subscriptionUsageSnapshot";

const now = "2026-11-29T07:00:00.000Z";
const env = EnvironmentId.make("mac");
const project = ProjectId.make("project");
const usage: SubscriptionUsageSnapshot = {
  checkedAt: Date.parse(now),
  providers: [
    {
      name: "Codex",
      detail: "",
      expiresAt: Date.parse(now) + 600000,
      totalWindows: 2,
      windows: [
        { label: "5h", remaining: 40, reset: "" },
        { label: "Weekly", remaining: 70, reset: "" },
      ],
    },
    {
      name: "Kimi Code",
      colors: { light: "#0284c7", dark: "#38bdf8" },
      detail: "",
      expiresAt: Date.parse(now) + 600000,
      totalWindows: 1,
      windows: [{ label: "Weekly", remaining: 10, reset: "" }],
    },
  ],
};
it("combines the tightest quotas and only sessions that need the user", () => {
  const threads = [
    makeThreadShellFixture({
      environmentId: env,
      id: ThreadId.make("approval"),
      projectId: project,
      title: "Approve changes",
      hasPendingApprovals: true,
    }),
    makeThreadShellFixture({
      environmentId: env,
      id: ThreadId.make("input"),
      projectId: project,
      title: "Choose option",
      hasPendingUserInput: true,
    }),
    makeThreadShellFixture({
      environmentId: env,
      id: ThreadId.make("ordinary"),
      projectId: project,
      title: "Idle",
    }),
  ];
  const groups = buildSidebarStatusGroups({
    threads,
    delegatedUnderParent: new Set(),
    localLastVisitedAtById: {},
    projectByKey: new Map(),
    projectDisplayNameByKey: new Map(),
    now,
  });
  const snapshot = buildWorkspaceActivitySnapshot({
    usage,
    groups,
    connected: true,
    usageUrl: "t3-showai://settings/usage?tab=limits",
    homeUrl: "t3-showai://",
    threadUrl: (item) => `t3-showai://threads/${item.thread.environmentId}/${item.thread.id}`,
  });
  expect(snapshot.quotas.map((entry) => entry.name)).toEqual(["Kimi Code", "Codex"]);
  expect(snapshot.quotas[0]).toMatchObject({
    colors: { light: "#0284c7", dark: "#38bdf8" },
    windows: [{ label: "Weekly", remaining: 10 }],
  });
  expect(snapshot.attentionCount).toBe(2);
  expect(snapshot.attention.map((item) => item.title)).toEqual([
    "Approve changes",
    "Choose option",
  ]);
  expect(snapshot.attentionUrl).toBe("t3-showai://threads/mac/approval");
  expect(new TextEncoder().encode(JSON.stringify(snapshot)).length).toBeLessThan(4000);
});

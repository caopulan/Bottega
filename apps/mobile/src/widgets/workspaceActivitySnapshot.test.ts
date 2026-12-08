import { EnvironmentId, ProjectId, ProviderInstanceId, ThreadId } from "@renaissancemind/contracts";
import { buildSidebarStatusGroups } from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { expect, it } from "vite-plus/test";
import { makeThreadShellFixture } from "../test-fixtures";
import { buildWorkspaceActivitySnapshot } from "./workspaceActivitySnapshot";
import {
  buildWorkspaceStatusWidgetSnapshot,
  workspaceStatusWidgetTimeline,
} from "./workspaceStatusWidgetTimeline";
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
      expiresAt: Date.parse(now) + 300000,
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
      id: ThreadId.make("working"),
      projectId: project,
      title: "Running",
      runtime: {
        status: "running",
        activeRunId: null,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: null,
        updatedAt: now,
      },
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
    usageUrl: "bottega://settings/usage?tab=limits",
    homeUrl: "bottega://",
    threadUrl: (item) => `bottega://threads/${item.thread.environmentId}/${item.thread.id}`,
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
  expect(snapshot.attentionUrl).toBe("bottega://threads/mac/approval");
  const widget = buildWorkspaceStatusWidgetSnapshot(snapshot, groups, usage);
  expect(widget).toMatchObject({ attentionCount: 2, workingCount: 1, url: snapshot.attentionUrl });
  expect(widget.quotas.map(({ name, remaining }) => [name, remaining])).toEqual([
    ["Kimi Code", 10],
    ["Codex", 40],
  ]);
  const more = buildWorkspaceStatusWidgetSnapshot(snapshot, groups, {
    ...usage,
    providers: [
      ...usage.providers,
      ...["Claude", "Gemini", "Cursor", "Antigravity"].map((name, index) => ({
        name,
        detail: "",
        expiresAt: Date.parse(now) + 600000,
        totalWindows: 1,
        windows: [{ label: "Weekly", remaining: (index + 1) * 15, reset: "" }],
      })),
    ],
  });
  expect(more.quotas.map((quota) => quota.name)).toEqual([
    "Kimi Code",
    "Claude",
    "Gemini",
    "Codex",
  ]);
  expect(more.hiddenQuotaCount).toBe(2);
  const observedAt = Date.parse(now);
  const timeline = workspaceStatusWidgetTimeline(widget, observedAt);
  expect(timeline.map((entry) => entry.date.getTime())).toEqual([
    observedAt,
    observedAt + 300000,
    observedAt + 600000,
  ]);
  expect(timeline[1]?.props.observedAt).toBe(observedAt);
  expect(new TextEncoder().encode(JSON.stringify(snapshot)).length).toBeLessThan(4000);
});

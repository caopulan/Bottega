import { expect, it } from "vite-plus/test";
import {
  createLocalWorkspaceActivityController,
  type LocalWorkspaceActivity,
} from "./localWorkspaceActivity";
import type { WorkspaceActivityProps } from "./workspaceActivitySnapshot";
const snapshot: WorkspaceActivityProps = {
  usageUrl: "t3-chunqiu://usage",
  attentionUrl: "t3-chunqiu://",
  checkedAt: 1000,
  connected: true,
  quotas: [{ name: "Codex", expiresAt: 600000, windows: [{ label: "5h", remaining: 70 }] }],
  attention: [],
  attentionCount: 0,
  text: {
    usage: "Usage",
    needsAttention: "Needs attention",
    noAttention: "No sessions need attention",
    stale: "Refresh",
    noUsage: "No limits",
    disconnected: "Disconnected",
  },
};
it("starts once, updates on changed quotas or attention, never starts in background, and ends on opt-out", async () => {
  let active: LocalWorkspaceActivity[] = [];
  const writes: WorkspaceActivityProps[] = [];
  let starts = 0,
    ends = 0;
  const controller = createLocalWorkspaceActivityController(async () => ({
    getInstances: () => active,
    dismissEnded: () => {},
    start: (props) => {
      starts++;
      writes.push(props);
      const activity = {
        update: async (next: WorkspaceActivityProps) => {
          writes.push(next);
        },
        end: async () => {
          ends++;
          active = [];
        },
      };
      active = [activity];
      return activity;
    },
  }));
  const sync = (data: WorkspaceActivityProps, appActive = true, enabled = true, now = 1000) =>
    controller.sync({ enabled, appActive, snapshot: data, now });
  await sync(snapshot, false);
  expect(starts).toBe(0);
  await sync(snapshot);
  expect(starts).toBe(0);
  const next = { ...snapshot, attentionCount: 1 };
  await sync(next);
  expect(starts).toBe(1);
  await sync(next);
  expect(writes.length).toBe(1);
  expect(writes.at(-1)?.attentionCount).toBe(1);
  const updated = {
    ...next,
    quotas: [{ ...next.quotas[0]!, windows: [{ label: "5h", remaining: 45 }] }],
  };
  await sync(updated);
  expect(writes.at(-1)?.quotas[0]?.windows[0]?.remaining).toBe(45);
  active = [];
  await sync(next);
  expect(starts).toBe(1); // Dismissed by user.
  await sync({ ...next, attentionCount: 2 });
  expect(starts).toBe(2);
  await sync(snapshot);
  expect(ends).toBe(1);
  await sync(next);
  expect(starts).toBe(3);
  await sync(next, true, false);
  expect(ends).toBe(2);
});

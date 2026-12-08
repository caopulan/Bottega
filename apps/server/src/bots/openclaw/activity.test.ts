import { expect, it } from "@effect/vitest";
import { makeOpenClawActivity } from "./activity.ts";

const main = {
  key: "agent:main:main",
  agentId: "main",
  archived: false,
  unread: false,
  hasActiveRun: false,
  activeRunIds: [],
  updatedAt: 10,
  endedAt: 20,
  suppressErrorNotice: false,
};

it("uses the Gateway run status for unread failures and acknowledges them on read", () => {
  const activity = makeOpenClawActivity();
  activity.apply({ session: { ...main, status: "failed", unread: true } });
  expect(activity.sessionStatus("main", main.key)).toBe("failed");

  activity.apply({ session: { ...main, status: "timeout" } });
  expect(activity.sessionStatus("main", main.key)).toBe("failed");

  activity.apply({ session: { ...main, status: "timeout", lastReadAt: 20 } });
  expect(activity.sessionStatus("main", main.key)).toBeUndefined();
});

it("keeps the Bot running until every direct and room-owned native session has finished", () => {
  const activity = makeOpenClawActivity();
  activity.apply({ session: { ...main, hasActiveRun: true } });
  activity.apply({
    session: { ...main, key: "agent:main:t3:group:room", hasActiveRun: true },
  });
  expect(activity.agentRunning("main")).toBe(true);
  activity.apply({ session: { ...main, hasActiveRun: false } });
  expect(activity.agentRunning("main")).toBe(true);
  activity.apply({ session: { ...main, key: "agent:main:t3:group:room" } });
  expect(activity.agentRunning("main")).toBe(false);
});

it("keeps running ahead of failure and does not report suppressed or stopped runs as failures", () => {
  const activity = makeOpenClawActivity();
  activity.apply({ session: { ...main, status: "failed", hasActiveRun: true } });
  expect(activity.sessionStatus("main", main.key)).toBe("running");

  activity.apply({ session: { ...main, status: "failed", suppressErrorNotice: true } });
  expect(activity.sessionStatus("main", main.key)).toBeUndefined();

  activity.apply({ session: { ...main, status: "interrupted", unread: true } });
  expect(activity.sessionStatus("main", main.key)).toBe("unread");

  activity.apply({ session: { ...main, status: "killed" } });
  expect(activity.sessionStatus("main", main.key)).toBeUndefined();
});

it("keeps activity timestamps for completed project sessions", () => {
  const activity = makeOpenClawActivity();
  const key = "agent:main:t3-project-existing";
  activity.apply({
    session: { ...main, key, lastInteractionAt: 25, lastActivityAt: 35, updatedAt: 40 },
  });
  expect(activity.sessionTimes("main", key)).toEqual({ updatedAt: 35, lastInteractionAt: 25 });
  activity.apply({ session: { ...main, key, unread: false } });
  expect(activity.sessionTimes("main", key)).toEqual({ updatedAt: 35, lastInteractionAt: 25 });
});

import { expect, it } from "@effect/vitest";
import { openClawAssignmentBotStatuses } from "./botWork.ts";
import type { OpenClawAssignments } from "@renaissancemind/contracts";

it("shows each bot once, with the status of its active work", () => {
  const assignment = (
    bindingId: string,
    agentId: string,
    status: (typeof OpenClawAssignments.Type)["items"][number]["status"],
  ) => ({
    bindingId,
    agentId,
    id: `${bindingId}:${agentId}:${status}`,
    sessionKey: `agent:${agentId}:main`,
    title: "Review release",
    preview: "",
    status,
    runId: null,
  });

  expect(
    openClawAssignmentBotStatuses([
      assignment("office", "reviewer", "done"),
      assignment("office", "reviewer", "pending"),
      assignment("office", "reviewer", "running"),
      assignment("office", "reviewer", "stopped"),
      assignment("office", "writer", "done"),
      assignment("home", "reviewer", "needs_you"),
    ]).map(({ bindingId, agentId, status }) => [bindingId, agentId, status]),
  ).toEqual([
    ["office", "reviewer", "running"],
    ["office", "writer", "idle"],
    ["home", "reviewer", "needs_you"],
  ]);
});

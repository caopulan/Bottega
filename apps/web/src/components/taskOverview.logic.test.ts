import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../test-fixtures";
import { groupTaskBoards, indexTaskSessions, TASK_ACTIVITY_WINDOW_MS } from "./taskOverview.logic";

it("keeps physical projects and their sessions on the right machine, including empty and untagged boards", () => {
  const local = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");
  const now = Date.parse("2026-01-01T12:00:00Z");
  const at = (offset: number) => new Date(now + offset).toISOString();
  const project: EnvironmentProject = {
    environmentId: local,
    id: ProjectId.make("shared"),
    title: "Studio",
    workspaceRoot: "/studio",
    defaultModelSelection: null,
    scripts: [],
    createdAt: at(-86400000),
    updatedAt: at(0),
    customGroup: { id: "design", name: "Design", icon: null },
  };
  const session = (id: string, environmentId: EnvironmentId, activity: number) =>
    makeThreadFixture({
      id: ThreadId.make(id),
      projectId: project.id,
      environmentId,
      latestUserMessageAt: at(activity),
    });
  const boundary = session("boundary", local, -TASK_ACTIVITY_WINDOW_MS);
  const before = session("old", local, -TASK_ACTIVITY_WINDOW_MS - 1);
  const elsewhere = session("same-id", remote, -1000);
  const here = session("same-id", local, -1000);
  const archived = { ...here, id: ThreadId.make("archived"), archivedAt: at(-500) };
  const busy = { ...before, id: ThreadId.make("busy"), remoteWorking: true };
  const index = indexTaskSessions([boundary, before, elsewhere, here, archived, busy], new Set());
  const projects = [
    project,
    { ...project, id: ProjectId.make("empty"), customGroup: null },
    { ...project, environmentId: remote },
  ];
  const boards = (elapsed: number) => groupTaskBoards(projects, index, () => now + elapsed);
  const result = boards(0);
  expect(result.map((d) => d.environmentId)).toEqual([local, remote]);
  expect(result[0]?.tags.map((s) => s.tag?.name ?? null)).toEqual(["Design", null]);
  expect(result[0]?.tags[0]?.boards[0]?.sessions.map((s) => s.thread.id)).toEqual([
    "busy",
    "same-id",
    "boundary",
  ]);
  expect(result[0]?.tags[1]?.boards[0]?.sessions).toEqual([]);
  expect(result[1]?.tags[0]?.boards[0]?.sessions.map((s) => s.thread)).toEqual([elsewhere]);
  expect(boards(1)[0]?.tags[0]?.boards[0]?.sessions.map((s) => s.thread.id)).toEqual([
    "busy",
    "same-id",
  ]);
});

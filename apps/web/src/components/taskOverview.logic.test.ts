import { EnvironmentId, ProjectId, ThreadId } from "@renaissancemind/contracts";
import type { EnvironmentProject } from "@renaissancemind/client-runtime/state/models";
import { expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../test-fixtures";
import {
  buildTaskBoards,
  taskDeviceHues,
  indexTaskSessions,
  selectTaskOverview,
  TASK_ACTIVITY_WINDOW_MS,
} from "./taskOverview.logic";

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
  const boards = (elapsed: number) => buildTaskBoards(projects, index, () => now + elapsed);
  const result = boards(0);
  expect(result.map((b) => [b.project.environmentId, b.project.id])).toEqual([
    [local, project.id],
    [local, "empty"],
    [remote, project.id],
  ]);
  expect(result[0]?.sessions.map((s) => s.thread.id)).toEqual(["busy", "same-id", "boundary"]);
  expect(result[1]?.sessions).toEqual([]);
  expect(result[2]?.sessions.map((s) => s.thread)).toEqual([elsewhere]);
  expect(boards(1)[0]?.sessions.map((s) => s.thread.id)).toEqual(["busy", "same-id"]);
});

it("keeps tags contiguous across devices and ranks the active and idle boards independently", () => {
  const now = "2026-01-01T12:00:00Z";
  const local = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");
  const quiet = EnvironmentId.make("quiet");
  const projects: EnvironmentProject[] = [];
  const threads: ReturnType<typeof makeThreadFixture>[] = [];
  function add(environmentId: EnvironmentId, id: string, tag: string | null, count: number) {
    const projectId = ProjectId.make(id);
    projects.push({
      environmentId,
      id: projectId,
      title: id,
      workspaceRoot: "/" + id,
      defaultModelSelection: null,
      scripts: [],
      createdAt: now,
      updatedAt: now,
      customGroup: tag === null ? null : { id: tag, name: tag, icon: null },
    });
    for (let i = 0; i < count; i++) {
      threads.push(
        makeThreadFixture({
          id: ThreadId.make(id + i),
          projectId,
          environmentId,
          latestUserMessageAt: now,
          hasPendingApprovals: id === "approval",
        }),
      );
    }
  }
  add(quiet, "dormant", "Alpha", 0);
  add(remote, "other", "Alpha", 2);
  add(local, "idle", "Studio", 0);
  add(local, "approval", "Studio", 1);
  add(local, "small", "Alpha", 1);
  add(local, "busy", "Studio", 3);
  add(remote, "remote-studio", "Studio", 2);
  add(quiet, "another-idle", "Studio", 0);
  add(local, "untagged", null, 4);
  add(local, "untagged-idle", null, 0);
  const boards = buildTaskBoards(projects, indexTaskSessions(threads, new Set()), () =>
    Date.parse(now),
  );
  const view = (device: EnvironmentId | null, tag: string | null) =>
    selectTaskOverview(boards, device, tag, (a, b) => a.localeCompare(b));
  const overview = view(null, null);
  const ids = (list: readonly { project: EnvironmentProject }[]) => list.map((b) => b.project.id);
  expect(overview.deviceIds).toEqual([local, remote, quiet]);
  expect(overview.selectableTags.map((t) => t.name)).toEqual(["Studio", "Alpha"]);
  expect(ids(overview.activeBoards)).toEqual([
    "busy",
    "remote-studio",
    "approval",
    "untagged",
    "other",
    "small",
  ]);
  expect(ids(overview.idleBoards)).toEqual(["idle", "another-idle", "dormant", "untagged-idle"]);
  expect(overview.sessionCount).toBe(13);
  const filtered = view(null, "Alpha");
  expect(filtered.deviceIds).toEqual([remote, local, quiet]);
  expect(ids(filtered.activeBoards)).toEqual(["other", "small"]);
  expect(ids(filtered.idleBoards)).toEqual(["dormant"]);
  expect(filtered.sessionCount).toBe(3);
  expect(ids(view(remote, null).activeBoards)).toEqual(["other", "remote-studio"]);
});

it("assigns distinct device colors independent of incoming order and activity rank", () => {
  const ids = Array.from({ length: 16 }, (_, n) => EnvironmentId.make("device-" + n));
  const hues = taskDeviceHues(ids);
  expect(new Set(hues.values()).size).toBe(ids.length);
  expect(taskDeviceHues(ids.toReversed())).toEqual(hues);
});

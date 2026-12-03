import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../test-fixtures";
import {
  groupTaskBoards,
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

it("puts the busiest devices, tags and projects first, then lists every idle project once", () => {
  const now = "2026-01-01T12:00:00Z";
  const local = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");
  const quiet = EnvironmentId.make("quiet");
  const projects: EnvironmentProject[] = [];
  const threads: ReturnType<typeof makeThreadFixture>[] = [];
  function add(environmentId: EnvironmentId, id: string, tag: string, count: number) {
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
      customGroup: { id: tag, name: tag, icon: null },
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
  const devices = groupTaskBoards(projects, indexTaskSessions(threads, new Set()), () =>
    Date.parse(now),
  );
  const overview = selectTaskOverview(devices, null, null);
  expect(overview.deviceIds).toEqual([local, remote, quiet]);
  const titles = (view: typeof overview) =>
    view.sections.flatMap((d) => d.tags.flatMap((t) => t.boards.map((b) => b.project.id)));
  expect(overview.selectableTags.map((t) => t.name)).toEqual(["Studio", "Alpha"]);
  expect(overview.sections.filter((s) => s.hasActivity).map((s) => s.environmentId)).toEqual([
    local,
    remote,
  ]);
  expect(titles(overview).slice(0, 4)).toEqual(["busy", "approval", "small", "other"]);
  expect(titles(overview).slice(4).sort()).toEqual(["dormant", "idle"]);
  expect([overview.projectCount, overview.sessionCount]).toEqual([6, 7]);
  const filtered = selectTaskOverview(devices, null, "Alpha");
  expect(filtered.deviceIds).toEqual([remote, local, quiet]);
  expect(titles(filtered)).toEqual(["other", "small", "dormant"]);
  expect([filtered.projectCount, filtered.sessionCount]).toEqual([3, 3]);
});

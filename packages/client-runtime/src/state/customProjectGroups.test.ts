import { EnvironmentId, ProjectId } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildCustomProjectGroups, filterProjectsByCustomGroup } from "./customProjectGroups.ts";
import type { EnvironmentProject } from "./models.ts";
import { v2Project } from "./orchestrationV2TestFixtures.ts";

const localEnvironmentId = EnvironmentId.make("env-local");
const remoteEnvironmentId = EnvironmentId.make("env-remote");
const group = {
  id: "group-a",
  name: "Group A",
  icon: { kind: "lucide", name: "folder", color: "blue" },
} as const;

function project(overrides: Partial<EnvironmentProject>): EnvironmentProject {
  return {
    ...v2Project,
    environmentId: localEnvironmentId,
    ...overrides,
  };
}

describe("custom project groups", () => {
  it("joins projects from different environments by group id and keeps the newest metadata", () => {
    const local = project({
      id: ProjectId.make("project-local"),
      customGroup: group,
      updatedAt: "2026-06-20T00:00:00.000Z",
    });
    const remote = project({
      id: ProjectId.make("project-remote"),
      environmentId: remoteEnvironmentId,
      customGroup: { ...group, name: "Renamed group" },
      updatedAt: "2026-06-21T00:00:00.000Z",
    });
    const ungrouped = project({ id: ProjectId.make("project-ungrouped") });

    const groups = buildCustomProjectGroups([local, remote, ungrouped]);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.name).toBe("Renamed group");
    expect(groups[0]?.projects.map((entry) => entry.id)).toEqual([local.id, remote.id]);
    expect(filterProjectsByCustomGroup([local, remote, ungrouped], group.id)).toEqual([
      local,
      remote,
    ]);
    const projects = [local, remote, ungrouped];
    expect(filterProjectsByCustomGroup(projects, null)).toBe(projects);
  });

  it("leaves archived and scratch projects out of the available group tags", () => {
    const archived = project({
      id: ProjectId.make("project-archived"),
      customGroup: group,
      archivedAt: "2026-06-21T00:00:00.000Z",
    });
    const scratch = project({
      id: ProjectId.make("project-scratch"),
      customGroup: group,
      isScratch: true,
    });

    expect(buildCustomProjectGroups([archived, scratch])).toEqual([]);
  });
});

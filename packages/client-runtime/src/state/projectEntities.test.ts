import { EnvironmentId, ProjectId, type ServerConfig } from "@renaissancemind/contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { PrimaryConnectionTarget } from "../connection/model.ts";
import { createEnvironmentProjectAtoms } from "./projectEntities.ts";
import { buildProjectGroups } from "./projectGrouping.ts";
import { groupSidebarThreadsByProject } from "./sidebarPresentation.ts";
import { v2Project, v2ShellSnapshot } from "./orchestrationV2TestFixtures.ts";

const environmentId = EnvironmentId.make("local");
const remoteEnvironmentId = EnvironmentId.make("remote");

function makeHarness(withConfig = true) {
  const snapshotAtom = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make({
      ...v2ShellSnapshot,
      projects: [
        { ...v2Project, title: "No project" },
        {
          ...v2Project,
          title: "No project",
          id: ProjectId.make("ordinary"),
          workspaceRoot: "/repo",
        },
      ],
    }),
  );
  const configAtom = Atom.family((_environmentId: EnvironmentId) =>
    Atom.make<(Pick<ServerConfig, "scratchWorkspaceRoot"> & { revision?: number }) | null>(null),
  );
  const catalogValueAtom = Atom.make({
    isReady: true,
    entries: new Map(
      [environmentId, remoteEnvironmentId].map((id) => [
        id,
        {
          target: new PrimaryConnectionTarget({
            environmentId: id,
            label: id,
            httpBaseUrl: `https://${id}.example.test`,
            wsBaseUrl: `wss://${id}.example.test`,
          }),
          profile: Option.none(),
          enabled: true,
        },
      ]),
    ),
  });
  const projects = createEnvironmentProjectAtoms({
    catalogValueAtom,
    snapshotAtom,
    ...(withConfig ? { serverConfigValueAtom: configAtom } : {}),
  });
  return { registry: AtomRegistry.make(), projects, configAtom, snapshotAtom, catalogValueAtom };
}

describe("project scratch identity", () => {
  it("keeps active scratch threads above project folders while remote config reconnects", () => {
    const { registry, projects, configAtom, snapshotAtom } = makeHarness();
    try {
      const remoteRoot = "/Users/dev/.bottega/scratch";
      for (const [id, root] of [
        [environmentId, "/home/dev/.t3/scratch"],
        [remoteEnvironmentId, remoteRoot],
      ] as const) {
        const snapshot = registry.get(snapshotAtom(id));
        registry.set(snapshotAtom(id), {
          ...snapshot,
          projects: snapshot.projects.map((project) =>
            project.id === v2Project.id ? { ...project, workspaceRoot: root } : project,
          ),
        });
      }
      const pinned = { environmentId, projectId: v2Project.id, id: "pinned" };
      const active = { environmentId: remoteEnvironmentId, projectId: v2Project.id, id: "active" };
      const older = { ...active, id: "older" };
      const ordinary = { ...active, projectId: ProjectId.make("ordinary") };
      const initial = registry.get(projects.projectsAtom);
      const groups = buildProjectGroups({
        projects: initial,
        groupScratchProjects: true,
        settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
      }).map(({ representative, memberProjectRefs }) => ({
        isScratch: representative.isScratch,
        memberProjectRefs,
      }));
      const result = groupSidebarThreadsByProject({
        groups,
        pinnedThreads: [pinned],
        activeThreads: [active, older, ordinary],
        isActive: (row) => row !== older,
        keepEmpty: () => false,
      });
      expect(result.rootPinnedThreads).toEqual([pinned]);
      expect(result.rootActiveThreads).toEqual([active]);
      expect(result.folders.map((folder) => folder.threads)).toEqual([[ordinary], [older]]);
      expect(groups.filter((group) => group.isScratch)).toHaveLength(1);
      for (const config of [
        { scratchWorkspaceRoot: remoteRoot },
        null,
        {},
        { scratchWorkspaceRoot: remoteRoot },
      ]) {
        registry.set(configAtom(remoteEnvironmentId), config);
        expect(registry.get(projects.projectsAtom)).toBe(initial);
      }
    } finally {
      registry.dispose();
    }
  });

  it("waits for enabled project configs and ignores a disabled environment with no config", () => {
    const { registry, projects, configAtom, catalogValueAtom } = makeHarness();
    try {
      expect(registry.get(projects.projectConfigsReadyAtom)).toBe(false);
      registry.set(configAtom(environmentId), { scratchWorkspaceRoot: v2Project.workspaceRoot });
      expect(registry.get(projects.projectConfigsReadyAtom)).toBe(false);
      const catalog = registry.get(catalogValueAtom);
      registry.set(catalogValueAtom, {
        ...catalog,
        entries: new Map(
          [...catalog.entries].map(([id, entry]) => [
            id,
            { ...entry, enabled: id === environmentId },
          ]),
        ),
      });
      expect(registry.get(projects.projectConfigsReadyAtom)).toBe(true);
      registry.set(catalogValueAtom, catalog);
      expect(registry.get(projects.projectConfigsReadyAtom)).toBe(false);
      registry.set(configAtom(remoteEnvironmentId), {});
      expect(registry.get(projects.projectConfigsReadyAtom)).toBe(true);
      registry.set(catalogValueAtom, { ...catalog, isReady: false });
      expect(registry.get(projects.projectConfigsReadyAtom)).toBe(false);
    } finally {
      registry.dispose();
    }
  });

  it("updates a loaded project when config arrives, preserving unrelated projects and snapshots", () => {
    const { registry, projects, configAtom, snapshotAtom } = makeHarness();
    try {
      const initial = registry.get(projects.projectsAtom);
      const source = registry.get(snapshotAtom(environmentId));
      registry.set(configAtom(environmentId), {
        scratchWorkspaceRoot: `${v2Project.workspaceRoot}/`,
      });
      const next = registry.get(projects.projectsAtom);

      expect(next[0]?.isScratch).toBe(true);
      expect(next[0]).not.toBe(initial[0]);
      expect(next.slice(1)).toEqual(initial.slice(1));
      for (let index = 1; index < initial.length; index++) {
        expect(next[index]).toBe(initial[index]);
      }
      expect(registry.get(snapshotAtom(environmentId))).toBe(source);
      expect(v2Project).not.toHaveProperty("isScratch");

      registry.set(configAtom(environmentId), {
        scratchWorkspaceRoot: v2Project.workspaceRoot,
        revision: 1,
      });
      expect(registry.get(projects.projectsAtom)).toBe(next);

      registry.set(configAtom(environmentId), { scratchWorkspaceRoot: "/repo" });
      const changedRoot = registry.get(projects.projectsAtom);
      expect(changedRoot[0]).not.toHaveProperty("isScratch");
      expect(changedRoot[1]?.isScratch).toBe(true);
      expect(changedRoot[2]).toBe(initial[2]);

      registry.set(configAtom(environmentId), null);
      expect(registry.get(projects.projectsAtom).every((project) => !project.isScratch)).toBe(true);
    } finally {
      registry.dispose();
    }
  });
});

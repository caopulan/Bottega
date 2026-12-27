import { ExternalSyncGroupId } from "@renaissancemind/contracts";
import { EnvironmentId, ProjectId, SourceControlProviderKind } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentProject } from "./models.ts";
import { chooseLoadBalancedEnvironment } from "../load-balancing.ts";
import {
  buildProjectGroups,
  deriveLogicalProjectKeyFromSettings,
  pickableProjectGroups,
  planCrossEnvironmentMetadataSync,
  derivePhysicalProjectKey,
  resolveConnectedProjectForNewThread,
  resolveGroupDefaultProject,
  resolveGroupVisualMetadata,
  resolveScratchProjectScopeKey,
  selectPreferredProjectGroupMember,
  sortProjectsByGroupOrder,
  type ProjectGroupingSettings,
} from "./projectGrouping.ts";

const environmentId = EnvironmentId.make("environment");

describe("load balancing shared project machines", () => {
  const now = 100_000;
  const resources = {
    sampledAt: now,
    cpuUtilization: 0.2,
    cpuCount: 8,
    availableMemoryBytes: 8_000,
    totalMemoryBytes: 16_000,
  };

  it("compares three machines using free capacity and preference", () => {
    const candidates = [
      { environmentId: "busy", resources: { ...resources, cpuUtilization: 0.9 }, weight: 1 },
      { environmentId: "idle", resources, weight: 1 },
      { environmentId: "preferred", resources: { ...resources, cpuCount: 4 }, weight: 3 },
    ];
    expect(chooseLoadBalancedEnvironment(candidates, now)).toBe("preferred");
    expect(chooseLoadBalancedEnvironment(candidates.slice(0, 2), now)).toBe("idle");
  });

  it("rejects stale, unknown, excluded and saturated machines", () => {
    expect(
      chooseLoadBalancedEnvironment(
        [
          {
            environmentId: "stale",
            resources: { ...resources, sampledAt: now - 15_001 },
            weight: 1,
          },
          { environmentId: "unknown", resources: null, weight: 1 },
          {
            environmentId: "no-cpu-sample",
            resources: { ...resources, cpuUtilization: null },
            weight: 1,
          },
          { environmentId: "excluded", resources, weight: 0 },
          {
            environmentId: "cpu-full",
            resources: { ...resources, cpuUtilization: 0.95 },
            weight: 1,
          },
          {
            environmentId: "memory-full",
            resources: { ...resources, availableMemoryBytes: 100 },
            weight: 1,
          },
        ],
        now,
      ),
    ).toBeNull();
  });

  it("uses client receipt time when host clocks differ", () => {
    const candidate = {
      environmentId: "different-clock",
      resources: { ...resources, sampledAt: now + 60_000 },
      receivedAt: now,
      weight: 1,
    };
    expect(chooseLoadBalancedEnvironment([candidate], now)).toBe("different-clock");
    expect(chooseLoadBalancedEnvironment([candidate], now + 15_001)).toBeNull();
  });
});
const repositoryIdentity = {
  canonicalKey: "github.com/t3tools/t3code",
  locator: {
    source: "git-remote" as const,
    remoteName: "upstream",
    remoteUrl: "https://github.com/t3tools/t3code.git",
  },
  provider: SourceControlProviderKind.make("github"),
  owner: "t3tools",
  name: "t3code",
  displayName: "Bottega",
};

function makeProject(
  id: string,
  workspaceRoot: string,
  overrides: Partial<EnvironmentProject> = {},
): EnvironmentProject {
  return {
    environmentId,
    id: ProjectId.make(id),
    title: id,
    workspaceRoot,
    repositoryIdentity,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

function settings(
  mode: ProjectGroupingSettings["sidebarProjectGroupingMode"],
  overrides: ProjectGroupingSettings["sidebarProjectGroupingOverrides"] = {},
): ProjectGroupingSettings {
  return {
    sidebarProjectGroupingMode: mode,
    sidebarProjectGroupingOverrides: overrides,
  };
}

describe("buildProjectGroups", () => {
  it("uses external identity before Git while respecting global separation and explicit checkout overrides", () => {
    const id = ExternalSyncGroupId.make("11111111-1111-4111-8111-111111111111");
    const project = makeProject("sync-a", "/a", {
      syncIdentity: { id, source: "project_binding" },
      repositoryIdentity,
    });
    const key = derivePhysicalProjectKey(project);
    const logical = (settings: ProjectGroupingSettings) =>
      buildProjectGroups({ projects: [project], settings })[0]?.key;
    expect(logical(settings("repository"))).toBe("\0external-sync/" + id);
    expect(logical(settings("repository", { [key]: "repository" }))).toBe(
      repositoryIdentity.canonicalKey,
    );
    expect(logical(settings("separate"))).toBe(key);
    expect(
      logical({ ...settings("separate"), sidebarExternalSyncOverrides: { [key]: true } }),
    ).toBe("\0external-sync/" + id);
    expect(project.repositoryIdentity).toBe(repositoryIdentity);
  });
  it.each(["repository", "repository_path", "separate"] as const)(
    "keeps scratch project ownership separate by default in %s mode",
    (mode) => {
      const projects = [
        makeProject("scratch-local", "/local/scratch", {
          isScratch: true,
          repositoryIdentity: null,
        }),
        makeProject("scratch-remote", "/remote/scratch", {
          environmentId: EnvironmentId.make("remote"),
          isScratch: true,
          repositoryIdentity: null,
        }),
      ];
      const groups = buildProjectGroups({ projects, settings: settings(mode) });
      expect(groups.map((group) => group.key)).toEqual(projects.map(derivePhysicalProjectKey));
      expect(groups.map((group) => group.memberProjectRefs)).toEqual(
        projects.map((project) => [
          { environmentId: project.environmentId, projectId: project.id },
        ]),
      );
      expect(
        buildProjectGroups({ projects, settings: settings(mode), groupScratchProjects: true }),
      ).toHaveLength(1);
    },
  );

  it.each(["repository", "repository_path", "separate"] as const)(
    "migrates a pre-config %s scratch selection and retains it after the original host is removed",
    (mode) => {
      const local = makeProject("scratch-local", "/local/repo/scratch", {
        repositoryIdentity: { ...repositoryIdentity, rootPath: "/local/repo" },
      });
      const remote = makeProject("scratch-remote", "/remote/scratch", {
        environmentId: EnvironmentId.make("remote"),
        repositoryIdentity: null,
        isScratch: true,
      });
      const groupingSettings = settings(mode);
      const selectedBeforeConfig = deriveLogicalProjectKeyFromSettings(local, groupingSettings);
      const loaded = [{ ...local, isScratch: true as const }, remote];
      const migrated = resolveScratchProjectScopeKey(
        selectedBeforeConfig,
        loaded,
        groupingSettings,
      );
      const scratchKey = buildProjectGroups({
        projects: loaded,
        settings: groupingSettings,
        groupScratchProjects: true,
      })[0]!.key;
      expect(migrated).toBe(scratchKey);
      expect(resolveScratchProjectScopeKey(migrated, [remote], groupingSettings)).toBe(scratchKey);
      expect(
        buildProjectGroups({
          projects: [remote],
          settings: groupingSettings,
          groupScratchProjects: true,
        })[0]?.memberProjectRefs,
      ).toEqual([{ environmentId: remote.environmentId, projectId: remote.id }]);
    },
  );

  it("retains a repository filter that still belongs to an ordinary project", () => {
    const scratch = makeProject("scratch", "/scratch", { isScratch: true });
    const ordinary = makeProject("ordinary", "/ordinary");
    const key = deriveLogicalProjectKeyFromSettings(ordinary, settings("repository"));
    expect(resolveScratchProjectScopeKey(key, [scratch, ordinary])).toBe(key);
  });

  it.each(["repository", "repository_path", "separate"] as const)(
    "coalesces scratch homes in %s mode without merging ordinary same-title projects",
    (mode) => {
      const remoteEnvironmentId = EnvironmentId.make("remote");
      const projects = [
        makeProject("scratch-local", "/local/scratch", {
          title: "No project",
          isScratch: true,
          repositoryIdentity: null,
        }),
        makeProject("scratch-remote", "/remote/scratch", {
          title: "No project",
          environmentId: remoteEnvironmentId,
          isScratch: true,
        }),
        makeProject("scratch-duplicate", "/remote/scratch/", {
          title: "No project",
          environmentId: remoteEnvironmentId,
          isScratch: true,
          repositoryIdentity: null,
          updatedAt: "2026-07-02T00:00:00.000Z",
        }),
        makeProject("ordinary", "/ordinary", { title: "No project" }),
        makeProject("reserved-collision", "/other", {
          title: "No project",
          repositoryIdentity: { ...repositoryIdentity, canonicalKey: "\0no-project" },
        }),
      ];
      const groups = buildProjectGroups({
        projects,
        groupScratchProjects: true,
        settings: settings(mode, { [derivePhysicalProjectKey(projects[0]!)]: "separate" }),
        preferredEnvironmentId: remoteEnvironmentId,
      });
      expect(groups).toHaveLength(3);
      const scratch = groups.find((group) => group.representative.isScratch)!;
      expect(scratch.label).toBe("No project");
      expect(scratch.representative.id).toBe(projects[2]?.id);
      expect(scratch.members).toHaveLength(2);
      expect(scratch.memberProjectRefs).toEqual(
        projects.slice(0, 3).map((project) => ({
          environmentId: project.environmentId,
          projectId: project.id,
        })),
      );
      expect(resolveScratchProjectScopeKey(derivePhysicalProjectKey(projects[1]!), projects)).toBe(
        scratch.key,
      );
      expect(resolveScratchProjectScopeKey(derivePhysicalProjectKey(projects[3]!), projects)).toBe(
        derivePhysicalProjectKey(projects[3]!),
      );
      expect(groups.filter((group) => !group.representative.isScratch)).toHaveLength(2);
    },
  );

  it("preserves every physical clone as a selectable member in repository modes", () => {
    const projects = [
      makeProject("t3code", "/work/t3code"),
      makeProject("bottega-2", "/work/bottega-2"),
      makeProject("bottega-3", "/work/bottega-3"),
    ];

    for (const mode of ["repository", "repository_path"] as const) {
      const groups = buildProjectGroups({ projects, settings: settings(mode) });
      expect(groups).toHaveLength(1);
      expect(groups[0]?.members.map((member) => member.project.id)).toEqual([
        "t3code",
        "bottega-2",
        "bottega-3",
      ]);
      expect(groups[0]?.memberProjectRefs).toHaveLength(3);
    }
  });

  it("represents a repository group by its root checkout, even when it was added last", () => {
    const remoteEnvironmentId = EnvironmentId.make("remote");
    const local = { ...repositoryIdentity, rootPath: "/work/workspace" };
    const remote = { ...repositoryIdentity, rootPath: "/srv/workspace" };
    const archivedTool = makeProject("old-tool", "/work/workspace/_archive/old-tool", {
      repositoryIdentity: local,
    });
    const app = makeProject("app-a", "/work/workspace/app-a", { repositoryIdentity: local });
    const remoteApp = makeProject("remote-app", "/srv/workspace/app-a", {
      environmentId: remoteEnvironmentId,
      repositoryIdentity: remote,
    });
    const remoteRoot = makeProject("remote-root", "/srv/workspace", {
      environmentId: remoteEnvironmentId,
      repositoryIdentity: remote,
    });
    const root = makeProject("workspace", "/work/workspace", { repositoryIdentity: local });
    const representativeOf = (
      projects: ReadonlyArray<EnvironmentProject>,
      preferredEnvironmentId: EnvironmentId | null = null,
    ) =>
      buildProjectGroups({ projects, settings: settings("repository"), preferredEnvironmentId })[0]
        ?.representative.id;

    expect(representativeOf([archivedTool, app, root])).toBe("workspace");
    expect(representativeOf([archivedTool, app, remoteApp, remoteRoot, root], environmentId)).toBe(
      "workspace",
    );
    expect(
      representativeOf([archivedTool, app, remoteApp, remoteRoot, root], remoteEnvironmentId),
    ).toBe("remote-root");
    // A local root is not worth leaving the current environment for.
    expect(representativeOf([archivedTool, root, remoteApp], remoteEnvironmentId)).toBe(
      "remote-app",
    );
    expect(representativeOf([archivedTool, app])).toBe("old-tool");

    const archivedRoot = { ...root, archivedAt: "2026-04-01T00:00:00.000Z" };
    expect(representativeOf([archivedRoot, app, remoteRoot])).toBe("remote-root");
    expect(representativeOf([archivedRoot, remoteApp], environmentId)).toBe("remote-app");
    expect(
      representativeOf(
        [archivedRoot, { ...remoteApp, archivedAt: "2026-04-01T00:00:00.000Z" }],
        environmentId,
      ),
    ).toBe("workspace");

    // A new thread with no current or last-used project starts from the first project's group.
    const all = [archivedTool, app, remoteApp, remoteRoot, root];
    expect(resolveGroupDefaultProject(archivedTool, all, settings("repository")).id).toBe(
      "workspace",
    );
    expect(resolveGroupDefaultProject(remoteApp, all, settings("repository")).id).toBe(
      "remote-root",
    );
    expect(resolveGroupDefaultProject(archivedTool, all, settings("separate")).id).toBe("old-tool");
  });

  it("keeps a fork apart from its upstream checkout and labels it by its own repo name without owner prefix", () => {
    const fork = makeProject("fork", "/work/bottega-fork", {
      repositoryIdentity: {
        ...repositoryIdentity,
        origin: {
          canonicalKey: "github.com/julius/bottega-fork",
          displayName: "julius/bottega-fork",
        },
      },
    });
    const forkWorktree = makeProject("fork-2", "/work/bottega-fork-2", {
      repositoryIdentity: fork.repositoryIdentity,
    });
    const projects = [makeProject("t3code", "/work/t3code"), fork, forkWorktree];

    const groups = buildProjectGroups({ projects, settings: settings("repository") });
    expect(groups.map((group) => group.key)).toEqual([
      "github.com/t3tools/t3code",
      "github.com/julius/bottega-fork",
    ]);
    expect(groups[1]?.members.map((member) => member.project.id)).toEqual(["fork", "fork-2"]);
    expect(groups[1]?.label).toBe("bottega-fork");
  });

  it("keeps the plain project title without owner prefix when grouped members share a title", () => {
    const sharedRepoIdentity = {
      ...repositoryIdentity,
      canonicalKey: "github.com/caopulan/chunqiu_home",
      owner: "caopulan",
      name: "chunqiu_home",
      displayName: "caopulan/chunqiu_home",
    };
    const folderTitles = [
      makeProject("chunqiu_home", "/work/chunqiu_home", {
        title: "chunqiu_home",
        repositoryIdentity: sharedRepoIdentity,
      }),
      makeProject("chunqiu_home-remote", "/remote/chunqiu_home", {
        environmentId: EnvironmentId.make("remote"),
        title: "chunqiu_home",
        repositoryIdentity: sharedRepoIdentity,
      }),
    ];
    const differentFolders = [
      folderTitles[0]!,
      makeProject("chunqiu_home-alt", "/remote/my-home", {
        environmentId: EnvironmentId.make("remote"),
        title: "my-home",
        repositoryIdentity: sharedRepoIdentity,
      }),
    ];
    const renamed = folderTitles.map((project) => ({ ...project, hasCustomTitle: true }));

    const label = (projects: ReadonlyArray<EnvironmentProject>) =>
      buildProjectGroups({ projects, settings: settings("repository") })[0]?.label;
    expect(label(folderTitles)).toBe("chunqiu_home");
    expect(label(differentFolders)).toBe("chunqiu_home");
    expect(label(renamed)).toBe("chunqiu_home");
  });

  it("labels a group by its repository name when clones disagree on its casing", () => {
    // A subfolder project, its repository root, and a clone whose remote URL is
    // lowercased: no shared title or display name, but one repository.
    const subfolder = makeProject("design-study", "/work/NewCo/reference/design-study");
    const root = makeProject("NewCo", "/work/NewCo");
    const lowercasedClone = makeProject("NewCo", "/remote/NewCo", {
      environmentId: EnvironmentId.make("remote"),
      repositoryIdentity: { ...repositoryIdentity, name: "T3CODE", displayName: "bottega" },
    });

    const groups = buildProjectGroups({
      projects: [subfolder, root, lowercasedClone],
      settings: settings("repository"),
      preferredEnvironmentId: environmentId,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe("t3code");

    // A subfolder group in repository_path mode keeps its own title.
    const localIdentity = { ...repositoryIdentity, rootPath: "/work/t3code" };
    const pathGroups = buildProjectGroups({
      projects: [
        makeProject("design", "/work/t3code/design", {
          title: "Design docs",
          hasCustomTitle: true,
          repositoryIdentity: localIdentity,
        }),
        makeProject("design", "/remote/t3code/design", {
          environmentId: EnvironmentId.make("remote"),
          repositoryIdentity: {
            ...repositoryIdentity,
            rootPath: "/remote/t3code",
            name: "T3CODE",
            displayName: "bottega",
          },
        }),
        makeProject("t3code", "/work/t3code", { repositoryIdentity: localIdentity }),
      ],
      settings: settings("repository_path"),
      preferredEnvironmentId: environmentId,
    });
    expect(pathGroups.map((group) => group.label)).toEqual(["Design docs", "t3code"]);
  });

  it("applies a physical-project override without dropping its siblings", () => {
    const first = makeProject("t3code", "/work/t3code");
    const second = makeProject("bottega-2", "/work/bottega-2");
    const third = makeProject("bottega-3", "/work/bottega-3");
    const groups = buildProjectGroups({
      projects: [first, second, third],
      settings: settings("repository", {
        [derivePhysicalProjectKey(second)]: "separate",
      }),
    });

    expect(groups).toHaveLength(2);
    expect(groups.flatMap((group) => group.members.map((member) => member.project.id))).toEqual([
      "t3code",
      "bottega-3",
      "bottega-2",
    ]);
  });

  it("dedupes stale registrations at one physical path using the freshest project", () => {
    const stale = makeProject("stale", "/work/t3code", {
      repositoryIdentity: null,
      updatedAt: "2026-07-01T00:00:00.000Z",
    });
    const fresh = makeProject("fresh", "/work/t3code/", {
      updatedAt: "2026-07-02T00:00:00.000Z",
    });

    const groups = buildProjectGroups({
      projects: [stale, fresh],
      settings: settings("repository"),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.members).toHaveLength(1);
    expect(groups[0]?.representative.id).toBe("fresh");
    expect(groups[0]?.memberProjectRefs).toHaveLength(2);
  });

  it("uses the freshest winner's repository identity when stale duplicates disagree", () => {
    const staleIdentity = {
      ...repositoryIdentity,
      canonicalKey: "github.com/t3tools/old-repository",
      name: "old-repository",
      displayName: "Old Repository",
    };
    const stale = makeProject("stale", "/work/t3code", {
      repositoryIdentity: staleIdentity,
      updatedAt: "2026-07-01T00:00:00.000Z",
    });
    const fresh = makeProject("fresh", "/work/t3code/", {
      updatedAt: "2026-07-02T00:00:00.000Z",
    });
    const sibling = makeProject("sibling", "/work/bottega-2");

    const groups = buildProjectGroups({
      projects: [stale, fresh, sibling],
      settings: settings("repository"),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.members.map((member) => member.project.id)).toEqual(["fresh", "sibling"]);
  });

  it("uses the freshest identity-bearing duplicate when the winner lacks identity", () => {
    const staleIdentity = {
      ...repositoryIdentity,
      canonicalKey: "github.com/t3tools/old-repository",
      name: "old-repository",
      displayName: "Old Repository",
    };
    const staleIdentified = makeProject("stale-identified", "/work/t3code", {
      repositoryIdentity: staleIdentity,
      updatedAt: "2026-07-01T00:00:00.000Z",
    });
    const freshIdentified = makeProject("fresh-identified", "/work/t3code/", {
      updatedAt: "2026-07-02T00:00:00.000Z",
    });
    const winner = makeProject("winner", "/work/t3code", {
      repositoryIdentity: null,
      updatedAt: "2026-07-03T00:00:00.000Z",
    });
    const sibling = makeProject("sibling", "/work/bottega-2");

    const groups = buildProjectGroups({
      projects: [staleIdentified, freshIdentified, winner, sibling],
      settings: settings("repository"),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.members.map((member) => member.project.id)).toEqual(["winner", "sibling"]);
  });
});

describe("project pins and archives", () => {
  const at = "2026-07-02T00:00:00.000Z";
  const remote = EnvironmentId.make("remote");
  const group = (...projects: EnvironmentProject[]) =>
    buildProjectGroups({ projects, settings: settings("repository") })[0]!;

  it("keeps a project visible while its machines disagree", () => {
    const local = makeProject("local", "/work/t3code");
    const other = makeProject("remote", "/work/t3code", { environmentId: remote });
    const partial = group({ ...local, pinnedAt: at, archivedAt: at }, other);
    expect(partial).toMatchObject({ pinned: true, archived: false });
    expect(group({ ...local, archivedAt: at }, { ...other, archivedAt: at }).archived).toBe(true);
  });

  it("offers pinned projects first and leaves archived ones out", () => {
    const pickable = pickableProjectGroups([
      { key: "a", pinned: false, archived: false },
      { key: "b", pinned: true, archived: true },
      { key: "c", pinned: true, archived: false },
      { key: "d", pinned: false, archived: true },
    ]);
    expect(pickable.map((entry) => entry.key)).toEqual(["c", "a"]);
  });
});

describe("sortProjectsByGroupOrder", () => {
  const remote = EnvironmentId.make("remote");
  const ref = (projectId: string, env = environmentId) => ({
    environmentId: env,
    projectId: ProjectId.make(projectId),
  });
  const project = (id: string, env: string = environmentId) => ({ id, environmentId: env });

  it("tells the same project id on two environments apart", () => {
    const sorted = sortProjectsByGroupOrder(
      [project("shared"), project("shared", remote)],
      [
        { memberProjectRefs: [ref("shared", remote)], pinned: false, archived: false },
        { memberProjectRefs: [ref("shared")], pinned: false, archived: false },
      ],
    );
    expect(sorted.map((entry) => entry.environmentId)).toEqual([remote, environmentId]);
  });

  it("lists pinned projects first and archived ones last, like the sidebar's project menu", () => {
    const sorted = sortProjectsByGroupOrder(
      [project("archived"), project("recent"), project("pinned"), project("unlisted")],
      [
        { memberProjectRefs: [ref("archived")], pinned: false, archived: true },
        { memberProjectRefs: [ref("recent")], pinned: false, archived: false },
        { memberProjectRefs: [ref("pinned")], pinned: true, archived: false },
      ],
    );
    expect(sorted.map((entry) => entry.id)).toEqual(["pinned", "recent", "archived", "unlisted"]);
  });
});

describe("cross-environment visual metadata resolution and sync", () => {
  const envA = EnvironmentId.make("env-a");
  const envB = EnvironmentId.make("env-b");
  const envLegacy = EnvironmentId.make("env-legacy");
  const syncId = ExternalSyncGroupId.make("6af5b651-3ec4-5590-b44d-79b41aab2f6e");
  const customGroup = {
    id: "group-lab",
    name: "Lab",
    icon: { kind: "lucide" as const, name: "flask-conical", color: "blue" as const },
  };
  const projectIcon = { kind: "emoji" as const, emoji: "🧪" };
  const makeProject = (overrides: Partial<EnvironmentProject>): EnvironmentProject => ({
    environmentId: envA,
    id: ProjectId.make("project-1"),
    title: "Midterm",
    workspaceRoot: "/sync/midterm",
    repositoryIdentity: null,
    syncIdentity: { id: syncId, source: "root_rule" },
    syncRevision: 1,
    syncPolicy: { kind: "inherit" },
    faviconPath: null,
    projectIcon: null,
    defaultModelSelection: null,
    defaultThreadEnvMode: null,
    autoPull: false,
    scripts: [],
    trackedFolders: [],
    pinnedAt: null,
    archivedAt: null,
    customGroup: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  });

  it("inherits projectIcon and customGroup from configured group members when the representative lacks them", () => {
    const unconfigured = makeProject({
      environmentId: envB,
      id: ProjectId.make("m1-proj"),
      projectIcon: null,
      customGroup: null,
    });
    const configured = makeProject({
      environmentId: envA,
      id: ProjectId.make("m4-proj"),
      projectIcon,
      customGroup,
      updatedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(resolveGroupVisualMetadata(unconfigured, [unconfigured, configured])).toEqual({
      projectIcon,
      customGroup,
    });
  });

  it("plans project backfills and legacy environment avatar migrations without overwriting configured peers", () => {
    const configured = makeProject({
      environmentId: envA,
      id: ProjectId.make("m4-proj"),
      projectIcon,
      customGroup,
    });
    const missing = makeProject({
      environmentId: envB,
      id: ProjectId.make("m1-proj"),
      projectIcon: null,
      customGroup: null,
    });
    const configWithCaps = (avatar: { kind: "windows" } | null, caps = true) =>
      ({
        environment: {
          capabilities: {
            projectCustomGroups: caps,
            environmentAvatar: caps,
          },
        },
        settings: {
          environmentAvatar: avatar,
        },
      }) as never;

    const plan = planCrossEnvironmentMetadataSync({
      projects: [configured, missing],
      groupingSettings: {
        sidebarProjectGroupingMode: "repository",
        sidebarProjectGroupingOverrides: {},
      },
      connectedEnvironmentIds: new Set([envA, envB, envLegacy]),
      serverConfigs: new Map([
        [envA, configWithCaps({ kind: "windows" }, true)],
        [envB, configWithCaps(null, true)],
        [envLegacy, configWithCaps(null, false)],
      ]),
      canOperateEnvironment: () => true,
      canWriteSettingsEnvironment: () => true,
      localEnvironmentAvatars: {
        [envA]: { kind: "windows" },
        [envB]: { kind: "windows" },
        [envLegacy]: { kind: "windows" },
      },
    });

    expect(plan.projectBackfills).toEqual([
      {
        key: `project:${envB}:m1-proj:icon:group`,
        environmentId: envB,
        projectId: ProjectId.make("m1-proj"),
        projectIcon,
        customGroup,
      },
    ]);
    expect(plan.avatarBackfills).toEqual([
      {
        key: `avatar:${envB}`,
        environmentId: envB,
        environmentAvatar: { kind: "windows" },
      },
    ]);
    expect(plan.avatarLocalCleanupIds).toEqual([envA]);
  });
});

describe("connected environment selection for multi-device projects", () => {
  const mac = EnvironmentId.make("mac");
  const linux = EnvironmentId.make("linux");
  const gpu = EnvironmentId.make("gpu");

  it("picks a connected copy when the preferred or representative device is offline", () => {
    const macProject = makeProject("mac-repo", "/Users/dev/repo", { environmentId: mac });
    const linuxSubfolder = makeProject("linux-sub", "/srv/repo/app", {
      environmentId: linux,
      repositoryIdentity: { ...repositoryIdentity, rootPath: "/srv/repo" },
    });
    const linuxRoot = makeProject("linux-root", "/srv/repo", {
      environmentId: linux,
      repositoryIdentity: { ...repositoryIdentity, rootPath: "/srv/repo" },
    });
    const gpuProject = makeProject("gpu-repo", "/gpu/repo", { environmentId: gpu });

    expect(
      selectPreferredProjectGroupMember({
        members: [macProject, linuxSubfolder, linuxRoot, gpuProject],
        connectedEnvironmentIds: [linux],
        preferredProjectRef: { environmentId: mac, projectId: macProject.id },
        preferredEnvironmentId: mac,
        representative: macProject,
      }),
    ).toBe(linuxRoot);

    // Preserves connected environment ordering (e.g. pinned environments first).
    expect(
      selectPreferredProjectGroupMember({
        members: [macProject, linuxRoot, gpuProject],
        connectedEnvironmentIds: [gpu, linux],
        preferredProjectRef: { environmentId: mac, projectId: macProject.id },
        representative: macProject,
      }),
    ).toBe(gpuProject);

    // Keeps the preferred device when it is connected.
    expect(
      selectPreferredProjectGroupMember({
        members: [macProject, linuxRoot],
        connectedEnvironmentIds: [linux, mac],
        preferredProjectRef: { environmentId: mac, projectId: macProject.id },
      }),
    ).toBe(macProject);

    // Falls back to existing preference order when no environment is connected.
    expect(
      selectPreferredProjectGroupMember({
        members: [macProject, linuxRoot],
        connectedEnvironmentIds: [],
        preferredProjectRef: { environmentId: linux, projectId: linuxRoot.id },
      }),
    ).toBe(linuxRoot);
  });

  it("redirects an offline multi-device project to a connected open peer", () => {
    const macProject = makeProject("mac-repo", "/Users/dev/repo", { environmentId: mac });
    const linuxArchived = makeProject("linux-archived", "/srv/repo", {
      environmentId: linux,
      archivedAt: "2026-07-02T00:00:00.000Z",
    });
    const gpuProject = makeProject("gpu-repo", "/gpu/repo", { environmentId: gpu });
    const separateProject = makeProject("other", "/Users/dev/other", {
      environmentId: mac,
      repositoryIdentity: null,
    });
    const allProjects = [macProject, linuxArchived, gpuProject, separateProject];

    expect(
      resolveConnectedProjectForNewThread({
        projectRef: { environmentId: mac, projectId: macProject.id },
        projects: allProjects,
        settings: settings("repository"),
        connectedEnvironmentIds: [linux, gpu],
        preferredEnvironmentId: mac,
      }),
    ).toEqual({ environmentId: gpu, projectId: gpuProject.id });

    // Never redirects across separate projects when the requested project is single-device.
    expect(
      resolveConnectedProjectForNewThread({
        projectRef: { environmentId: mac, projectId: separateProject.id },
        projects: allProjects,
        settings: settings("repository"),
        connectedEnvironmentIds: [gpu],
      }),
    ).toEqual({ environmentId: mac, projectId: separateProject.id });

    // Respects separate grouping mode.
    expect(
      resolveConnectedProjectForNewThread({
        projectRef: { environmentId: mac, projectId: macProject.id },
        projects: allProjects,
        settings: settings("separate"),
        connectedEnvironmentIds: [gpu],
      }),
    ).toEqual({ environmentId: mac, projectId: macProject.id });
  });
});

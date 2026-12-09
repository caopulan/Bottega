import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildHomeProjectScopes, findHomeProjectScope } from "./homeThreadList";
import { makeRawThreadShell, makeThreadShellFixture } from "../../test-fixtures";
import { buildThreadListV2Items, buildThreadListV2ListItems } from "../threads/threadListV2";
import { presentThreadShell } from "@renaissancemind/client-runtime/state/models";
import {
  buildHomeProjectFolderItems,
  homeSidebarHiddenSettledCount,
  resolveHomeProjectFolderStatus,
} from "./homeProjectFolders";

function makeProject(
  input: Partial<EnvironmentProject> & Pick<EnvironmentProject, "environmentId" | "id" | "title">,
): EnvironmentProject {
  return {
    workspaceRoot: `/workspaces/${input.id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...input,
  };
}

function makeThread(
  input: Partial<EnvironmentThreadShell> &
    Pick<EnvironmentThreadShell, "environmentId" | "id" | "projectId" | "title">,
): EnvironmentThreadShell {
  return makeThreadShellFixture({
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    archivedAt: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    ...input,
  });
}

describe("home project scopes", () => {
  it("filters threads across both scratch hosts while retaining the selected environment boundary", () => {
    const localEnvironmentId = EnvironmentId.make("local");
    const remoteEnvironmentId = EnvironmentId.make("remote");
    const projects = [
      makeProject({
        environmentId: localEnvironmentId,
        id: ProjectId.make("scratch-local"),
        title: "No project",
        workspaceRoot: "/local/scratch",
        isScratch: true,
      }),
      makeProject({
        environmentId: remoteEnvironmentId,
        id: ProjectId.make("scratch-remote"),
        title: "No project",
        workspaceRoot: "/remote/scratch",
        isScratch: true,
      }),
      makeProject({
        environmentId: remoteEnvironmentId,
        id: ProjectId.make("ordinary"),
        title: "No project",
      }),
    ];
    const threads = projects.map((project) =>
      makeThread({
        environmentId: project.environmentId,
        projectId: project.id,
        id: ThreadId.make(`thread-${project.id}`),
        title: project.id,
      }),
    );
    const scopes = buildHomeProjectScopes({
      projects,
      environmentId: null,
      projectGroupingMode: "separate",
    });
    expect(scopes).toHaveLength(2);
    const scratchScope = scopes.find((scope) => scope.representative.isScratch)!;
    const filtered = buildThreadListV2Items({
      threads,
      environmentId: null,
      projectRefs: scratchScope.projectRefs,
      searchQuery: "",
      now: "2026-06-01T00:00:00.000Z",
    });
    expect(filtered.items.map((item) => item.thread.id).sort()).toEqual(
      threads
        .slice(0, 2)
        .map((thread) => thread.id)
        .sort(),
    );
    const remoteScopes = buildHomeProjectScopes({
      projects,
      environmentId: remoteEnvironmentId,
      projectGroupingMode: "separate",
    });
    const remoteScratch = remoteScopes.find((scope) => scope.representative.isScratch)!;
    expect(remoteScratch.key).toBe(scratchScope.key);
    expect(remoteScratch.projectRefs).toEqual([
      { environmentId: remoteEnvironmentId, projectId: projects[1]!.id },
    ]);
    expect(
      buildThreadListV2Items({
        threads,
        environmentId: remoteEnvironmentId,
        projectRefs: remoteScratch.projectRefs,
        searchQuery: "",
        now: "2026-06-01T00:00:00.000Z",
      }).items.map((item) => item.thread.id),
    ).toEqual([threads[1]!.id]);
  });

  it("keeps repository identity from an older duplicate when the freshness winner lacks it", () => {
    const localEnvironmentId = EnvironmentId.make("environment-local");
    const remoteEnvironmentId = EnvironmentId.make("environment-remote");
    const repositoryIdentity = {
      canonicalKey: "github.com/caopulan/bottega",
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: "git@github.com:caopulan/bottega.git",
      },
    };
    const projects = [
      makeProject({
        environmentId: localEnvironmentId,
        id: ProjectId.make("project-local"),
        title: "t3code",
        repositoryIdentity,
      }),
      makeProject({
        environmentId: remoteEnvironmentId,
        id: ProjectId.make("project-remote-with-identity"),
        title: "t3code",
        workspaceRoot: "/remote/t3code",
        repositoryIdentity,
        updatedAt: "2026-06-01T00:00:00.000Z",
      }),
      makeProject({
        environmentId: remoteEnvironmentId,
        id: ProjectId.make("project-remote-fresh"),
        title: "t3code",
        workspaceRoot: "/remote/t3code/",
        updatedAt: "2026-06-02T00:00:00.000Z",
      }),
    ];

    const scopes = buildHomeProjectScopes({
      projects,
      environmentId: null,
      projectGroupingMode: "repository",
    });

    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.representative.id).toBe(ProjectId.make("project-local"));
    expect(scopes[0]?.projects.map((project) => project.id)).toContain(
      ProjectId.make("project-remote-fresh"),
    );
    expect(scopes[0]?.projectRefs).toHaveLength(3);
  });

  it("does not merge unrelated repositories that share a title", () => {
    const environmentId = EnvironmentId.make("environment-1");
    const projects = ["one", "two"].map((name) =>
      makeProject({
        environmentId,
        id: ProjectId.make(`project-${name}`),
        title: "app",
        repositoryIdentity: {
          canonicalKey: `github.com/example/${name}`,
          locator: {
            source: "git-remote" as const,
            remoteName: "origin",
            remoteUrl: `git@github.com:example/${name}.git`,
          },
        },
      }),
    );

    expect(
      buildHomeProjectScopes({
        projects,
        environmentId: null,
        projectGroupingMode: "repository",
      }),
    ).toHaveLength(2);
  });

  it("keeps every environment in a shared custom group filter", () => {
    const localEnvironmentId = EnvironmentId.make("local");
    const remoteEnvironmentId = EnvironmentId.make("remote");
    const customGroup = { id: "group-a", name: "Group A", icon: null };
    const local = makeProject({
      environmentId: localEnvironmentId,
      id: ProjectId.make("project-local"),
      title: "Local",
      customGroup,
    });
    const remote = makeProject({
      environmentId: remoteEnvironmentId,
      id: ProjectId.make("project-remote"),
      title: "Remote",
      customGroup,
    });
    const other = makeProject({
      environmentId: remoteEnvironmentId,
      id: ProjectId.make("project-other"),
      title: "Other",
    });

    const scopes = buildHomeProjectScopes({
      projects: [local, remote, other],
      environmentId: null,
      projectGroupingMode: "separate",
      customGroupId: customGroup.id,
    });

    expect(scopes).toHaveLength(2);
    expect(scopes.flatMap((scope) => scope.projectRefs)).toEqual([
      { environmentId: localEnvironmentId, projectId: local.id },
      { environmentId: remoteEnvironmentId, projectId: remote.id },
    ]);
  });

  it("prefers an exact scope key over a project ID that collides with it", () => {
    const environmentId = EnvironmentId.make("environment-local");
    const collidingProject = makeProject({
      environmentId,
      id: ProjectId.make("/workspaces/target"),
      title: "Colliding",
      workspaceRoot: "/workspaces/colliding",
    });
    const targetProject = makeProject({
      environmentId,
      id: ProjectId.make("project-target"),
      title: "Target",
      workspaceRoot: "/workspaces/target",
    });
    const scopes = buildHomeProjectScopes({
      projects: [collidingProject, targetProject],
      environmentId: null,
      projectGroupingMode: "separate",
    });
    const targetScope = scopes.find((scope) => scope.title === "Target");
    expect(scopes.map((scope) => scope.title)).toEqual(["Colliding", "Target"]);
    expect(targetScope?.key).toBe("environment-local:/workspaces/target");

    expect(findHomeProjectScope(scopes, "environment-local:/workspaces/target")).toBe(targetScope);
    expect(findHomeProjectScope(scopes, "environment-local:project-target")).toBe(targetScope);
    expect(findHomeProjectScope(scopes, "environment-local:missing")).toBeNull();
    expect(findHomeProjectScope(scopes, null)).toBeNull();
  });
});

describe("home project folders", () => {
  it("places a project Bot chat once and expands its linked room by default", () => {
    const environmentId = EnvironmentId.make("local");
    const projectId = ProjectId.make("project");
    const threadId = ThreadId.make("worker");
    const projects = buildHomeProjectScopes({
      projects: [makeProject({ environmentId, id: projectId, title: "Project" })],
      environmentId: null,
      projectGroupingMode: "separate",
    });
    const now = "2026-06-02T00:00:00.000Z";
    const layout = buildThreadListV2Items({
      threads: [makeThread({ environmentId, id: threadId, projectId, title: "Worker" })],
      environmentId: null,
      searchQuery: "",
      now,
    });
    const room = {
      id: "room",
      environmentId,
      projectId,
      workerThreadId: threadId,
      title: "Review room",
      archived: false,
      createdAt: 1,
      updatedAt: 1,
      members: [],
      lastMessage: null,
    };
    const input = {
      now,
      items: buildThreadListV2ListItems({ items: layout.items, pendingTasks: [] }),
      projects,
      collapsedProjectKeys: new Set<string>(),
      selectedProjectKey: null,
      selectedThreadKey: null,
      searching: false,
      botConversations: {
        rooms: [
          room,
          { ...room, id: "archived", archived: true },
          {
            ...room,
            id: "independent",
            title: "Independent Bot chat",
            workerThreadId: null,
            createdAt: Date.parse("2026-06-01T00:30:00.000Z"),
            updatedAt: Date.parse("2026-06-01T00:30:00.000Z"),
          },
        ],
        sessions: [
          {
            id: "direct",
            environmentId,
            projectId,
            sourceThreadId: threadId,
            bindingId: "gateway",
            agentId: "reviewer",
            sessionKey: "agent:reviewer:t3-project-one",
            sessionId: "native-session",
            title: "Review",
            status: "running" as const,
            preview: "",
            runId: "run",
            createdAt: Date.parse("2026-06-01T01:00:00.000Z"),
          },
        ],
      },
    };
    const rows = buildHomeProjectFolderItems(input);
    const sourceIndex = rows.findIndex(
      (row) => row.type === "v2-thread" && row.item.thread.id === threadId,
    );
    expect(rows[sourceIndex + 1]).toMatchObject({ type: "v2-bot-room", room: { id: "room" } });
    expect(rows.filter((row) => row.type === "v2-bot-session").map((row) => row.row.id)).toEqual([
      "direct",
      "independent",
    ]);
    expect(rows[sourceIndex - 1]).toMatchObject({
      type: "v2-bot-session",
      row: { kind: "room", id: "independent" },
    });
    expect(rows.findIndex((row) => row.type === "v2-bot-session")).toBeLessThan(sourceIndex);
    const collapsed = buildHomeProjectFolderItems({
      ...input,
      collapsedRoomParents: new Set([`${environmentId}:${threadId}`]),
    });
    expect(collapsed.some((row) => row.type === "v2-bot-room")).toBe(false);
    expect(collapsed.filter((row) => row.type === "v2-bot-session")).toHaveLength(2);
    expect(buildHomeProjectFolderItems(input).some((row) => row.type === "v2-bot-room")).toBe(true);
    expect(
      buildHomeProjectFolderItems({ ...input, flat: true }).filter(
        (row) => row.type === "v2-bot-room",
      ),
    ).toHaveLength(1);
  });
  it("sorts settled Bot sessions and ordinary threads together and restores the Bot to the active list", () => {
    const environmentId = EnvironmentId.make("local");
    const projectId = ProjectId.make("project");
    const threadId = ThreadId.make("worker");
    const projects = buildHomeProjectScopes({
      projects: [makeProject({ environmentId, id: projectId, title: "Project" })],
      environmentId: null,
      projectGroupingMode: "separate",
    });
    const now = "2026-06-01T04:00:00.000Z";
    const at = (hour: number) => Date.parse(`2026-06-01T0${hour}:00:00.000Z`);
    const thread = makeThread({
      environmentId,
      id: threadId,
      projectId,
      title: "Worker",
      settledOverride: "settled",
      settledAt: "2026-06-01T02:00:00.000Z",
    });
    const layout = buildThreadListV2Items({
      threads: [thread],
      environmentId: null,
      searchQuery: "",
      now,
      settledShelfExpanded: true,
    });
    const session = {
      id: "direct",
      environmentId,
      projectId,
      sourceThreadId: threadId,
      bindingId: "gateway",
      agentId: "main",
      sessionKey: "agent:main:t3-project-direct",
      sessionId: "native",
      title: "Direct",
      status: "done" as const,
      preview: "",
      runId: null,
      createdAt: at(1),
      sidebar: {
        updatedAt: at(1),
        latestUserMessageAt: at(1),
        settledAt: at(3),
        unsettledAt: null,
      },
    };
    const older = {
      ...session,
      id: "older",
      title: "Older",
      sessionKey: "agent:main:t3-project-older",
      sidebar: { ...session.sidebar, settledAt: at(1) },
    };
    const independent = {
      id: "independent",
      title: "Independent Bot chat",
      environmentId,
      projectId,
      workerThreadId: null,
      archived: false,
      createdAt: at(1),
      updatedAt: at(1),
      members: [],
      lastMessage: null,
      sidebar: {
        updatedAt: at(1),
        latestUserMessageAt: at(1),
        settledAt: at(4),
        unsettledAt: null,
      },
    };
    const input = {
      now,
      items: buildThreadListV2ListItems({
        items: layout.items,
        pendingTasks: [],
        settledCount: layout.settledCount,
        settledShelfExpanded: true,
        settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
      }),
      projects,
      collapsedProjectKeys: new Set<string>(),
      selectedProjectKey: null,
      selectedThreadKey: null,
      searching: false,
      settledLimit: 2,
      settledShelfExpanded: true,
      botConversations: { rooms: [independent], sessions: [older, session] },
    };
    const rows = buildHomeProjectFolderItems(input);
    expect(rows.map((row) => row.type)).toEqual([
      "v2-settled-shelf",
      "v2-bot-session",
      "v2-bot-session",
    ]);
    expect(rows[1]).toMatchObject({ row: { id: "independent", kind: "room" }, section: "settled" });
    expect(rows[2]).toMatchObject({ row: { id: "direct" }, section: "settled" });
    expect(homeSidebarHiddenSettledCount(rows)).toBe(2);
    const reopened = {
      ...session,
      sidebar: { ...session.sidebar, settledAt: null, unsettledAt: at(4) },
    };
    const restored = buildHomeProjectFolderItems({
      ...input,
      projects: projects.map((project) => ({ ...project, pinned: true })),
      botConversations: {
        rooms: [
          {
            ...independent,
            sidebar: { ...independent.sidebar, settledAt: null, unsettledAt: at(4) },
          },
        ],
        sessions: [older, reopened],
      },
    });
    const bot = restored.find((row) => row.type === "v2-bot-session" && row.row.id === "direct");
    expect(bot).toMatchObject({ section: "active" });
    expect(
      restored.find((row) => row.type === "v2-bot-session" && row.row.id === "independent"),
    ).toMatchObject({ section: "active", row: { kind: "room" } });
    expect(restored.findIndex((row) => row === bot)).toBeLessThan(
      restored.findIndex((row) => row.type === "v2-settled-shelf"),
    );
  });
  it("collapses a project without hiding the selected thread, and leaves search results flat", () => {
    const environmentId = EnvironmentId.make("environment-folders");
    const projects = buildHomeProjectScopes({
      projects: [
        makeProject({
          environmentId,
          id: ProjectId.make("project-alpha"),
          title: "Alpha",
        }),
        makeProject({ environmentId, id: ProjectId.make("project-beta"), title: "Beta" }),
      ],
      environmentId: null,
      projectGroupingMode: "separate",
    });
    const [alpha, beta] = projects;
    if (!alpha || !beta) throw new Error("Expected two projects");
    const selected = makeThread({
      environmentId,
      id: ThreadId.make("thread-selected"),
      projectId: alpha.representative.id,
      title: "Selected",
    });
    const hidden = makeThread({
      environmentId,
      id: ThreadId.make("thread-needs-you"),
      projectId: alpha.representative.id,
      title: "Needs you",
      hasPendingApprovals: true,
    });
    const other = makeThread({
      environmentId,
      id: ThreadId.make("thread-beta"),
      projectId: beta.representative.id,
      title: "Beta thread",
    });
    const layout = buildThreadListV2Items({
      threads: [selected, hidden, other],
      environmentId: null,
      searchQuery: "",
      now: "2026-06-02T00:00:00.000Z",
    });
    const items = buildThreadListV2ListItems({
      items: layout.items,
      pendingTasks: [],
    });
    const selectedThreadKey = `${environmentId}:${selected.id}`;
    const collapsed = buildHomeProjectFolderItems({
      now: "2026-06-02T00:00:00.000Z",
      items,
      projects,
      collapsedProjectKeys: new Set([alpha.key]),
      selectedProjectKey: null,
      selectedThreadKey,
      searching: false,
    });

    const alphaFolder = collapsed.find(
      (item) => item.type === "v2-project-folder" && item.project.key === alpha.key,
    );
    expect(alphaFolder).toMatchObject({
      collapsed: true,
      hiddenCount: 1,
      status: "attention",
    });
    expect(
      collapsed.flatMap((item) => (item.type === "v2-thread" ? [item.item.thread.id] : [])),
    ).toEqual([selected.id, other.id]);
    expect(
      collapsed.find((item) => item.type === "v2-thread" && item.item.thread === selected),
    ).toMatchObject({ projectFolderKey: alpha.key });

    const expanded = buildHomeProjectFolderItems({
      now: "2026-06-02T00:00:00.000Z",
      items,
      projects,
      collapsedProjectKeys: new Set(),
      selectedProjectKey: null,
      selectedThreadKey,
      searching: false,
    });
    expect(
      expanded
        .flatMap((item) => (item.type === "v2-thread" ? [item.item.thread.id] : []))
        .toSorted(),
    ).toEqual([selected.id, hidden.id, other.id].toSorted());
    expect(
      expanded.find((item) => item.type === "v2-project-folder" && item.project === alpha),
    ).toMatchObject({ collapsed: false, hiddenCount: 0, status: null });

    const search = buildHomeProjectFolderItems({
      now: "2026-06-02T00:00:00.000Z",
      items,
      projects,
      collapsedProjectKeys: new Set([alpha.key, beta.key]),
      selectedProjectKey: null,
      selectedThreadKey,
      searching: true,
    });
    expect(search).toEqual(items);
    expect(search.some((item) => item.type === "v2-project-folder")).toBe(false);
  });

  it("keeps a selected project available when it has no listed threads", () => {
    const project = buildHomeProjectScopes({
      projects: [
        makeProject({
          environmentId: EnvironmentId.make("environment-empty"),
          id: ProjectId.make("project-empty"),
          title: "Empty",
        }),
      ],
      environmentId: null,
      projectGroupingMode: "separate",
    })[0]!;
    const result = buildHomeProjectFolderItems({
      now: "2026-06-02T00:00:00.000Z",
      items: [],
      projects: [project],
      collapsedProjectKeys: new Set(),
      selectedProjectKey: project.key,
      selectedThreadKey: null,
      searching: false,
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: "v2-project-folder",
      project,
      collapsed: false,
      hiddenCount: 0,
      status: null,
    });
  });

  it("uses the most urgent hidden thread state for the project status", () => {
    const environmentId = EnvironmentId.make("environment-status");
    const working = presentThreadShell(
      environmentId,
      makeRawThreadShell({
        id: ThreadId.make("thread-working"),
        status: "running",
        activeRunId: RunId.make("run-working"),
        latestRunId: RunId.make("run-working"),
      }),
    );
    const failed = presentThreadShell(
      environmentId,
      makeRawThreadShell({
        id: ThreadId.make("thread-failed"),
        status: "failed",
        latestRunId: RunId.make("run-failed"),
      }),
    );
    const unread = makeThread({
      environmentId,
      id: ThreadId.make("thread-unread"),
      projectId: ProjectId.make("project-status"),
      title: "Unread",
      latestRun: {
        runId: RunId.make("run-unread"),
        status: "completed",
        requestedAt: "2026-06-01T00:00:00.000Z",
        startedAt: "2026-06-01T00:00:00.000Z",
        completedAt: "2026-06-02T00:00:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-06-01T00:00:00.000Z",
    });
    const approval = makeThread({
      environmentId,
      id: ThreadId.make("thread-approval"),
      projectId: ProjectId.make("project-status"),
      title: "Approval",
      hasPendingApprovals: true,
    });

    expect(resolveHomeProjectFolderStatus([working])).toBe("working");
    expect(resolveHomeProjectFolderStatus([unread])).toBe("unread");
    expect(resolveHomeProjectFolderStatus([working, failed])).toBe("failed");
    expect(resolveHomeProjectFolderStatus([failed, approval])).toBe("attention");
  });
});

describe("desktop sidebar session parity", () => {
  const environmentId = EnvironmentId.make("parity-env");
  const projectId = ProjectId.make("parity-project");
  const now = "2026-06-02T12:00:00.000Z";
  const projects = buildHomeProjectScopes({
    projects: [makeProject({ environmentId, id: projectId, title: "Project", pinnedAt: now })],
    environmentId: null,
    projectGroupingMode: "repository",
  });
  const session = (id: string, overrides: Partial<EnvironmentThreadShell> = {}) =>
    makeThread({
      environmentId,
      projectId,
      id: ThreadId.make(id),
      title: id,
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-02T11:50:00.000Z",
      latestUserAuthoredMessageAt: "2026-06-02T11:50:00.000Z",
      ...overrides,
    });
  const projectLayout = (threads: EnvironmentThreadShell[], expanded = false, historyLimit = 0) => {
    const layout = buildThreadListV2Items({
      threads,
      environmentId: null,
      searchQuery: "",
      now,
      settledShelfExpanded: expanded,
    });
    return buildHomeProjectFolderItems({
      items: buildThreadListV2ListItems({
        items: layout.items,
        pendingTasks: [],
        settledCount: layout.settledCount,
        settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
        settledShelfExpanded: expanded,
      }),
      projects,
      collapsedProjectKeys: new Set(),
      selectedProjectKey: null,
      selectedThreadKey: null,
      searching: false,
      now,
      historyLimits: new Map([[projects[0]!.key, historyLimit]]),
    });
  };
  const ids = (rows: ReturnType<typeof projectLayout>) =>
    rows.flatMap((row) => (row.type === "v2-thread" ? [String(row.item.thread.id)] : []));

  it("uses desktop send ordering by default, then follows host pin, manual order and settlement updates", () => {
    const old = session("old", {
      updatedAt: "2026-06-01T00:00:00.000Z",
      latestUserAuthoredMessageAt: null,
    });
    const a = session("a", { latestUserAuthoredMessageAt: "2026-06-02T11:55:00.000Z" });
    const b = session("b");
    const pin = session("pin", {
      pinnedAt: now,
      pinOrderKey: "a",
      updatedAt: "2026-06-01T00:00:00.000Z",
      latestUserAuthoredMessageAt: null,
    });
    expect(ids(projectLayout([a, b, old, pin]))).toEqual(["pin", "a", "b"]);
    expect(
      projectLayout([a, b, old, pin]).find((row) => row.type === "v2-project-history"),
    ).toMatchObject({ hiddenCount: 1 });
    // The same server shells can arrive in any order over either client connection.
    const changed = [{ ...b, activeOrderKey: "f" }, { ...a, activeOrderKey: "t" }, pin, old];
    expect(ids(projectLayout(changed))).toEqual(["pin", "b", "a"]);
    expect(ids(projectLayout(changed.toReversed()))).toEqual(["pin", "b", "a"]);
    const settled = changed.map((thread): EnvironmentThreadShell =>
      thread.id === b.id ? { ...thread, settledOverride: "settled", settledAt: now } : thread,
    );
    expect(ids(projectLayout(settled))).toEqual(["pin", "a"]);
    expect(ids(projectLayout(settled, true))).toEqual(["pin", "a", "b"]);
    expect(ids(projectLayout(settled, false, 10))).toContain("old");
  });
});

describe("cross-environment project visual metadata in home scopes", () => {
  it("inherits projectIcon and customGroup across synced members and keeps all members under customGroupId", () => {
    const envM1 = EnvironmentId.make("env-m1");
    const envM4 = EnvironmentId.make("env-m4");
    const syncIdentity = {
      id: "6af5b651-3ec4-5590-b44d-79b41aab2f6e" as never,
      source: "root_rule" as const,
    };
    const projectIcon = { kind: "emoji" as const, emoji: "🧪" };
    const customGroup = {
      id: "group-lab",
      name: "Lab",
      icon: { kind: "lucide" as const, name: "flask-conical", color: "blue" as const },
    };

    const scopes = buildHomeProjectScopes({
      projects: [
        makeProject({
          environmentId: envM1,
          id: ProjectId.make("m1-midterm"),
          title: "Midterm",
          workspaceRoot: "/m1/midterm",
          syncIdentity,
          projectIcon: null,
          customGroup: null,
        }),
        makeProject({
          environmentId: envM4,
          id: ProjectId.make("m4-midterm"),
          title: "Midterm",
          workspaceRoot: "/m4/midterm",
          syncIdentity,
          projectIcon,
          customGroup,
        }),
      ],
      environmentId: null,
      projectGroupingMode: "repository",
      customGroupId: "group-lab",
    });

    expect(scopes).toHaveLength(1);
    expect(scopes[0]!.representative.projectIcon).toEqual(projectIcon);
    expect(scopes[0]!.representative.customGroup).toEqual(customGroup);
    expect(scopes[0]!.projects).toHaveLength(2);
  });
});

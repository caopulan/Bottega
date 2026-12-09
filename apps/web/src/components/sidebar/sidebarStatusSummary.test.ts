import { scopeThreadRef, scopedThreadKey } from "@renaissancemind/client-runtime/environment";
import {
  presentThreadShell,
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture, type ThreadFixtureOverrides } from "../../test-fixtures";
import { buildSidebarStatusGroups } from "./sidebarStatusSummary";

const envId = EnvironmentId.make("env-1");
const projectAlphaId = ProjectId.make("proj-alpha");
const projectBetaId = ProjectId.make("proj-beta");

function makeShell(overrides: ThreadFixtureOverrides): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: envId,
    projectId: projectAlphaId,
    runtime: null,
    ...overrides,
  });
}

function makeProject(id: ProjectId, title: string): EnvironmentProject {
  return {
    environmentId: envId,
    id,
    title,
    workspaceRoot: `/workspace/${title.toLowerCase()}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
    pinnedAt: null,
    autoPull: false,
    defaultThreadEnvMode: null,
    faviconPath: null,
    projectIcon: null,
    trackedFolders: [],
  };
}

describe("buildSidebarStatusGroups", () => {
  const now = "2026-01-01T02:00:00.000Z";
  const projectAlpha = makeProject(projectAlphaId, "Alpha");
  const projectBeta = makeProject(projectBetaId, "Beta");
  const projectByKey = new Map<string, EnvironmentProject>([
    [`${envId}:${projectAlphaId}`, projectAlpha],
    [`${envId}:${projectBetaId}`, projectBeta],
  ]);
  const projectDisplayNameByKey = new Map<string, string>([
    [`${envId}:${projectAlphaId}`, "Alpha Workspace"],
    [`${envId}:${projectBetaId}`, "Beta Workspace"],
  ]);

  it("groups work delegated to subsessions as working until only other waits remain", () => {
    const source = makeShell({}).source;
    const runId = RunId.make("run");
    const running = {
      ...source,
      latestRunId: runId,
      activeRunId: runId,
      status: "running",
    } as const;
    const completed = { ...source, latestRunId: runId, status: "completed" } as const;
    const itemsFor = (shell: EnvironmentThreadShell["source"]) =>
      buildSidebarStatusGroups({
        threads: [presentThreadShell(envId, shell)],
        delegatedUnderParent: new Set(),
        localLastVisitedAtById: {},
        projectByKey,
        projectDisplayNameByKey,
        now,
      }).flatMap((group) =>
        group.items.map((item) => [group.kind, item.subStatus, item.thread.id]),
      );

    const working = [["working", "working", source.id]];
    const waiting = [["waiting", "waiting", source.id]];
    expect(itemsFor({ ...running, blockedOnThreadWait: true })).toEqual(working);
    expect(itemsFor(running)).toEqual(working);
    const child = { kind: "subagent", taskId: "child" } as const;
    const watch = { kind: "monitor", taskId: "pull-request-watch:1", awaited: true } as const;
    expect(
      itemsFor({
        ...completed,
        pendingBackgroundTasks: [child],
      }),
    ).toEqual(working);
    expect(
      itemsFor({
        ...completed,
        pendingBackgroundTasks: [child, watch],
      }),
    ).toEqual(working);
    expect(
      itemsFor({
        ...completed,
        pendingBackgroundTasks: [watch],
      }),
    ).toEqual(waiting);
    expect(itemsFor(completed)).toEqual([]);
  });

  it("groups sessions by canonical status colors, sorts newest first, and attaches project metadata", () => {
    const workingOlder = makeShell({
      id: ThreadId.make("t-working-old"),
      projectId: projectAlphaId,
      title: "Working older",
      updatedAt: "2026-01-01T01:10:00.000Z",
      runtime: {
        status: "running",
        providerName: "codex",
        providerInstanceId: ProviderInstanceId.make("codex"),
        activeRunId: RunId.make("r-1"),
        activityStartedAt: "2026-01-01T01:10:00.000Z",
        updatedAt: "2026-01-01T01:10:00.000Z",
        lastError: null,
      },
    });
    const workingNewer = makeShell({
      id: ThreadId.make("t-working-new"),
      projectId: projectBetaId,
      title: "Working newer",
      updatedAt: "2026-01-01T01:45:00.000Z",
      runtime: {
        status: "preparing",
        providerName: "codex",
        providerInstanceId: ProviderInstanceId.make("codex"),
        activeRunId: RunId.make("r-2"),
        activityStartedAt: "2026-01-01T01:45:00.000Z",
        updatedAt: "2026-01-01T01:45:00.000Z",
        lastError: null,
      },
    });
    const approvalThread = makeShell({
      id: ThreadId.make("t-approval"),
      projectId: projectAlphaId,
      title: "Approve migration",
      updatedAt: "2026-01-01T01:30:00.000Z",
      hasPendingApprovals: true,
    });
    const inputThread = makeShell({
      id: ThreadId.make("t-input"),
      projectId: projectBetaId,
      title: "Pick API style",
      updatedAt: "2026-01-01T01:40:00.000Z",
      hasPendingUserInput: true,
    });
    const failedThread = makeShell({
      id: ThreadId.make("t-failed"),
      projectId: projectAlphaId,
      title: "Build failed",
      updatedAt: "2026-01-01T01:20:00.000Z",
      lastVisitedAt: "2026-01-01T01:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-fail"),
        status: "failed",
        requestedAt: "2026-01-01T01:15:00.000Z",
        startedAt: "2026-01-01T01:15:00.000Z",
        completedAt: "2026-01-01T01:20:00.000Z",
        assistantMessageId: null,
      },
      runtime: {
        status: "failed",
        providerName: "codex",
        providerInstanceId: ProviderInstanceId.make("codex"),
        activeRunId: null,
        activityStartedAt: "2026-01-01T01:15:00.000Z",
        updatedAt: "2026-01-01T01:20:00.000Z",
        lastError: "boom",
      },
    });
    const doneThread = makeShell({
      id: ThreadId.make("t-done"),
      projectId: projectBetaId,
      title: "Finished refactor",
      updatedAt: "2026-01-01T01:50:00.000Z",
      lastVisitedAt: "2026-01-01T01:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-done"),
        status: "completed",
        requestedAt: "2026-01-01T01:40:00.000Z",
        startedAt: "2026-01-01T01:40:00.000Z",
        completedAt: "2026-01-01T01:50:00.000Z",
        assistantMessageId: null,
      },
    });
    const seenReadyThread = makeShell({
      id: ThreadId.make("t-seen"),
      projectId: projectAlphaId,
      title: "Already visited",
      updatedAt: "2026-01-01T01:50:00.000Z",
      lastVisitedAt: "2026-01-01T01:55:00.000Z",
      latestRun: {
        runId: RunId.make("r-seen"),
        status: "completed",
        requestedAt: "2026-01-01T01:40:00.000Z",
        startedAt: "2026-01-01T01:40:00.000Z",
        completedAt: "2026-01-01T01:50:00.000Z",
        assistantMessageId: null,
      },
    });

    const groups = buildSidebarStatusGroups({
      threads: [
        workingOlder,
        workingNewer,
        approvalThread,
        inputThread,
        failedThread,
        doneThread,
        seenReadyThread,
      ],
      delegatedUnderParent: new Set(),
      localLastVisitedAtById: {},
      projectByKey,
      projectDisplayNameByKey,
      now,
    });

    expect(groups.map((group) => group.kind)).toEqual(["working", "attention", "failed", "done"]);
    expect(groups[0]?.items.map((item) => item.thread.id)).toEqual([
      "t-working-new",
      "t-working-old",
    ]);
    expect(groups[0]?.items[0]).toMatchObject({
      projectDisplayName: "Beta Workspace",
      subStatus: "preparing",
    });
    expect(groups[1]?.items.map((item) => [item.thread.id, item.subStatus])).toEqual([
      ["t-input", "input"],
      ["t-approval", "approval"],
    ]);
    expect(groups[2]?.items.map((item) => item.thread.id)).toEqual(["t-failed"]);
    expect(groups[3]?.items.map((item) => item.thread.id)).toEqual(["t-done"]);
  });

  it("excludes archived, settled-done, snoozed-done, and child subagents, while surfacing woke threads", () => {
    const archivedWorking = makeShell({
      id: ThreadId.make("t-archived"),
      archivedAt: "2026-01-01T01:00:00.000Z",
      hasPendingApprovals: true,
    });
    const settledDone = makeShell({
      id: ThreadId.make("t-settled"),
      settledOverride: "settled",
      lastVisitedAt: "2026-01-01T01:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-settled"),
        status: "completed",
        requestedAt: "2026-01-01T01:10:00.000Z",
        startedAt: "2026-01-01T01:10:00.000Z",
        completedAt: "2026-01-01T01:20:00.000Z",
        assistantMessageId: null,
      },
    });
    const snoozedDone = makeShell({
      id: ThreadId.make("t-snoozed"),
      snoozedAt: "2026-01-01T01:30:00.000Z",
      snoozedUntil: "2026-01-01T03:00:00.000Z",
      lastVisitedAt: "2026-01-01T01:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-snoozed"),
        status: "completed",
        requestedAt: "2026-01-01T01:10:00.000Z",
        startedAt: "2026-01-01T01:10:00.000Z",
        completedAt: "2026-01-01T01:20:00.000Z",
        assistantMessageId: null,
      },
    });
    const wokeThread = makeShell({
      id: ThreadId.make("t-woke"),
      title: "Woke reminder",
      snoozedAt: "2026-01-01T01:00:00.000Z",
      snoozedUntil: "2026-01-01T01:30:00.000Z",
      lastVisitedAt: "2026-01-01T01:10:00.000Z",
    });
    const childSubagent = makeShell({
      id: ThreadId.make("t-child"),
      hasPendingApprovals: true,
      lineage: {
        rootThreadId: ThreadId.make("t-woke"),
        parentThreadId: ThreadId.make("t-woke"),
        relationshipToParent: "subagent",
      },
    });

    const groups = buildSidebarStatusGroups({
      threads: [archivedWorking, settledDone, snoozedDone, wokeThread, childSubagent],
      delegatedUnderParent: new Set([scopedThreadKey(scopeThreadRef(envId, childSubagent.id))]),
      localLastVisitedAtById: {},
      projectByKey,
      projectDisplayNameByKey,
      now,
    });

    expect(groups.map((group) => group.kind)).toEqual(["attention"]);
    expect(groups[0]?.items.map((item) => [item.thread.id, item.subStatus])).toEqual([
      ["t-woke", "woke"],
    ]);
  });

  it("keeps silent sessions out of the status rings except when they need the user", () => {
    const silentWorking = makeShell({
      id: ThreadId.make("t-silent-working"),
      silent: true,
      runtime: {
        status: "running",
        providerName: "codex",
        providerInstanceId: ProviderInstanceId.make("codex"),
        activeRunId: RunId.make("r-silent-working"),
        activityStartedAt: "2026-01-01T01:10:00.000Z",
        updatedAt: "2026-01-01T01:10:00.000Z",
        lastError: null,
      },
    });
    const silentInput = makeShell({
      id: ThreadId.make("t-silent-input"),
      silent: true,
      hasPendingUserInput: true,
    });
    const groups = buildSidebarStatusGroups({
      threads: [silentWorking, silentInput],
      delegatedUnderParent: new Set(),
      localLastVisitedAtById: {},
      projectByKey,
      projectDisplayNameByKey,
      now,
    });
    expect(groups.map((group) => [group.kind, group.items.map((item) => item.thread.id)])).toEqual([
      ["attention", ["t-silent-input"]],
    ]);
  });
});

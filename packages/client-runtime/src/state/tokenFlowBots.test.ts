import type {
  EnvironmentId,
  ExternalSyncGroupId,
  ProjectId,
  RepositoryIdentity,
  TokenFlowReport,
  TokenFlowStatus,
} from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  planTokenFlowViewRequests,
  resolveUnifiedTokenFlow,
  tokenFlowViews,
  type TokenFlowEnvironmentEntry,
  type TokenFlowProjectEntry,
  type TokenFlowReportEntry,
} from "./tokenFlow.ts";

const envId = (id: string) => id as EnvironmentId;

function makeStatus(overrides: Partial<TokenFlowStatus> = {}): TokenFlowStatus {
  return {
    enabled: true,
    managed: true,
    version: "0.2.101",
    compatible: true,
    account: "device",
    deviceId: "dev_1",
    deviceName: "VPS",
    serverUrl: "https://tokenflow.renaissancemind.ai",
    paused: false,
    running: false,
    failed: false,
    scannedAt: "2026-12-20T10:00:00Z",
    lastSyncAt: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

function makeEnv(
  id: string,
  overrides: Partial<TokenFlowEnvironmentEntry> = {},
): TokenFlowEnvironmentEntry {
  return {
    environmentId: envId(id),
    label: id,
    isConnected: true,
    canReadDiagnostics: true,
    canReadLocalDetails: false,
    supported: true,
    canManage: true,
    error: null,
    status: makeStatus(),
    statusPending: false,
    statusError: null,
    ...overrides,
  };
}

function makeBaseReport(overrides: Partial<TokenFlowReport> = {}): TokenFlowReport {
  return {
    tokens: 10000,
    cached: 2000,
    output: 1500,
    cost: 0.12,
    unpriced: false,
    accountId: "https://tokenflow.renaissancemind.ai\0user_1",
    accountDevices: [{ id: "dev_1", name: "VPS", lastSyncAt: "2026-12-20T10:00:00Z" }],
    rows: [
      {
        name: "gemini-4-hydrogen",
        detail: "openclaw",
        tokens: 6000,
        cached: 1200,
        output: 900,
        cost: 0.07,
        unpriced: false,
      },
      {
        name: "kimi-k2.6",
        detail: "hermes",
        tokens: 4000,
        cached: 800,
        output: 600,
        cost: 0.05,
        unpriced: false,
      },
    ],
    count: 2,
    devices: [
      {
        name: "VPS",
        detail: null,
        deviceId: "dev_1",
        tokens: 10000,
        cached: 2000,
        output: 1500,
        cost: 0.12,
        unpriced: false,
      },
    ],
    bots: [
      {
        bot: "openclaw:main",
        agent: "openclaw",
        name: "笨笨",
        detail: "OpenClaw · main · gemini-4-hydrogen",
        tokens: 6000,
        cached: 1200,
        output: 900,
        cost: 0.07,
        unpriced: false,
      },
      {
        bot: "hermes:default/feishu",
        agent: "hermes",
        name: "default / feishu",
        detail: "Hermes · default/feishu · kimi-k2.6",
        tokens: 4000,
        cached: 800,
        output: 600,
        cost: 0.05,
        unpriced: false,
      },
    ],
    trend: [],
    timeZone: "UTC",
    updatedAt: "2026-12-20T10:00:00Z",
    stale: false,
    skippedLogs: 0,
    ...overrides,
  };
}

describe("unified Token Flow bot views", () => {
  it("renders cloud-synced bots without requiring local filesystem details", () => {
    const entries = [makeEnv("env-cloud", { canReadLocalDetails: false })];
    const baseReports: TokenFlowReportEntry[] = [
      {
        environmentId: envId("env-cloud"),
        input: { view: "cloud", days: 30, offset: 0 },
        data: makeBaseReport(),
        isPending: false,
        error: null,
      },
    ];

    const overview = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "overview", offset: 0 },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [],
    });
    expect(overview.hasBots).toBe(true);
    expect(overview.hasLocalDetails).toBe(false);
    expect(
      tokenFlowViews(overview.hasLocalDetails, undefined, overview.hasBots).map((v) => v.value),
    ).toEqual(["overview", "bots"]);

    const botsView = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "bots", offset: 0 },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [],
    });
    expect(botsView.report?.tokens).toBe(10000);
    expect(botsView.report?.rows.map((r) => [r.bot, r.name, r.tokens])).toEqual([
      ["openclaw:main", "笨笨", 6000],
      ["hermes:default/feishu", "default / feishu", 4000],
    ]);
  });

  it("enriches cloud bots with local session counts and drills into bot sessions", () => {
    const entries = [makeEnv("env-local", { canReadLocalDetails: true })];
    const baseReports: TokenFlowReportEntry[] = [
      {
        environmentId: envId("env-local"),
        input: { view: "cloud", days: 30, offset: 0 },
        data: makeBaseReport(),
        isPending: false,
        error: null,
      },
    ];
    const localBotsReport: TokenFlowReport = {
      tokens: 6000,
      cached: 1200,
      output: 900,
      cost: 0.07,
      unpriced: false,
      rows: [
        {
          bot: "openclaw:main",
          agent: "openclaw",
          name: "笨笨",
          detail: "OpenClaw · main · gemini-4-hydrogen",
          sessionCount: 3,
          lastUsedAt: "2026-12-20T10:05:00Z",
          tokens: 6000,
          cached: 1200,
          output: 900,
          cost: 0.07,
          unpriced: false,
        },
      ],
      count: 1,
      devices: [],
      trend: [],
      timeZone: "UTC",
      updatedAt: "2026-12-20T10:05:00Z",
      stale: false,
      skippedLogs: 0,
    };

    const botsView = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "bots", offset: 0 },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [
        {
          environmentId: envId("env-local"),
          input: { view: "bots", days: 30, offset: 0, limit: 500 },
          data: localBotsReport,
          isPending: false,
          error: null,
        },
      ],
    });
    expect(botsView.report?.rows[0]).toMatchObject({
      bot: "openclaw:main",
      name: "笨笨",
      sessionCount: 3,
      lastUsedAt: "2026-12-20T10:05:00Z",
    });

    const drillDown = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "bots", bot: "openclaw:main", botName: "笨笨", offset: 0 },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [
        {
          environmentId: envId("env-local"),
          input: { view: "botSessions", days: 30, offset: 0, bot: "openclaw:main" },
          data: {
            ...localBotsReport,
            rows: [
              {
                bot: "openclaw:main",
                agent: "openclaw",
                name: "日报汇总",
                detail: "OpenClaw · 笨笨 · gemini-4-hydrogen",
                sessionId: "sess-1",
                tokens: 6000,
                cached: 1200,
                output: 900,
                cost: 0.07,
                unpriced: false,
              },
            ],
          },
          isPending: false,
          error: null,
        },
      ],
    });
    expect(drillDown.report?.rows.map((r) => [r.name, r.sessionId, r.tokens])).toEqual([
      ["日报汇总", "sess-1", 6000],
    ]);
  });

  it("merges cross-device projects by Git repository or .bottega-sync identity and drills into sessions across all contributing devices", () => {
    const entries = [
      makeEnv("env-mac", {
        label: "MacBook",
        canReadLocalDetails: true,
        status: makeStatus({ deviceId: "dev_mac", deviceName: "MacBook" }),
      }),
      makeEnv("env-vps", {
        label: "VPS",
        canReadLocalDetails: true,
        status: makeStatus({ deviceId: "dev_vps", deviceName: "VPS" }),
      }),
    ];

    const sharedRepoIdentity: RepositoryIdentity = {
      canonicalKey: "github.com/org/my-app",
      locator: {
        source: "git-remote",
        remoteName: "origin",
        remoteUrl: "https://github.com/org/my-app.git",
      },
      rootPath: "/Users/me/workspace/my-app",
    };

    const projects: TokenFlowProjectEntry[] = [
      {
        environmentId: envId("env-mac"),
        id: "proj-mac" as ProjectId,
        title: "My App",
        hasCustomTitle: true,
        workspaceRoot: "/Users/me/workspace/my-app",
        repositoryIdentity: sharedRepoIdentity,
        syncIdentity: null,
      },
      {
        environmentId: envId("env-mac"),
        id: "proj-notes-mac" as ProjectId,
        title: "Research Notes",
        hasCustomTitle: false,
        workspaceRoot: "/Users/me/Synology/notes",
        repositoryIdentity: null,
        syncIdentity: {
          id: "00000000-0000-4000-8000-000000000099" as ExternalSyncGroupId,
          source: "marker_file",
        },
      },
      {
        environmentId: envId("env-vps"),
        id: "proj-notes-vps" as ProjectId,
        title: "notes",
        hasCustomTitle: false,
        workspaceRoot: "/srv/sync/notes",
        repositoryIdentity: null,
        syncIdentity: {
          id: "00000000-0000-4000-8000-000000000099" as ExternalSyncGroupId,
          source: "marker_file",
        },
      },
    ];

    const macProjectsReport: TokenFlowReport = {
      tokens: 7000,
      cached: 1000,
      output: 900,
      cost: 0.08,
      unpriced: false,
      rows: [
        {
          project: "id:proj-mac",
          projectId: "proj-mac",
          repositoryKey: "github.com/org/my-app",
          name: "My App",
          detail: "/Users/me/workspace/my-app",
          sessionCount: 2,
          tokens: 5000,
          cached: 800,
          output: 600,
          cost: 0.06,
          unpriced: false,
        },
        {
          project: "id:proj-notes-mac",
          projectId: "proj-notes-mac",
          name: "Research Notes",
          detail: "/Users/me/Synology/notes",
          sessionCount: 1,
          tokens: 2000,
          cached: 200,
          output: 300,
          cost: 0.02,
          unpriced: false,
        },
      ],
      count: 2,
      devices: [],
      trend: [],
      timeZone: "UTC",
      updatedAt: "2026-12-20T10:00:00Z",
      stale: false,
      skippedLogs: 0,
    };

    // On VPS, my-app is an UNREGISTERED git clone (matched via repositoryKey), while notes is matched via .bottega-sync!
    const vpsProjectsReport: TokenFlowReport = {
      tokens: 5500,
      cached: 900,
      output: 700,
      cost: 0.06,
      unpriced: false,
      rows: [
        {
          project: "path:/home/ubuntu/my-app",
          repositoryKey: "github.com/org/my-app",
          name: "my-app",
          detail: "/home/ubuntu/my-app",
          sessionCount: 3,
          tokens: 4000,
          cached: 700,
          output: 500,
          cost: 0.05,
          unpriced: false,
        },
        {
          project: "id:proj-notes-vps",
          projectId: "proj-notes-vps",
          name: "notes",
          detail: "/srv/sync/notes",
          sessionCount: 1,
          tokens: 1500,
          cached: 200,
          output: 200,
          cost: 0.01,
          unpriced: false,
        },
      ],
      count: 2,
      devices: [],
      trend: [],
      timeZone: "UTC",
      updatedAt: "2026-12-20T10:05:00Z",
      stale: false,
      skippedLogs: 0,
    };

    const viewReports: TokenFlowReportEntry[] = [
      {
        environmentId: envId("env-mac"),
        input: { view: "projects", days: 30, offset: 0, limit: 25 },
        data: macProjectsReport,
        isPending: false,
        error: null,
      },
      {
        environmentId: envId("env-vps"),
        input: { view: "projects", days: 30, offset: 0, limit: 25 },
        data: vpsProjectsReport,
        isPending: false,
        error: null,
      },
    ];

    const mergedProjects = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "projects", offset: 0 },
      selectedDeviceKey: null,
      baseReports: [],
      viewReports,
      projects,
    });

    expect(mergedProjects.report?.count).toBe(2);
    expect(mergedProjects.report?.tokens).toBe(12500);
    expect(
      mergedProjects.report?.rows.map((r) => [r.name, r.detail, r.sessionCount, r.tokens]),
    ).toEqual([
      ["My App", "MacBook, VPS · github.com/org/my-app", 5, 9000],
      ["Research Notes", "MacBook, VPS · /Users/me/Synology/notes", 2, 3500],
    ]);

    // Respects "separate" grouping mode when the user disables cross-device grouping
    const separateProjects = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "projects", offset: 0 },
      selectedDeviceKey: null,
      baseReports: [],
      viewReports,
      projects,
      projectGrouping: {
        sidebarProjectGroupingMode: "separate",
        sidebarProjectGroupingOverrides: {},
      },
    });
    expect(separateProjects.report?.count).toBe(4);

    // Drilling into the merged "My App" row fans out session queries to BOTH MacBook and VPS!
    const myAppSelector = mergedProjects.report!.rows[0]!.project!;
    const drillPlan = planTokenFlowViewRequests({
      entries,
      days: 30,
      selection: { view: "sessions", project: myAppSelector, projectName: "My App", offset: 0 },
      selectedDeviceKey: null,
      baseReports: [],
      projects,
    });
    expect(drillPlan.requests).toEqual([
      {
        environmentId: envId("env-mac"),
        input: { view: "sessions", days: 30, offset: 0, limit: 25, project: "id:proj-mac" },
      },
      {
        environmentId: envId("env-vps"),
        input: {
          view: "sessions",
          days: 30,
          offset: 0,
          limit: 25,
          project: "path:/home/ubuntu/my-app",
        },
      },
    ]);

    const mergedSessions = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "sessions", project: myAppSelector, projectName: "My App", offset: 0 },
      selectedDeviceKey: null,
      baseReports: [],
      projects,
      viewReports: [
        {
          environmentId: envId("env-mac"),
          input: { view: "sessions", days: 30, offset: 0, limit: 25, project: "id:proj-mac" },
          data: {
            ...macProjectsReport,
            tokens: 5000,
            rows: [
              {
                agent: "claude",
                project: "id:proj-mac",
                name: "Claude UI polish",
                detail: "My App · Claude · claude-sonnet-4-6",
                sessionId: "mac-claude-1",
                tokens: 5000,
                cached: 800,
                output: 600,
                cost: 0.06,
                unpriced: false,
              },
            ],
            count: 1,
          },
          isPending: false,
          error: null,
        },
        {
          environmentId: envId("env-vps"),
          input: {
            view: "sessions",
            days: 30,
            offset: 0,
            limit: 25,
            project: "path:/home/ubuntu/my-app",
          },
          data: {
            ...vpsProjectsReport,
            tokens: 4000,
            rows: [
              {
                agent: "codex",
                project: "path:/home/ubuntu/my-app",
                name: "Codex backend migration",
                detail: "my-app · Codex · gpt-5",
                sessionId: "vps-codex-1",
                tokens: 4000,
                cached: 700,
                output: 500,
                cost: 0.05,
                unpriced: false,
              },
            ],
            count: 1,
          },
          isPending: false,
          error: null,
        },
      ],
    });
    expect(mergedSessions.report?.tokens).toBe(9000);
    expect(mergedSessions.report?.rows.map((r) => [r.name, r.detail, r.tokens])).toEqual([
      ["Claude UI polish", "MacBook · My App · Claude · claude-sonnet-4-6", 5000],
      ["Codex backend migration", "VPS · my-app · Codex · gpt-5", 4000],
    ]);
  });
});

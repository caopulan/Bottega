import type { EnvironmentId, TokenFlowReport, TokenFlowStatus } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  resolveUnifiedTokenFlow,
  tokenFlowViews,
  type TokenFlowEnvironmentEntry,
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
});

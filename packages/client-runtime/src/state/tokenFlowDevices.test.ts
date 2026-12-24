import {
  EnvironmentId,
  TokenFlowCommand,
  type TokenFlowReport,
  type TokenFlowResult,
  type TokenFlowStatus,
} from "@renaissancemind/contracts";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";
import {
  linkTokenFlowDevices,
  planTokenFlowPrimaryRequests,
  planTokenFlowSecondaryRequests,
  resolveUnifiedTokenFlow,
  tokenFlowDeviceKey,
  tokenFlowEnrollment,
  type TokenFlowEnvironmentEntry,
} from "./tokenFlow.ts";

const id = "btg_" + "m".repeat(22);
const manager = { id, label: "Account", expiresAt: "2100-01-01T00:00:00Z" };
const host = EnvironmentId.make("Mac");
const win = EnvironmentId.make("Windows");
const linux = EnvironmentId.make("Ubuntu");
const offline = EnvironmentId.make("Offline");
const legacy = EnvironmentId.make("Legacy");
const readonly = EnvironmentId.make("Readonly");
const session: TokenFlowStatus = {
  enabled: false,
  compatible: false,
  managed: false,
  version: null,
  account: "local",
  deviceName: null,
  paused: false,
  running: false,
  failed: false,
  scannedAt: null,
  lastSyncAt: null,
};
const ready = { status: session, authorization: {}, managerError: null, failed: false };
const supportsCommand = Schema.is(TokenFlowCommand);
const succeed = (value: TokenFlowResult) => AsyncResult.success(value);

describe("Token Flow device selection", () => {
  it("finds the existing manager even when a different environment is selected", () => {
    const devices = [linux, host, win, offline, legacy, readonly].map((environmentId) => ({
      environmentId,
      label: environmentId,
      connection: {
        phase: environmentId === offline ? ("offline" as const) : ("connected" as const),
      },
      serverConfig: {
        environment: { capabilities: { tokenFlowDevices: environmentId !== legacy } },
      },
    }));
    expect(tokenFlowDeviceKey(devices)).toEqual(JSON.stringify([linux, host, win, readonly]));
    const panel = tokenFlowEnrollment(
      devices,
      new Map([
        [linux, ready],
        [host, { ...ready, authorization: { manager } }],
        [win, { ...ready, status: { ...session, enabled: true, account: "device" as const } }],
        [readonly, null],
      ]),
      linux,
    );
    expect(panel?.hostId).toBe(host);
    expect(panel?.manager).toEqual(manager);
    expect(panel?.rows.filter((row) => !row.reason).map((row) => row.environmentId)).toEqual([
      linux,
      host,
    ]);
  });
  it("only approves selected requests and keeps partial failures separate", async () => {
    const w = "w".repeat(43),
      u = "u".repeat(43);
    const finished: EnvironmentId[] = [];
    const results = await linkTokenFlowDevices(
      host,
      id,
      [win, linux, win, host, offline],
      async ({ environmentId, input }) => {
        expect(supportsCommand(input)).toBe(true);
        switch (input.action) {
          case "prepareDevice":
            if (environmentId === host) return succeed({ alreadyLinked: true });
            if (environmentId === offline) return AsyncResult.failure(Cause.fail("offline"));
            return succeed({ requestId: environmentId === win ? w : u });
          case "approveDevices":
            expect(environmentId).toBe(host);
            expect(input).toEqual({ action: "approveDevices", managerId: id, requests: [w, u] });
            return succeed({ approved: [u] });
          case "finishDevice":
            expect(input.requestId).toBe(u);
            finished.push(environmentId);
            return succeed({});
          default:
            throw new Error(input.action);
        }
      },
    );
    expect(finished).toEqual([linux]);
    expect(results.get(win)).toBe("failed");
    expect(results.get(host)).toBe("existing");
    expect(results.get(offline)).toEqual(Cause.fail("offline"));
    expect(results.get(linux)).toBe("enabled");
  });
  it("does not accept a manager secret, private device code or empty batch on the wire", () => {
    const request = "r".repeat(43);
    expect(supportsCommand({ action: "prepareDevice", managerId: "tu_btg_" + request })).toBe(
      false,
    );
    expect(supportsCommand({ action: "finishDevice", requestId: "tu_dev_" + request })).toBe(false);
    expect(supportsCommand({ action: "approveDevices", managerId: id, requests: [] })).toBe(false);
    expect(
      supportsCommand({
        action: "approveDevices",
        managerId: id,
        requests: Array(33).fill(request),
      }),
    ).toBe(false);
  });
});

function makeEntry(
  environmentId: EnvironmentId,
  status: Partial<TokenFlowStatus> | null,
  overrides: Partial<TokenFlowEnvironmentEntry> = {},
): TokenFlowEnvironmentEntry {
  return {
    environmentId,
    label: environmentId,
    isConnected: true,
    canReadDiagnostics: true,
    canReadLocalDetails: true,
    supported: true,
    canManage: true,
    error: null,
    status: status ? { ...session, enabled: true, compatible: true, ...status } : null,
    statusPending: false,
    statusError: null,
    ...overrides,
  };
}

function makeReport(overrides: Partial<TokenFlowReport> = {}): TokenFlowReport {
  return {
    tokens: 1000,
    cached: 200,
    output: 100,
    cost: 0.5,
    unpriced: false,
    rows: [
      {
        name: "gpt-5.4",
        detail: "codex",
        tokens: 1000,
        cached: 200,
        output: 100,
        cost: 0.5,
        unpriced: false,
      },
    ],
    count: 1,
    devices: [
      {
        name: "Mac",
        detail: null,
        deviceId: "dev_mac",
        tokens: 1000,
        cached: 200,
        output: 100,
        cost: 0.5,
        unpriced: false,
      },
    ],
    trend: [{ date: "2026-12-23", tokens: 1000, cost: 0.5 }],
    dashboard: {
      from: "2026-12-23",
      to: "2026-12-23",
      input: 900,
      output: 100,
      reasoning: 20,
      agents: [{ name: "codex", tokens: 1000, cost: 0.5, unpriced: 0 }],
      models: [{ name: "codex / gpt-5.4", tokens: 1000, cost: 0.5, unpriced: 0 }],
      devices: [{ name: "Mac", tokens: 1000, cost: 0.5, unpriced: 0 }],
      deviceCount: 1,
      history: [],
    },
    timeZone: "Asia/Shanghai",
    updatedAt: "2026-12-23T00:00:00Z",
    stale: false,
    skippedLogs: 0,
    ...overrides,
  };
}

describe("Unified Token Flow multi-device aggregation", () => {
  it("counts a shared cloud account once across linked environments, merges unlinked local devices, and supports device filtering", () => {
    const serverUrl = "https://tokenflow.renaissancemind.ai";
    const entries = [
      makeEntry(host, {
        account: "device",
        deviceId: "dev_mac",
        deviceName: "Mac",
        serverUrl,
      }),
      makeEntry(linux, {
        account: "device",
        deviceId: "dev_ubuntu",
        deviceName: "Ubuntu",
        serverUrl,
      }),
      makeEntry(win, {
        account: "local",
        deviceName: "Windows",
      }),
    ];
    const primary = planTokenFlowPrimaryRequests(entries, 30);
    expect(primary).toEqual([
      { environmentId: host, input: { view: "cloud", days: 30, offset: 0 } },
    ]);

    const cloudReport = makeReport({
      accountId: `${serverUrl}\0usr_1`,
      accountDevices: [
        { id: "dev_mac", name: "Mac", lastSyncAt: "2026-12-23T00:00:00Z" },
        { id: "dev_ubuntu", name: "Ubuntu", lastSyncAt: "2026-12-23T00:00:00Z" },
        { id: "dev_cloud_only", name: "Cloud Laptop", lastSyncAt: null },
      ],
      tokens: 1500,
      cost: 0.75,
      devices: [
        {
          name: "Mac",
          detail: null,
          deviceId: "dev_mac",
          tokens: 1000,
          cached: 200,
          output: 100,
          cost: 0.5,
          unpriced: false,
        },
        {
          name: "Ubuntu",
          detail: null,
          deviceId: "dev_ubuntu",
          tokens: 500,
          cached: 100,
          output: 50,
          cost: 0.25,
          unpriced: false,
        },
      ],
      dashboard: {
        from: "2026-12-23",
        to: "2026-12-23",
        input: 1350,
        output: 150,
        reasoning: 30,
        agents: [{ name: "codex", tokens: 1500, cost: 0.75, unpriced: 0 }],
        models: [{ name: "codex / gpt-5.4", tokens: 1500, cost: 0.75, unpriced: 0 }],
        devices: [
          { name: "Mac", tokens: 1000, cost: 0.5, unpriced: 0 },
          { name: "Ubuntu", tokens: 500, cost: 0.25, unpriced: 0 },
        ],
        deviceCount: 2,
        history: [],
      },
    });
    const baseReports = [
      {
        environmentId: host,
        input: { view: "cloud" as const, days: 30 as const, offset: 0 },
        data: cloudReport,
        isPending: false,
        error: null,
      },
    ];
    // Ubuntu's deviceId is already listed in Mac's accountDevices, so no redundant cloud request is sent.
    expect(planTokenFlowSecondaryRequests(entries, 30, baseReports)).toEqual([]);

    const localWindowsReport = makeReport({
      tokens: 400,
      cached: 80,
      output: 40,
      cost: 0.2,
      devices: [
        {
          name: "Computer",
          detail: null,
          tokens: 400,
          cached: 80,
          output: 40,
          cost: 0.2,
          unpriced: false,
        },
      ],
      trend: [{ date: "2026-12-23", tokens: 400, cost: 0.2 }],
      dashboard: {
        from: "2026-12-23",
        to: "2026-12-23",
        input: 360,
        output: 40,
        reasoning: 10,
        agents: [{ name: "claude", tokens: 400, cost: 0.2, unpriced: 0 }],
        models: [{ name: "claude / opus-4.7", tokens: 400, cost: 0.2, unpriced: 0 }],
        devices: [{ name: "Computer", tokens: 400, cost: 0.2, unpriced: 0 }],
        deviceCount: 1,
        history: [],
      },
    });

    const unified = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "overview", offset: 0 },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [
        {
          environmentId: host,
          input: { view: "cloud", days: 30, offset: 0, limit: 25 },
          data: cloudReport,
          isPending: false,
          error: null,
        },
        {
          environmentId: win,
          input: { view: "local", days: 30, offset: 0, limit: 25 },
          data: localWindowsReport,
          isPending: false,
          error: null,
        },
      ],
    });

    expect(unified.deviceOptions.map((d) => d.label)).toEqual([
      "Mac",
      "Ubuntu",
      "Cloud Laptop",
      "Windows",
    ]);
    expect(unified.report?.tokens).toBe(1900);
    expect(unified.report?.cost).toBe(0.95);
    expect(unified.report?.dashboard?.deviceCount).toBe(3);
    expect(unified.report?.devices.map((d) => d.name)).toEqual(["Mac", "Ubuntu", "Windows"]);
    expect(unified.syncEnvironmentIds).toEqual([host, linux, win]);

    // Filter to a cloud-only device not connected to Bottega
    const cloudLaptopOption = unified.deviceOptions.find((d) => d.label === "Cloud Laptop")!;
    const filteredCloud = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "overview", offset: 0 },
      selectedDeviceKey: cloudLaptopOption.key,
      baseReports,
      viewReports: [],
    });
    expect(filteredCloud.requests).toEqual([
      {
        environmentId: host,
        input: { view: "cloud", days: 30, offset: 0, deviceId: "dev_cloud_only" },
      },
    ]);
    expect(filteredCloud.hasLocalDetails).toBe(false);
    expect(filteredCloud.syncEnvironmentIds).toEqual([]);

    // Merge Codex projects across connected devices and scope project drill-down
    const projectsUnified = resolveUnifiedTokenFlow({
      entries: [entries[0]!, entries[1]!],
      days: 30,
      selection: { view: "projects", offset: 0 },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [
        {
          environmentId: host,
          input: { view: "projects", days: 30, offset: 0, limit: 25 },
          data: makeReport({
            tokens: 600,
            cost: 0.3,
            rows: [
              {
                name: "Bottega",
                detail: "/Users/me/bottega",
                project: "id:bottega",
                sessionCount: 2,
                tokens: 600,
                cached: 100,
                output: 50,
                cost: 0.3,
                unpriced: false,
              },
            ],
            count: 1,
          }),
          isPending: false,
          error: null,
        },
        {
          environmentId: linux,
          input: { view: "projects", days: 30, offset: 0, limit: 25 },
          data: makeReport({
            tokens: 900,
            cost: 0.45,
            rows: [
              {
                name: "Server",
                detail: "/srv/server",
                project: "id:server",
                sessionCount: 3,
                tokens: 900,
                cached: 200,
                output: 80,
                cost: 0.45,
                unpriced: false,
              },
            ],
            count: 1,
          }),
          isPending: false,
          error: null,
        },
      ],
    });
    expect(projectsUnified.report?.tokens).toBe(1500);
    expect(projectsUnified.report?.rows.map((r) => [r.name, r.detail])).toEqual([
      ["Server", "Ubuntu · /srv/server"],
      ["Bottega", "Mac · /Users/me/bottega"],
    ]);
    const drilled = resolveUnifiedTokenFlow({
      entries: [entries[0]!, entries[1]!],
      days: 30,
      selection: {
        view: "sessions",
        offset: 0,
        project: projectsUnified.report!.rows[0]!.project!,
        projectName: "Server",
      },
      selectedDeviceKey: null,
      baseReports,
      viewReports: [],
    });
    expect(drilled.requests).toEqual([
      {
        environmentId: linux,
        input: { view: "sessions", days: 30, offset: 0, project: "id:server" },
      },
    ]);
  });

  it("deduplicates the same cloud account reached via alias server hostnames or without accountId", () => {
    const legacyServer = "https://tokenusage.renaissancemind.ai";
    const defaultServer = "https://tokenflow.renaissancemind.ai";
    const entries = [
      makeEntry(host, {
        account: "device",
        deviceId: "dev_mac",
        deviceName: "Mac",
        serverUrl: legacyServer,
      }),
      makeEntry(win, {
        account: "device",
        deviceId: "dev_win",
        deviceName: "Windows",
        serverUrl: defaultServer,
      }),
    ];

    const sharedDevices = [
      {
        name: "Mac",
        detail: null,
        deviceId: "dev_mac",
        tokens: 1000,
        cached: 200,
        output: 100,
        cost: 0.5,
        unpriced: false,
      },
      {
        name: "Windows",
        detail: null,
        deviceId: "dev_win",
        tokens: 500,
        cached: 100,
        output: 50,
        cost: 0.25,
        unpriced: false,
      },
    ];
    const sharedAccountDevices = [
      { id: "dev_mac", name: "Mac", lastSyncAt: "2026-12-23T00:00:00Z" },
      { id: "dev_win", name: "Windows", lastSyncAt: "2026-12-23T00:00:00Z" },
    ];
    const reportFromLegacyHost = makeReport({
      accountId: `${legacyServer}\0usr_1`,
      accountDevices: sharedAccountDevices,
      tokens: 1500,
      cost: 0.75,
      devices: sharedDevices,
    });
    const reportFromDefaultHost = makeReport({
      accountId: `${defaultServer}\0usr_1`,
      accountDevices: sharedAccountDevices,
      tokens: 1500,
      cost: 0.75,
      devices: sharedDevices,
    });
    const reportWithoutAccountId = makeReport({
      tokens: 1500,
      cost: 0.75,
      devices: sharedDevices,
    });

    const unifiedAlias = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "overview", offset: 0 },
      selectedDeviceKey: null,
      baseReports: [
        {
          environmentId: host,
          input: { view: "cloud", days: 30, offset: 0 },
          data: reportFromLegacyHost,
          isPending: false,
          error: null,
        },
        {
          environmentId: win,
          input: { view: "cloud", days: 30, offset: 0 },
          data: reportFromDefaultHost,
          isPending: false,
          error: null,
        },
      ],
      viewReports: [],
    });

    expect(unifiedAlias.requests).toHaveLength(1);
    expect(unifiedAlias.deviceOptions.map((d) => d.label)).toEqual(["Mac", "Windows"]);
    expect(unifiedAlias.report?.tokens).toBe(1500);
    expect(unifiedAlias.report?.devices.map((d) => d.name)).toEqual(["Mac", "Windows"]);

    const unifiedMissingAccountId = resolveUnifiedTokenFlow({
      entries,
      days: 30,
      selection: { view: "overview", offset: 0 },
      selectedDeviceKey: null,
      baseReports: [
        {
          environmentId: host,
          input: { view: "cloud", days: 30, offset: 0 },
          data: reportWithoutAccountId,
          isPending: false,
          error: null,
        },
        {
          environmentId: win,
          input: { view: "cloud", days: 30, offset: 0 },
          data: reportFromDefaultHost,
          isPending: false,
          error: null,
        },
      ],
      viewReports: [],
    });

    expect(unifiedMissingAccountId.requests).toHaveLength(1);
    expect(unifiedMissingAccountId.requests[0]?.environmentId).toBe(win);
    expect(unifiedMissingAccountId.report?.tokens).toBe(1500);
    expect(unifiedMissingAccountId.report?.devices.map((d) => d.name)).toEqual(["Mac", "Windows"]);
  });
});

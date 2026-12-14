import {
  EnvironmentId,
  TokenFlowCommand,
  type TokenFlowResult,
  type TokenFlowStatus,
} from "@renaissancemind/contracts";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";
import {
  linkTokenFlowDevices,
  tokenFlowDeviceKey,
  tokenFlowEnrollment,
} from "./tokenFlowDevices.ts";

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

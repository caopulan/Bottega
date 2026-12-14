import type {
  EnvironmentId,
  TokenFlowCommand,
  TokenFlowResult,
  TokenFlowStatus,
} from "@renaissancemind/contracts";
import type * as Cause from "effect/Cause";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import type { EnvironmentPresentation } from "../connection/presentation.ts";
import type { AtomCommandResult } from "./runtime.ts";

type Device = {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connection: Pick<EnvironmentPresentation["connection"], "phase">;
  readonly serverConfig: {
    readonly environment: { readonly capabilities: { readonly tokenFlowDevices?: boolean } };
  } | null;
};
type DeviceState = {
  authorization: TokenFlowResult | null;
  managerError: Cause.Cause<unknown> | null;
  status: TokenFlowStatus | null;
  failed: boolean;
};
type Outcome = "enabled" | "existing" | "failed" | Cause.Cause<unknown>;
export type TokenFlowDeviceResults = ReadonlyMap<EnvironmentId, Outcome>;

export function tokenFlowDeviceKey(devices: readonly Device[]) {
  return JSON.stringify(
    devices
      .filter(
        (d) =>
          d.connection.phase === "connected" &&
          d.serverConfig?.environment.capabilities.tokenFlowDevices,
      )
      .map((d) => d.environmentId),
  );
}

export function tokenFlowEnrollment(
  devices: readonly Device[],
  states: ReadonlyMap<EnvironmentId, DeviceState | null>,
  preferred: EnvironmentId | undefined,
) {
  const choices = devices.filter((d) => states.get(d.environmentId));
  const preferredHost = choices.find((d) => d.environmentId === preferred);
  const hosts = preferredHost
    ? [preferredHost, ...choices.filter((d) => d !== preferredHost)]
    : choices;
  const host =
    hosts.find((d) => states.get(d.environmentId)?.authorization?.manager) ??
    hosts.find((d) => states.get(d.environmentId)?.authorization?.pendingManagerId) ??
    hosts.find((d) => states.get(d.environmentId)?.managerError) ??
    hosts[0];
  if (!host) return null;
  const state = states.get(host.environmentId);
  const authorization = state?.authorization;
  const manager = authorization?.manager;
  const pendingId = authorization?.pendingManagerId;
  return {
    hostId: host.environmentId,
    hostLabel: host.label,
    manager,
    pendingId,
    url: authorization?.verificationUrl,
    error: state?.managerError,
    loading:
      !manager &&
      !pendingId &&
      choices.some((d) => {
        const info = states.get(d.environmentId);
        return !info?.authorization && !info?.managerError;
      }),
    rows: devices.map((device) => {
      const { environmentId, label } = device;
      const info = states.get(environmentId);
      const status = info?.status;
      const reason =
        device.connection.phase !== "connected"
          ? msg("Offline")
          : !device.serverConfig?.environment.capabilities.tokenFlowDevices
            ? msg("Update this server to use Token Flow.")
            : !info
              ? msg("You don’t have permission to manage Token Flow.")
              : info.failed
                ? msg("Could not read the Token Flow report. Try syncing again.")
                : !status
                  ? msg("Checking CLI…")
                  : status.account !== "local"
                    ? status.paused
                      ? msg("Automatic sync paused")
                      : msg("Already connected")
                    : null;
      return {
        environmentId,
        label,
        reason,
        linked: !!status && status.account !== "local",
        compatible: status?.compatible === true,
        paused: status?.paused === true,
      };
    }),
  };
}

export type TokenFlowDevicePanel = NonNullable<ReturnType<typeof tokenFlowEnrollment>>;
export function tokenFlowDeviceRows(
  panel: TokenFlowDevicePanel,
  selected: readonly EnvironmentId[],
  results: TokenFlowDeviceResults,
  resolve: MFunctionType,
) {
  return panel.rows.map((row) => {
    const outcome = results.get(row.environmentId);
    const disabled = !!row.reason || outcome === "existing";
    const hint =
      row.reason ??
      (outcome === "failed"
        ? msg("Sync failed. Try again.")
        : outcome === "existing"
          ? msg("Existing sign-in kept. Enable collection on this device separately.")
          : row.paused
            ? msg("Automatic sync paused")
            : row.compatible
              ? msg("Ready to use")
              : msg("Install CLI and enable"));
    return {
      ...row,
      disabled,
      checked: !disabled && selected.includes(row.environmentId),
      error: !row.reason && typeof outcome === "object" ? outcome : null,
      hint: resolve(hint),
    };
  });
}

export async function linkTokenFlowDevices(
  host: EnvironmentId,
  managerId: string,
  selected: readonly EnvironmentId[],
  manage: (value: {
    environmentId: EnvironmentId;
    input: TokenFlowCommand;
  }) => Promise<AtomCommandResult<TokenFlowResult, unknown>>,
): Promise<TokenFlowDeviceResults> {
  const results = new Map<EnvironmentId, Outcome>();
  const targets = [...new Set(selected)];
  // Limit simultaneous CLI installs and finish each group before its private codes expire.
  for (let offset = 0; offset < targets.length; offset += 8) {
    const prepared = await Promise.all(
      targets.slice(offset, offset + 8).map(async (environmentId) => {
        const request = await manage({
          environmentId,
          input: { action: "prepareDevice", managerId },
        });
        if (request._tag === "Success" && request.value.requestId)
          return { environmentId, requestId: request.value.requestId };
        results.set(
          environmentId,
          request._tag === "Failure"
            ? request.cause
            : request.value.alreadyLinked
              ? "existing"
              : "failed",
        );
        return null;
      }),
    );
    const pending = prepared.filter((entry) => entry !== null);
    if (!pending.length) continue;
    const batch = await manage({
      environmentId: host,
      input: { action: "approveDevices", managerId, requests: pending.map((d) => d.requestId) },
    });
    const approved = new Set(batch._tag === "Success" ? batch.value.approved : []);
    await Promise.all(
      pending.map(async ({ environmentId, requestId }) => {
        if (!approved.has(requestId)) {
          results.set(environmentId, batch._tag === "Failure" ? batch.cause : "failed");
          return;
        }
        const reply = await manage({ environmentId, input: { action: "finishDevice", requestId } });
        results.set(
          environmentId,
          reply._tag === "Failure"
            ? reply.cause
            : reply.value.pending
              ? "failed"
              : reply.value.alreadyLinked
                ? "existing"
                : "enabled",
        );
      }),
    );
  }
  return results;
}

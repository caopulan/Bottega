import {
  AuthOrchestrationReadScope,
  AuthDiagnosticsReadScope,
  sessionGrantsScope,
  isBotExecutionThread,
  type EnvironmentId,
  type AuthSessionState,
  type HostResourcesSnapshot,
  type ResourceTelemetrySnapshot,
} from "@renaissancemind/contracts";
import { projectMonogram } from "@renaissancemind/shared/projectMonogram";
import * as Option from "effect/Option";
import { Atom, AsyncResult } from "effect/reactivity";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import type { EnvironmentPresentation } from "../connection/presentation.ts";
import { connectionErrorText, unifiedConnectionStatus } from "../connection/presentation.ts";
import type { PreparedConnection } from "../connection/model.ts";
import {
  connectionRoutes,
  connectionRouteId,
  connectionRouteKind,
  connectionRouteLabelText,
} from "../connection/routes.ts";
import type { EnvironmentShellState } from "./shell.ts";
import { shellErrorText } from "./shell.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import {
  filterSidebarV2VisibleThreads,
  resolveSidebarRowStatus,
  shouldHighlightThreadStatus,
} from "./sidebarPresentation.ts";
import { appendDeviceSample, type DeviceSample } from "./deviceResources.ts";
export {
  capacity,
  deviceMetrics,
  deviceWindows,
  deviceChart,
  metricPercent,
  deviceStrip,
  type DeviceMetric,
  type DeviceMinutes,
  type DeviceSample,
} from "./deviceResources.ts";

type Query<A> = Atom.Atom<AsyncResult.AsyncResult<A, unknown>>;
type HostQuery<A> = (input: { environmentId: EnvironmentId; input: {} }) => Query<A>;
export const deviceSortLabels = {
  default: msg("Default order"),
  cpu: msg("CPU usage"),
  memory: msg("Available memory"),
  disk: msg("Free disk space"),
  active: msg("Active threads"),
  issues: msg("Connection issues first"),
};
export type DeviceSort = keyof typeof deviceSortLabels;
export const deviceSorts = Object.keys(deviceSortLabels) as DeviceSort[];

export function deviceMonogram(name: string) {
  return /(?:^|[\s_-])([a-z]\d)$/i.exec(name.trim())?.[1]?.toUpperCase() ?? projectMonogram(name);
}

type Resources = {
  readonly history: readonly DeviceSample[];
  readonly status: "waiting" | "unavailable" | "live";
  readonly retiredSample?: number;
};
const empty: Resources = { history: [], status: "waiting" };
const unavailable: Resources = { history: [], status: "unavailable" };

export function createDeviceManager(input: {
  presentations: Atom.Atom<ReadonlyMap<EnvironmentId, EnvironmentPresentation>>;
  shell: (id: EnvironmentId) => Atom.Atom<EnvironmentShellState>;
  session: (id: EnvironmentId) => Query<AuthSessionState>;
  prepared: (id: EnvironmentId) => Atom.Atom<Option.Option<PreparedConnection>>;
  resources: HostQuery<HostResourcesSnapshot>;
  telemetry: HostQuery<ResourceTelemetrySnapshot>;
  threads: Atom.Atom<readonly EnvironmentThreadShell[]>;
  delegated: Atom.Atom<ReadonlySet<string>>;
}) {
  const shellPhase = Atom.family((id: EnvironmentId) =>
    Atom.make((get) => {
      const state = get(input.shell(id));
      return Option.getOrNull(state.error) ?? (state.status === "live" ? null : false);
    }),
  );
  const devices = Atom.make((get) =>
    Array.from(get(input.presentations), ([id, presentation]) => {
      const { entry, connection } = presentation;
      const phase = connection.phase === "connected" && entry.enabled ? get(shellPhase(id)) : false;
      const ready = phase === null;
      return {
        id,
        label: entry.target.label,
        ready,
        enabled: entry.enabled,
        pinned: entry.pinned === true,
        primary: entry.target._tag === "PrimaryConnectionTarget",
        presentation,
        syncError: typeof phase === "string" ? phase : null,
      };
    }),
  ).pipe(Atom.withLabel("device-manager:connections"));
  const grants = Atom.family((id: EnvironmentId) =>
    Atom.make((get) => {
      const result = get(input.session(id));
      const state = result._tag === "Success" ? result.value : null;
      if (!state || !sessionGrantsScope(state, AuthOrchestrationReadScope)) return null;
      return sessionGrantsScope(state, AuthDiagnosticsReadScope) ? "diagnostics" : "resources";
    }),
  );
  const readyIds = Atom.make(
    (get) =>
      new Set(
        get(devices)
          .filter((d) => d.ready)
          .map((d) => d.id),
      ),
  );
  const resources = Atom.family((id: EnvironmentId) =>
    Atom.make((get): Resources => {
      const previous = Option.getOrUndefined(get.self<Resources>());
      // A visible thread can keep the same query alive across a reconnect.
      const retire = (base: Resources): Resources => {
        const retiredSample = previous?.history.at(-1)?.value.sampledAt ?? previous?.retiredSample;
        return retiredSample === undefined ? base : { ...base, retiredSample };
      };
      if (!get(readyIds).has(id)) return retire(empty);
      if (!get(grants(id))) return retire(unavailable);
      const query = input.resources({ environmentId: id, input: {} });
      const data = get(query);
      if (data._tag === "Failure") return retire(unavailable);
      if (data._tag !== "Success") return retire(empty);
      if (data.value.sampledAt === previous?.retiredSample) {
        // A fast reconnect can hit the host's five-second snapshot cache.
        if (!data.waiting) {
          // @effect-diagnostics-next-line globalTimers:off - Bound to this atom's subscription.
          const timer = setTimeout(() => get.refresh(query), 5_000);
          get.addFinalizer(() => clearTimeout(timer));
        }
        return retire(empty);
      }
      const history = appendDeviceSample(previous?.history ?? [], {
        at: data.timestamp,
        value: data.value,
      });
      // @effect-diagnostics-next-line globalDate:off - Compare the local AsyncResult timestamp against its own clock.
      const age = Date.now() - history.at(-1)!.at;
      if (age >= 35_000) return retire(unavailable);
      // @effect-diagnostics-next-line globalTimers:off - Atom lifetime owns this expiry, even when the query stops reporting.
      const timer = setTimeout(() => get.refreshSelf(), 35_000 - age);
      get.addFinalizer(() => clearTimeout(timer));
      return history === previous?.history ? previous : { history, status: "live" };
    }).pipe(Atom.setIdleTTL(0), Atom.withLabel("device-manager:history")),
  );

  const counts = Atom.make((get) => {
    const grouped = new Map<EnvironmentId, { working: number; attention: number }>();
    for (const thread of filterSidebarV2VisibleThreads(
      get(input.threads),
      null,
      get(input.delegated),
    )) {
      if (isBotExecutionThread(thread.id) && thread.pinnedAt === null) continue;
      const status = resolveSidebarRowStatus(thread);
      if (!shouldHighlightThreadStatus(thread, status)) continue;
      const group = grouped.get(thread.environmentId) ?? { working: 0, attention: 0 };
      if (status === "working" || status === "preparing") group.working++;
      else if (
        status === "approval" ||
        status === "input" ||
        status === "request" ||
        status === "limited"
      )
        group.attention++;
      else continue;
      grouped.set(thread.environmentId, group);
    }
    return grouped;
  }).pipe(Atom.withLabel("device-manager:counts"));

  const cards = Atom.make((get) => {
    const threads = get(counts);
    return get(devices).map((device) => {
      const { id, ready, presentation } = device;
      const prepared =
        presentation.connection.phase === "connected"
          ? Option.getOrNull(get(input.prepared(id)))
          : null;
      const route = prepared
        ? connectionRoutes(presentation.entry).find(
            (r) => connectionRouteId(r.target) === connectionRouteId(prepared.target),
          )
        : undefined;
      const metrics = get(resources(id));
      return {
        ...device,
        route,
        ...metrics,
        sample: metrics.history.at(-1)?.value ?? null,
        counts: ready ? (threads.get(id) ?? { working: 0, attention: 0 }) : null,
      };
    });
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel("device-manager:cards"));

  const power = Atom.family((id: EnvironmentId | null) =>
    Atom.make((get) => {
      if (!id || get(grants(id)) !== "diagnostics") return null;
      const data = get(input.telemetry({ environmentId: id, input: {} }));
      if (data._tag !== "Success" || data.value.power.stale) return null;
      const { onBattery, thermalState, locked } = data.value.power;
      const last = Option.getOrNull(
        get.self<Pick<typeof data.value.power, "onBattery" | "thermalState" | "locked"> | null>(),
      );
      return last &&
        last.onBattery === onBattery &&
        last.thermalState === thermalState &&
        last.locked === locked
        ? last
        : { onBattery, thermalState, locked };
    }).pipe(Atom.setIdleTTL(0)),
  );
  return { devices, cards, power };
}
export type Device = Atom.Type<ReturnType<typeof createDeviceManager>["devices"]>[number];
export type DeviceCard = Atom.Type<ReturnType<typeof createDeviceManager>["cards"]>[number];
export type DevicePower = Atom.Type<ReturnType<ReturnType<typeof createDeviceManager>["power"]>>;

export function deviceState(device: Device, m: MFunctionType) {
  const connection = device.presentation.connection;
  const state = unifiedConnectionStatus({
    connection,
    syncing: !device.ready && device.enabled,
    syncError: device.syncError !== null,
    resolve: m,
  });
  if (!device.enabled)
    return { ...state, label: m(msg("Disabled")), tone: "muted" as const, canRetry: false };
  if (device.ready) return { ...state, label: m(msg("Ready", { $context: "device connection" })) };
  return state;
}

export function deviceReason(card: Device, m: MFunctionType) {
  if (!card.enabled) return m(msg("Disabled"));
  if (card.syncError) return shellErrorText(card.syncError, m);
  return connectionErrorText(card.presentation.connection, m) ?? deviceState(card, m).label;
}

export function deviceInfo(card: DeviceCard, m: MFunctionType) {
  const env = card.presentation.serverConfig?.environment;
  const os = env?.platform.os;
  const platform =
    os === "darwin" ? "macOS" : os === "windows" ? "Windows" : os === "linux" ? "Linux" : null;
  const route = card.route
    ? connectionRouteKind(card.route) === "public"
      ? m(msg("Remote link"))
      : connectionRouteLabelText(card.route, m)
    : null;
  return {
    platform,
    route,
    version: env?.serverVersion,
    subtitle: [platform, route].filter(Boolean).join(" · "),
  };
}

export function powerInfo(power: DevicePower, m: MFunctionType) {
  if (!power) return [];
  const tags: string[] = [];
  if (power.onBattery !== "unknown")
    tags.push(power.onBattery === "true" ? m(msg("On battery")) : m(msg("Plugged in")));
  if (power.locked !== "unknown")
    tags.push(power.locked === "true" ? m(msg("Locked")) : m(msg("Unlocked")));
  const thermal = power.thermalState;
  if (thermal !== "unknown")
    tags.push(
      m(
        {
          nominal: msg("Thermal state: normal"),
          fair: msg("Thermal state: fair"),
          serious: msg("Thermal state: serious"),
          critical: msg("Thermal state: critical"),
        }[thermal],
      ),
    );
  return tags;
}

const score = (card: DeviceCard, sort: DeviceSort) => {
  if (sort === "issues") return !card.enabled ? 0 : card.ready ? 1 : 2;
  if (sort === "active") return card.counts ? card.counts.working + card.counts.attention : -1;
  if (sort === "memory") return card.sample?.availableMemoryBytes ?? -1;
  if (sort === "disk") return card.sample?.diskFreeBytes ?? -1;
  if (sort === "cpu") return card.sample?.cpuUtilization ?? -1;
  return 0;
};
export function orderDeviceCards(cards: readonly DeviceCard[], sort: DeviceSort) {
  return sort === "default" ? cards : [...cards].sort((a, b) => score(b, sort) - score(a, sort));
}

export function deviceTotals(cards: readonly DeviceCard[]) {
  const ready = cards.filter((card) => card.ready);
  return {
    ready: ready.length,
    enabled: cards.filter((card) => card.enabled).length,
    working: ready.length ? ready.reduce((n, d) => n + (d.counts?.working ?? 0), 0) : null,
    attention: ready.length ? ready.reduce((n, d) => n + (d.counts?.attention ?? 0), 0) : null,
  };
}

export const deviceMetricLabels = { cpu: msg("CPU"), memory: msg("Memory"), disk: msg("Disk") };
export const deviceText = {
  caption: msg("CPU · last 5 minutes"),
  title: msg("Device manager"),
  manage: msg("Manage devices"),
  working: msg("Working", { $context: "thread status" }),
  attention: msg("Needs attention"),
  settings: msg("Connection settings"),
  disable: msg("Disable"),
  enable: msg("Enable"),
  retry: msg("Retry"),
  pin: msg("Pin", { $context: "verb, pin an environment" }),
  unpin: msg("Unpin", { $context: "verb, unpin an environment" }),
  unavailable: msg("Unavailable"),
  sampling: msg("Sampling…"),
  minimum: msg("Minimum"),
  maximum: msg("Maximum"),
  average: msg("Average"),
  diskNote: msg("Disk space is for the volume containing Bottega data."),
  details: msg("Device details"),
  threads: msg("View threads"),
  sort: msg("Sort devices"),
  close: msg("Close"),
  ready: msg("Ready", { $context: "device connection" }),
  network: msg("Connection diagnostics"),
};
export function deviceCapacityLabel(bytes: number) {
  const gb = bytes / 1024 ** 3;
  if (gb < 1) return Math.round(bytes / 1024 ** 2) + " MB";
  return Number(gb.toFixed(gb < 100 ? 1 : 0)) + " GB";
}
export function disableDeviceMessage(card: Device, m: MFunctionType) {
  return m(
    msg("Disable {device} on this client? You can re-enable it without pairing again.", {
      device: card.label,
    }),
  );
}

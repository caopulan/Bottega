import type { HostResourcesSnapshot } from "@renaissancemind/contracts";

export type DeviceMetric = "cpu" | "memory" | "disk";
export type DeviceSample = {
  readonly at: number;
  readonly value: HostResourcesSnapshot;
};
export const deviceMetrics = ["cpu", "memory", "disk"] as const;
export const deviceWindows = [1, 5] as const;
export type DeviceMinutes = (typeof deviceWindows)[number];

const historyWindow = 300_000;
const gapLimit = 35_000;

// Use client receive times across machines. Remote clocks can drift independently.
export function appendDeviceSample(history: readonly DeviceSample[], sample: DeviceSample) {
  const last = history.at(-1);
  if (last && (last.value.sampledAt === sample.value.sampledAt || sample.at === last.at))
    return history;
  if (!last || last.at > sample.at || sample.at - last.at > gapLimit) return [sample];
  return [...history.filter((item) => item.at >= sample.at - historyWindow).slice(-60), sample];
}

export function capacity(snapshot: HostResourcesSnapshot, kind: "memory" | "disk") {
  const total = kind === "memory" ? snapshot.totalMemoryBytes : snapshot.diskTotalBytes;
  const available = kind === "memory" ? snapshot.availableMemoryBytes : snapshot.diskFreeBytes;
  if (!total || total <= 0 || available == null || available < 0 || available > total) return null;
  const used = total - available;
  return {
    total,
    available,
    used,
    percent: Math.round((used / total) * 100),
    warning: available / total <= 0.1,
  };
}

export function metricPercent(snapshot: HostResourcesSnapshot, kind: DeviceMetric) {
  if (kind === "cpu")
    return snapshot.cpuUtilization === null ? null : Math.round(snapshot.cpuUtilization * 100);
  return capacity(snapshot, kind)?.percent ?? null;
}

export function deviceChart(
  history: readonly DeviceSample[],
  kind: DeviceMetric,
  minutes: DeviceMinutes,
) {
  const end = history.at(-1)?.at ?? 0;
  const duration = minutes * 60_000;
  const available = history.slice(
    history.findLastIndex(({ value }) => metricPercent(value, kind) === null) + 1,
  );
  const points = available.flatMap(({ at, value }) => {
    const percent = metricPercent(value, kind);
    if (at < end - duration || percent === null) return [];
    return [
      {
        x: Math.round(((at - end + duration) / duration) * 1000) / 10,
        y: 100 - percent,
        percent,
        secondsAgo: Math.round((end - at) / 1000),
      },
    ];
  });
  const values = points.map((p) => p.percent);
  const path = points.map(({ x, y }, i) => (i === 0 ? "M" : "L") + x + " " + y).join(" ");
  return {
    points,
    path,
    area: points.length > 1 ? path + " L" + points.at(-1)!.x + " 100 H" + points[0]!.x + " Z" : "",
    stats: values.length
      ? {
          min: Math.min(...values),
          max: Math.max(...values),
          mean: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
        }
      : null,
  };
}

type Tile = { readonly id: string; readonly ready: boolean };
export function deviceStrip<T extends Tile>(
  devices: readonly T[],
  selected: string | null,
  width: number,
  slot: number,
) {
  const slots = Math.max(1, Math.floor(width / slot));
  if (devices.length + 1 <= slots) return { all: true, visible: devices, hidden: [] };
  const all = slots >= 3;
  const priority = (device: T) => (device.id === selected ? 0 : device.ready ? 2 : 1);
  const show = new Set(
    [...devices].sort((a, b) => priority(a) - priority(b)).slice(0, slots - (all ? 2 : 1)),
  );
  return {
    all,
    visible: devices.filter((d) => show.has(d)),
    hidden: devices.filter((d) => !show.has(d)),
  };
}

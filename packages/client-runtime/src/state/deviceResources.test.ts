import { describe, expect, it } from "@effect/vitest";
import {
  appendDeviceSample,
  capacity,
  deviceChart,
  deviceStrip,
  type DeviceSample,
} from "./deviceResources.ts";

const sample = (at: number, cpu: number | null = 0.5): DeviceSample => ({
  at,
  value: {
    sampledAt: at + 60_000,
    cpuUtilization: cpu,
    cpuCount: 8,
    availableMemoryBytes: 2,
    totalMemoryBytes: 8,
    diskFreeBytes: 10,
    diskTotalBytes: 100,
  },
});

describe("device readings", () => {
  it("does not stretch a cold start to fill the graph or count duplicate readings", () => {
    const first = sample(0);
    const history = appendDeviceSample([], first);
    expect(appendDeviceSample(history, { ...first, at: 2500 })).toBe(history);
    expect(deviceChart(history, "cpu", 5)).toMatchObject({ points: [{ x: 100, y: 50 }], area: "" });
    const next = appendDeviceSample(history, sample(15000, 0.25));
    expect(deviceChart(next, "cpu", 1).points).toEqual([
      { x: 75, y: 50, percent: 50, secondsAgo: 15 },
      { x: 100, y: 75, percent: 25, secondsAgo: 0 },
    ]);
    expect(appendDeviceSample(next, sample(65000))).toEqual([sample(65000)]);
  });
  it("bounds five minutes by local delivery time and computes stats on the selected interval", () => {
    let history: readonly DeviceSample[] = [];
    for (let n = 0; n <= 24; n++) history = appendDeviceSample(history, sample(n * 15000, n / 100));
    expect(history).toHaveLength(21);
    expect(deviceChart(history, "cpu", 5).stats).toEqual({ min: 4, max: 24, mean: 14 });
    expect(deviceChart(history, "cpu", 1).stats).toEqual({ min: 20, max: 24, mean: 22 });
    expect(deviceChart([sample(0, 0.5), sample(15000, null)], "cpu", 1).stats).toBeNull();
    expect(
      deviceChart([sample(0, 0.5), sample(15000, null), sample(30000, 0.75)], "cpu", 1).points,
    ).toHaveLength(1);
  });
  it("uses free space consistently, preserving unknown, full and boundary cases", () => {
    const { value } = sample(0);
    expect(capacity(value, "memory")).toMatchObject({
      used: 6,
      available: 2,
      percent: 75,
      warning: false,
    });
    expect(capacity(value, "disk")).toMatchObject({
      used: 90,
      available: 10,
      percent: 90,
      warning: true,
    });
    expect(capacity({ ...value, diskFreeBytes: 0 }, "disk")?.percent).toBe(100);
    expect(capacity({ ...value, diskFreeBytes: null }, "disk")).toBeNull();
    expect(capacity({ ...value, diskTotalBytes: 0 }, "disk")).toBeNull();
  });
});

it("reflows complete device slots after rotation, keeping selection and disconnected hosts visible first", () => {
  const list = ["a", "b", "c", "d", "e"].map((id) => ({ id, ready: id !== "d" }));
  const narrow = deviceStrip(list, "e", 4 * 44 + 43, 44);
  expect(narrow.visible.map((d) => d.id)).toEqual(["d", "e"]);
  expect(narrow.hidden).toEqual(list.slice(0, 3));
  expect(deviceStrip(list, "e", 6 * 44, 44)).toEqual({ all: true, visible: list, hidden: [] });
  expect(deviceStrip(list, null, 50, 25)).toEqual({
    all: false,
    visible: [list[3]],
    hidden: [...list.slice(0, 3), list[4]],
  });
});

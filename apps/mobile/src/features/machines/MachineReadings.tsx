import { useAtomValue } from "@effect/atom-react";
import {
  capacity,
  deviceChart,
  deviceMetrics,
  deviceWindows,
  deviceMetricLabels,
  deviceCapacityLabel as bytes,
  deviceText,
  metricPercent,
  powerInfo,
  type DeviceCard,
  type DeviceMetric,
  type DeviceMinutes,
} from "@renaissancemind/client-runtime/state/device-manager";
import { useGT, useMessages } from "gt-react-native";
import { useId, useState } from "react";
import { Pressable, View } from "react-native";
import { Defs, Line, LinearGradient, Path, Stop, Svg } from "react-native-svg";
import { AppText as Text } from "../../components/ui/AppText";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { cn } from "../../lib/cn";
import { deviceManager } from "../../state/deviceManager";

const ink = { cpu: "#4b82ed", memory: "#9170dd", disk: "#22a68f", warn: "#e28b20" };
type ReadingsProps = { card: DeviceCard; onSelect: (kind: DeviceMetric) => void };

function Spark({
  card,
  kind,
  minutes = 5,
  height = 38,
}: {
  card: DeviceCard;
  kind: DeviceMetric;
  minutes?: DeviceMinutes;
  height?: number;
}) {
  const gradient = useId().replaceAll(":", "");
  const data = deviceChart(card.history, kind, minutes);
  const last = data.points.at(-1);
  const color = ink[kind];
  return (
    <View style={{ height }} accessible={false} pointerEvents="none" className="mx-1">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0.26} />
            <Stop offset="1" stopColor={color} stopOpacity={0.015} />
          </LinearGradient>
        </Defs>
        {[1, 50, 99].map((y) => (
          <Line
            key={y}
            x1={0}
            x2={100}
            y1={y}
            y2={y}
            stroke="#888888"
            strokeOpacity={0.23}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={y === 99 ? undefined : "3 3"}
          />
        ))}
        {data.area ? <Path fill={"url(#" + gradient + ")"} d={data.area} /> : null}
        {data.points.length > 1 ? (
          <Path
            fill="none"
            d={data.path}
            stroke={color}
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </Svg>
      {last ? (
        <View
          className="absolute size-1.5 rounded-full"
          style={{ top: (last.y / 100) * height - 3, right: -3, backgroundColor: color }}
        />
      ) : null}
    </View>
  );
}

function Meter({
  card,
  kind,
  onSelect,
}: {
  card: DeviceCard;
  kind: "memory" | "disk";
  onSelect: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const data = card.sample ? capacity(card.sample, kind) : null;
  return (
    <Pressable
      className="min-h-[44px] justify-center gap-1 active:opacity-70"
      accessibilityRole="button"
      onPress={onSelect}
    >
      <View className="flex-row items-baseline justify-between gap-1">
        <Text className="shrink text-xs text-foreground-muted">{m(deviceMetricLabels[kind])}</Text>
        <Text
          className={cn(
            "text-xs font-t3-semibold tabular-nums",
            data?.warning ? "text-warning-foreground" : "text-foreground",
          )}
        >
          {data ? data.percent + "%" : "–"}
        </Text>
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-subtle">
        {data ? (
          <View
            className="h-full rounded-full"
            style={{
              width: data.percent + "%",
              backgroundColor: data.warning ? ink.warn : ink[kind],
            }}
          />
        ) : null}
      </View>
      {data ? (
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-1">
          <Text className="text-[11px] tabular-nums text-foreground-muted">
            <Text className="font-t3-semibold text-foreground">{bytes(data.used)}</Text> /{" "}
            {bytes(data.total)}
          </Text>
          <Text
            className={cn(
              "text-[11px] tabular-nums",
              data.warning ? "font-t3-semibold text-warning-foreground" : "text-foreground-muted",
            )}
          >
            {gt("{available} available", { available: bytes(data.available) })}
          </Text>
        </View>
      ) : (
        <Text className="text-xs text-foreground-muted">{m(deviceText.unavailable)}</Text>
      )}
    </Pressable>
  );
}

export function MachineReadings({ card, onSelect }: ReadingsProps) {
  const m = useMessages();
  const gt = useGT();
  if (!card.sample) return null;
  const cpu = metricPercent(card.sample, "cpu");
  return (
    <View className="flex-1 justify-center gap-2 px-3 py-2">
      <Pressable
        accessibilityRole="button"
        onPress={() => onSelect("cpu")}
        className="gap-2 active:opacity-70"
      >
        <View className="flex-row flex-wrap items-center justify-between gap-x-1">
          <Text className="text-[11px] text-foreground-muted">
            {m(deviceMetricLabels.cpu)} ·{" "}
            {gt("{count, plural, one {{count} core} other {{count} cores}}", {
              count: card.sample.cpuCount,
            })}
          </Text>
          <Text className="text-lg font-t3-bold tabular-nums text-foreground">
            {cpu === null ? "–" : cpu + "%"}
          </Text>
        </View>
        <Spark card={card} kind="cpu" />
      </Pressable>
      <Meter card={card} kind="memory" onSelect={() => onSelect("memory")} />
      <Meter card={card} kind="disk" onSelect={() => onSelect("disk")} />
    </View>
  );
}

export function MachineDetail({
  card,
  onSelect,
  metric,
}: ReadingsProps & { metric: DeviceMetric }) {
  const m = useMessages();
  const gt = useGT();
  const [minutes, setMinutes] = useState<DeviceMinutes>(5);
  const power = useAtomValue(deviceManager.power(card.id));
  const { stats } = deviceChart(card.history, metric, minutes);
  const sample = card.sample;
  if (!sample) return null;
  const available = metric === "cpu" ? null : capacity(sample, metric);
  const tags = powerInfo(power, m);
  const version = card.presentation.serverConfig?.environment.serverVersion;
  return (
    <View className="gap-4 p-3">
      <View className="flex-row gap-1.5">
        {deviceMetrics.map((kind) => {
          const current = metricPercent(sample, kind);
          const data = kind === "cpu" ? null : capacity(sample, kind);
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              accessibilityState={{ selected: metric === kind }}
              onPress={() => onSelect(kind)}
              className={cn(
                "min-w-0 flex-1 gap-1 rounded-xl border px-2 py-2.5",
                kind === metric ? "border-primary bg-primary/5" : "border-border",
              )}
            >
              <Text className="text-xs font-t3-medium text-foreground">
                {m(deviceMetricLabels[kind])}
              </Text>
              <Text className="font-t3-bold text-xl text-foreground">
                {current === null ? "–" : current + "%"}
              </Text>
              <Text className="text-[11px] text-foreground-muted">
                {kind === "cpu"
                  ? gt("{count, plural, one {{count} core} other {{count} cores}}", {
                      count: sample.cpuCount,
                    })
                  : data
                    ? bytes(data.used) + " / " + bytes(data.total)
                    : m(deviceText.unavailable)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row items-center justify-between gap-3">
        <Text className="shrink font-t3-semibold text-sm text-foreground">
          {m(deviceMetricLabels[metric])}
        </Text>
        <SegmentedControl
          options={deviceWindows.map((n) => ({ value: n, label: gt("{count} min", { count: n }) }))}
          selected={minutes}
          onSelect={setMinutes}
          size="compact"
          className="w-40"
        />
      </View>
      {stats ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-2">
            <View style={{ height: 148 }} className="justify-between">
              {[100, 50, 0].map((v) => (
                <Text key={v} className="text-right text-[11px] text-foreground-muted">
                  {v}%
                </Text>
              ))}
            </View>
            <View className="flex-1">
              <Spark card={card} kind={metric} minutes={minutes} height={140} />
            </View>
          </View>
          <View className="ms-9 flex-row justify-between">
            <Text className="text-[11px] text-foreground-muted">
              {gt("{count} min ago", { count: minutes })}
            </Text>
            <Text className="text-[11px] text-foreground-muted">{gt("Now")}</Text>
          </View>
          <View className="flex-row flex-wrap gap-x-4 gap-y-1">
            <Text className="text-xs text-foreground-muted">
              {m(deviceText.average)} {stats.mean}%
            </Text>
            <Text className="text-xs text-foreground-muted">
              {m(deviceText.minimum)} {stats.min}%
            </Text>
            <Text className="text-xs text-foreground-muted">
              {m(deviceText.maximum)} {stats.max}%
            </Text>
            {available ? (
              <Text
                className={cn(
                  "text-xs",
                  available.warning ? "text-warning-foreground" : "text-foreground-muted",
                )}
              >
                {gt("{available} available", { available: bytes(available.available) })}
              </Text>
            ) : null}
          </View>
        </View>
      ) : (
        <Text className="text-xs text-foreground-muted">{m(deviceText.unavailable)}</Text>
      )}
      <View className="flex-row flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3">
        {version ? <Text className="text-xs text-foreground-muted">Bottega {version}</Text> : null}
        {tags.map((tag) => (
          <Text key={tag} className="text-xs text-foreground-muted">
            {tag}
          </Text>
        ))}
      </View>
    </View>
  );
}

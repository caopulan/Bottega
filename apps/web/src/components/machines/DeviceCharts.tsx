import { useId, useState } from "react";
import { useGT, useMessages } from "gt-react";
import { CpuIcon, MemoryStickIcon, HardDriveIcon } from "lucide-react";
import {
  deviceChart,
  capacity,
  deviceMetricLabels,
  deviceMetrics,
  deviceText,
  deviceWindows,
  metricPercent,
  deviceCapacityLabel as bytes,
  type DeviceCard,
  type DeviceMetric,
  type DeviceMinutes,
} from "@renaissancemind/client-runtime/state/device-manager";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

const metricIcon = { cpu: CpuIcon, memory: MemoryStickIcon, disk: HardDriveIcon };
const inks = {
  cpu: "text-info",
  memory: "text-violet-500",
  disk: "text-teal-600 dark:text-teal-400",
};

type MetricProps = { card: DeviceCard; metric: DeviceMetric; minutes: DeviceMinutes };
function Spark({ card, metric, minutes, large = false }: MetricProps & { large?: boolean }) {
  const gt = useGT();
  const id = useId();
  const { points, path, area } = deviceChart(card.history, metric, minutes);
  const [x, setX] = useState<number | null>(null);
  const hover =
    x === null
      ? null
      : points.reduce(
          (best, p) => (!best || Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best),
          points[0],
        );
  const last = points.at(-1);
  return (
    <span
      className={cn("relative block min-w-0 flex-1", large ? "h-40" : "h-12", inks[metric])}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setX((100 * (e.clientX - rect.left)) / rect.width);
      }}
      onPointerLeave={() => setX(null)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="size-full overflow-visible"
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity=".24" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {(large ? [0, 25, 50, 75, 100] : [0, 50, 100]).map((y) => (
          <line
            key={y}
            x1="0"
            x2="100"
            y1={y}
            y2={y}
            stroke="currentColor"
            className="text-border"
            strokeDasharray={y === 100 ? undefined : "3 3"}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {area ? <path d={area} fill={"url(#" + id + ")"} /> : null}
        {points.length > 1 ? (
          <path
            d={path}
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      {last ? (
        <span
          aria-hidden
          className="pointer-events-none absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-1 ring-card"
          style={{ left: last.x + "%", top: last.y + "%" }}
        />
      ) : null}
      {hover ? (
        <span
          className="pointer-events-none absolute top-0 bottom-0 z-10 border-l border-dashed border-muted-foreground"
          style={{ left: hover.x + "%" }}
        >
          <span
            className={cn(
              "absolute -top-4 rounded bg-foreground px-1.5 py-1 text-2xs whitespace-nowrap text-background",
              hover.x > 50 ? "right-0" : "left-0",
            )}
          >
            {hover.secondsAgo ? gt("{seconds}s ago", { seconds: hover.secondsAgo }) : gt("Now")} ·{" "}
            {hover.percent}%
          </span>
        </span>
      ) : null}
    </span>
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
  const Icon = metricIcon[kind];
  return (
    <button
      type="button"
      className="flex min-w-0 flex-col gap-1.5 rounded text-left text-xs outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={onSelect}
    >
      <span className="flex w-full items-center gap-1.5">
        <Icon className="size-3.5 text-muted-foreground" />
        {m(deviceMetricLabels[kind])}
        <span className={cn("ml-auto font-medium", data?.warning && "text-warning-foreground")}>
          {data ? data.percent + "%" : "–"}
        </span>
      </span>
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/8">
        {data ? (
          <span
            className={cn(
              "block h-full rounded-full bg-current",
              data.warning ? "text-warning" : inks[kind],
            )}
            style={{ width: data.percent + "%" }}
          />
        ) : null}
      </span>
      {data ? (
        <span className="flex flex-col gap-1 text-muted-foreground">
          <span>
            <strong className="text-sm font-semibold text-foreground">{bytes(data.used)}</strong> /{" "}
            {bytes(data.total)}
          </span>
          <span className={cn("text-2xs", data.warning && "font-medium text-warning-foreground")}>
            {gt("{available} available", { available: bytes(data.available) })}
          </span>
        </span>
      ) : (
        m(deviceText.unavailable)
      )}
    </button>
  );
}

export function DeviceReadings({
  card,
  onSelect,
}: {
  card: DeviceCard;
  onSelect: (kind: DeviceMetric) => void;
}) {
  const m = useMessages();
  const gt = useGT();
  const cpu = card.sample ? metricPercent(card.sample, "cpu") : null;
  return (
    <div className="flex flex-1 flex-col justify-center gap-4 px-4 py-4 tabular-nums">
      <button
        type="button"
        onClick={() => onSelect("cpu")}
        className="flex items-center gap-4 rounded text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="flex min-w-18 flex-col gap-1">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <CpuIcon className="size-3.5" />
            {m(deviceMetricLabels.cpu)}
            {card.sample ? (
              <>
                {" "}
                ·{" "}
                {gt("{count, plural, one {{count} core} other {{count} cores}}", {
                  count: card.sample.cpuCount,
                })}
              </>
            ) : null}
          </span>
          <span className="text-3xl leading-none font-semibold tracking-tight">
            {cpu ?? "–"}
            {cpu !== null ? <span className="text-base">%</span> : null}
          </span>
        </span>
        <Spark card={card} metric="cpu" minutes={5} />
      </button>
      <div className="grid grid-cols-2 gap-5">
        <Meter card={card} kind="memory" onSelect={() => onSelect("memory")} />
        <Meter card={card} kind="disk" onSelect={() => onSelect("disk")} />
      </div>
    </div>
  );
}

export function ResourceDetail({
  card,
  metric,
  onSelect,
}: {
  card: DeviceCard;
  metric: DeviceMetric;
  onSelect: (kind: DeviceMetric) => void;
}) {
  const [minutes, setMinutes] = useState<DeviceMinutes>(5);
  const gt = useGT();
  const m = useMessages();
  const { stats } = deviceChart(card.history, metric, minutes);
  const sample = card.sample;
  if (!sample) return null;
  const amount = metric === "cpu" ? null : capacity(sample, metric);
  return (
    <div className="space-y-5 px-4 py-4 text-xs tabular-nums">
      <div className="grid grid-cols-3 gap-2">
        {deviceMetrics.map((kind) => {
          const fraction = metricPercent(sample, kind);
          const Icon = metricIcon[kind];
          const data = kind === "cpu" ? null : capacity(sample, kind);
          return (
            <button
              key={kind}
              type="button"
              className="flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-primary/60 aria-pressed:bg-primary/5"
              aria-pressed={kind === metric}
              onClick={() => onSelect(kind)}
            >
              <span className="flex items-center gap-1.5">
                <Icon className={cn("size-4", inks[kind])} />
                {m(deviceMetricLabels[kind])}
              </span>
              <span className="text-xl font-semibold">
                {fraction === null ? "–" : fraction + "%"}
              </span>
              <span className="text-muted-foreground">
                {kind === "cpu"
                  ? gt("{count, plural, one {{count} core} other {{count} cores}}", {
                      count: sample.cpuCount,
                    })
                  : data
                    ? bytes(data.used) + " / " + bytes(data.total)
                    : m(deviceText.unavailable)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1">
        <span className="mr-auto font-semibold">{m(deviceMetricLabels[metric])}</span>
        {deviceWindows.map((n) => (
          <Button
            key={n}
            size="compact"
            variant={minutes === n ? "secondary" : "ghost-muted"}
            aria-pressed={minutes === n}
            onClick={() => setMinutes(n)}
          >
            {gt("{count} min", { count: n })}
          </Button>
        ))}
      </div>
      {stats ? (
        <>
          <div className="mr-2 flex gap-2">
            <div
              aria-hidden="true"
              className="flex h-40 flex-col justify-between text-right text-2xs leading-none text-muted-foreground"
            >
              {[100, 75, 50, 25, 0].map((t) => (
                <span key={t}>{t}%</span>
              ))}
            </div>
            <Spark card={card} metric={metric} minutes={minutes} large />
          </div>
          <div className="ml-10 flex justify-between text-muted-foreground">
            <span>{gt("{count} min ago", { count: minutes })}</span>
            {gt("Now")}
          </div>
          <div className="flex flex-wrap gap-4 text-muted-foreground">
            <span>
              {m(deviceText.average)} {stats.mean}%
            </span>
            <span>
              {m(deviceText.minimum)} {stats.min}%
            </span>
            <span>
              {m(deviceText.maximum)} {stats.max}%
            </span>
            {amount ? (
              <span className={amount.warning ? "text-warning-foreground" : undefined}>
                {gt("{available} available", { available: bytes(amount.available) })}
              </span>
            ) : null}
          </div>
        </>
      ) : (
        <p>{m(deviceText.unavailable)}</p>
      )}
    </div>
  );
}

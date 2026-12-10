import styles from "./context/context.module.css";
import type { ContextTurn, ScopedThreadRef } from "@renaissancemind/contracts";
import { useEffect, useRef, useState } from "react";
import { T, useGT, useLocale } from "gt-react";
import { Gauge, ListTree, ChevronLeft, ChevronRight } from "lucide-react";
import { useRightPanelStore, type ContextTabView } from "../../rightPanelStore";
import { useEnvironmentQuery } from "../../state/query";
import { useContextTimeline } from "./context/useContextTimeline";
import { contextQuery, ContextBrowserCard, type BrowserFocus } from "./context/ContextBrowserCard";
import {
  bandsOf,
  categories,
  categoryTotals,
  color,
  categoryOf,
  noop,
  requestOf,
  viewsFor,
} from "./context/presentation";
import { aggregateByTurn, type SurfaceNode } from "./context/upstream/charts.js";
import "./context/upstream/timelineChart.css";
import "./context/upstream/timelineMilestone.css";
import "./context/upstream/requestDetail.css";
import "./context/upstream/stackedBar.css";
import "./context/upstream/detailSections.css";
interface BrowserProps {
  view?: ContextTabView | undefined;
  progress: string;
  threadRef: ScopedThreadRef;
  current: {
    instance: string | null;
    owner: string;
    used: number | null;
    max: number | null;
    total: string;
    switchNotice: string | null;
  };
}
const NO_PAGES: readonly number[] = [];
export function ContextHistoryBrowser(props: BrowserProps) {
  const gt = useGT(),
    locale = useLocale();
  const { t, Chart, Overview, Detail, Bar, Legend } = viewsFor(locale);
  const { pages, compare, runId } = props.view ?? { pages: NO_PAGES, compare: false, runId: null };
  const change = (v: ContextTabView) =>
    useRightPanelStore.getState().setContextTabView(props.threadRef, v);
  const before = pages.at(-1);
  const query = useContextTimeline(props.threadRef, props.progress, pages);
  const data = query.data;
  const pinnedStep = props.view?.step;
  const [hover, setHover] = useState<number | null>(null),
    [hoverTurn, setHoverTurn] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- Cancel the pending pointer preview when the sidebar closes.
  useEffect(() => () => clearTimeout(timer.current), []);
  const [gran, setGran] = useState<"step" | "turn">("step"),
    [mode, setMode] = useState<"total" | "delta">("total");
  const [dna, setDna] = useState(false),
    [adaptive, setAdaptive] = useState(false),
    [overview, setOverview] = useState(false);
  const [metric, setMetric] = useState<"cache" | "duration">("duration"),
    [cat, setCat] = useState<string | null>(null);
  const [focus, setFocus] = useState<BrowserFocus | null>(null);
  const browserRef = useRef<HTMLDivElement>(null);
  const series = (data?.turns ?? [])
    .toReversed()
    .flatMap((turn) => (turn.timeline?.points ?? []).map((point) => ({ turn, point })))
    .map(({ turn, point }, i) => ({ turn, point, req: requestOf(turn, point, i + 1) }));
  const all = series.map((s) => s.req);
  const display = (gran === "turn" ? aggregateByTurn(all) : all).map((r) => {
    if (gran !== "turn" && r.step !== undefined) return r;
    const turn = data?.turns.find((s) => s.ordinal === r.turn);
    const elapsed = Date.parse(turn?.completedAt ?? "") - Date.parse(turn?.startedAt ?? "");
    return Number.isFinite(elapsed) && elapsed > 0 ? { ...r, activeMs: elapsed } : r;
  });
  const pinnedItem = series.findLast(
    (s) =>
      s.turn.id === runId && (gran === "turn" || pinnedStep == null || s.point.step === pinnedStep),
  );
  const pinnedSeq = pinnedItem?.req.seq ?? null;
  const activeSeq = hover ?? pinnedSeq ?? display.at(-1)?.seq;
  const active = series.find((s) => s.req.seq === activeSeq);
  const turn = active?.turn ?? data?.turns.find((r) => r.id === runId) ?? data?.turns[0];
  const step = active?.point.step ?? undefined;
  const revisionFor = (r: ContextTurn) => (data?.turns[0]?.id === r.id ? props.progress : r.id);
  const details = useEnvironmentQuery(
    turn
      ? contextQuery(props.threadRef, turn.id, revisionFor(turn), {
          view: "events",
          mode: step === undefined ? "activity" : "input",
          ...(step ? { step } : {}),
          ...(mode === "delta" && step ? { added: gran } : {}),
        })
      : null,
  );
  const detail = details.data?.view === "events" ? details.data : null;
  const entries = [detail?.brief?.user, detail?.brief?.input, detail?.brief?.response];
  function node(index: number): SurfaceNode | undefined {
    const row = entries[index];
    if (!row) return;
    return {
      seq: index,
      cat: categoryOf(row.kind, row.skill),
      text: row.preview || row.title,
      ...(row.kind === "result" ? { tool: row.title } : {}),
      ...(row.kind === "call" ? { calls: [row.title] } : {}),
    };
  }
  function hoverSeq(value: number | null) {
    clearTimeout(timer.current);
    if (value === null) {
      setHover(null);
      return;
    }
    timer.current = setTimeout(() => setHover(value), 120);
  }
  function pin(value: number | null) {
    clearTimeout(timer.current);
    setHover(null);
    setFocus(null);
    const selected = series.find((s) => s.req.seq === value);

    change({
      runId: selected?.turn.id ?? null,
      step: selected?.point.step ?? null,
      pages,
      compare,
    });
  }
  function reveal(value: BrowserFocus, id = activeSeq) {
    if (id !== undefined) pin(id);
    setFocus(value);
    browserRef.current?.scrollIntoView({ block: "nearest" });
  }
  const prev =
    data?.turns[(data?.turns.findIndex((r) => r.id === turn?.id) ?? -1) + 1] ?? data?.earlier;
  function go(nextPages: readonly number[], selected: ContextTurn | null = null) {
    hoverSeq(null);
    setFocus(null);
    change({ pages: nextPages, runId: selected?.id ?? null, compare });
  }
  const shownMetric =
    metric === "duration" && !display.some((r) => r.activeMs !== undefined)
      ? ("cache" as const)
      : metric;
  const timelineProps = {
    requests: display,
    events: series
      .filter((s) => s.point.compaction)
      .map((s) => ({
        seq: s.req.seq,
        time: s.req.time,
        turn: s.turn.ordinal,
        kind: "compaction" as const,
        ...(s.req.step ? { step: s.req.step } : {}),
      })),
    selectedSeq: pinnedSeq,
    hoveredSeq: hover,
    activeTurn: hoverTurn,
    granularity: gran,
    mode,
    hoverCat: cat,
    metric: shownMetric,
    onSelect: pin,
    onHover: hoverSeq,
    onHoverTurn: setHoverTurn,
    onPickTurn: (n: number) => pin(series.findLast((s) => s.turn.ordinal === n)?.req.seq ?? null),
  };
  const req = display.find((r) => r.seq === activeSeq);
  const viewToggle = (key: string, on: boolean, fn: () => void) => (
    <button type="button" className={styles["ctx-toggle"]} aria-pressed={on} onClick={fn}>
      {t(key)}
    </button>
  );
  if (query.error) return <p role="alert">{query.error}</p>;
  if (!data)
    return (
      <p>
        <T>Loading…</T>
      </p>
    );
  if (!turn)
    return (
      <p>
        <T>No saved content to measure yet.</T>
      </p>
    );
  const latest = data.turns[0];
  const live = latest?.instanceId === props.current.instance ? latest.timeline?.live : undefined;
  const observed = categoryTotals(live ?? {});
  const parts = categories.map((key) => ({ key, color: color(key), value: observed[key] }));
  const measured = parts.reduce((n, p) => n + p.value, 0);
  const used = props.current.used ?? measured;
  const unattributed = used - Math.min(used, measured);
  const occupancy = [
    ...parts.map((p) => ({
      ...p,
      raw: p.value,
      value: measured > used ? (p.value * used) / measured : p.value,
    })),
    ...(unattributed > 0
      ? [
          {
            key: "unattributed",
            value: unattributed,
            color: "var(--muted-foreground)",
            label: gt("Unattributed"),
          },
        ]
      : []),
  ];
  const turnsEnd = data.turns.at(-1)?.ordinal ?? turn.ordinal;
  const opener = node(0),
    input = node(1),
    response = node(2);
  return (
    <>
      {live && (
        <section className={styles["ctx-card"]}>
          <header className={styles["ctx-card-head"]}>
            <h3>
              <Gauge />
              {t("overview.title")}
            </h3>
            <span>{props.current.owner}</span>
          </header>
          <div className={styles["ctx-current"]}>
            <b>{props.current.total}</b>
            {props.current.max && props.current.used !== null ? (
              <span>
                {gt("{used}% used", {
                  used: Math.round((props.current.used / props.current.max) * 100),
                })}
              </span>
            ) : null}
          </div>
          <Bar
            parts={occupancy}
            height={14}
            {...(props.current.max ? { max: props.current.max } : {})}
            tip={false}
          />
          <Legend parts={occupancy} hoverKey={cat} onHoverKey={setCat} />
          {props.current.switchNotice && <p>{props.current.switchNotice}</p>}
        </section>
      )}
      {series.length > 0 && (
        <section className={styles["ctx-card"]} aria-label={t("timeline.title")}>
          <header className={styles["ctx-card-head"]}>
            <h3>
              <ListTree />
              {t("timeline.title")}
            </h3>
            <div className={styles["ctx-switch"]}>
              {viewToggle("timeline.dna", dna, () => {
                setDna(!dna);
                setOverview(false);
              })}
              {viewToggle("timeline.adaptive", adaptive, () => {
                setAdaptive(!adaptive);
                setOverview(false);
              })}
              {viewToggle("timeline.overview", overview, () => {
                setOverview(!overview);
                setDna(false);
                setAdaptive(false);
              })}
            </div>
            <div className={styles["ctx-switch"]}>
              {display.some((r) => r.activeMs !== undefined) &&
                viewToggle("timeline.duration", shownMetric === "duration", () =>
                  setMetric("duration"),
                )}
              {display.some((r) => r.cacheRead !== undefined) &&
                viewToggle("timeline.cache", shownMetric === "cache", () => setMetric("cache"))}
            </div>
            <div className={styles["ctx-switch"]}>
              {viewToggle("gran.step", gran === "step", () => setGran("step"))}
              {viewToggle("gran.turn", gran === "turn", () => setGran("turn"))}
            </div>
            <div className={styles["ctx-switch"]}>
              {viewToggle("gran.total", mode === "total", () => setMode("total"))}
              {viewToggle("gran.delta", mode === "delta", () => {
                setMode("delta");
                if (!overview) setAdaptive(true);
              })}
            </div>
          </header>
          {overview ? (
            <Overview {...timelineProps} onPickCat={(category, id) => reveal({ category }, id)} />
          ) : (
            <Chart
              {...timelineProps}
              focusSeq={null}
              focusTurn={null}
              onFocusSeqHandled={noop}
              onFocusTurnHandled={noop}
              adaptive={adaptive}
              dnaAt={
                dna
                  ? (id) => {
                      const s = series.find((v) => v.req.seq === id);
                      return s ? bandsOf(s.turn, s.req) : [];
                    }
                  : null
              }
              onPickBand={(id, b) => reveal({ category: b.cat, key: b.key }, id)}
            />
          )}
          {req && active && (
            <div>
              <Detail
                request={req}
                {...(mode === "delta" ? { prev: display[display.indexOf(req) - 1] ?? null } : {})}
                hoverKey={cat}
                onHoverKey={setCat}
                stepsOf={() => turn.timeline?.points.at(-1)?.step ?? 1}
                brief={{
                  ...(opener ? { opener } : {}),
                  inputs: input ? [input] : [],
                  ...(response ? { response } : {}),
                }}
                onLocate={(n) => {
                  const row = entries[n.seq];
                  if (row) reveal({ category: categoryOf(row.kind, row.skill), row });
                }}
              />
            </div>
          )}
        </section>
      )}
      <div ref={browserRef}>
        <ContextBrowserCard
          key={turn.id + ":" + step}
          threadRef={props.threadRef}
          turn={turn}
          revision={revisionFor(turn)}
          step={step}
          delta={mode === "delta" ? gran : false}
          detail={detail}
          focus={focus}
          turns={data.turns}
          following={runId === null && hover === null}
          followLatest={() => pin(null)}
          selectedStep={(id, s) => {
            const target = series.findLast(
              (v) => v.turn.id === id && (s === null || v.point.step === s),
            );
            if (target) {
              pin(target.req.seq);
              if (s !== null) setGran("step");
            } else change({ pages, runId: id, compare });
          }}
        />
      </div>
      <footer className={styles["ctx-navigation"]}>
        {(before || data.earlier) && (
          <>
            <button
              aria-label={gt("Earlier turns")}
              disabled={!data.earlier}
              onClick={() =>
                data.earlier && !pages.includes(turnsEnd) && go([...pages, turnsEnd], data.earlier)
              }
            >
              <ChevronLeft />
              {gt("Earlier turns")}
            </button>
            <button
              aria-label={gt("Newer turns")}
              disabled={!before}
              onClick={() => go(pages.slice(0, -1))}
            >
              <ChevronRight />
              {gt("Newer turns")}
            </button>
          </>
        )}
        {prev && (
          <button
            aria-pressed={compare}
            onClick={() => change({ runId: turn.id, step: step ?? null, pages, compare: !compare })}
          >
            {gt("Compare previous turn")}
          </button>
        )}
      </footer>
      {compare && prev && (
        <ContextBrowserCard
          key={prev.id}
          threadRef={props.threadRef}
          turn={prev}
          revision={revisionFor(prev)}
          delta={false}
          detail={null}
          focus={null}
          turns={[prev]}
        />
      )}
    </>
  );
}

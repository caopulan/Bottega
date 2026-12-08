import type { ContextKind, ContextTimelinePoint, ContextTurn } from "@renaissancemind/contracts";
import * as charts from "./upstream/charts.js";
import messages from "./upstream/messages.json";
import additionalLocales from "./additionalLocales.json";
export type { Category } from "./upstream/charts.js";
export const categories = [
  "system",
  "tools",
  "user",
  "inject",
  "skill",
  "assistant",
  "tool",
] as const;
export const categoryKinds = {
  system: ["system"],
  tools: ["schemas"],
  user: ["user", "attachment"],
  inject: ["instructions", "reference", "handoff", "compaction"],
  skill: [],
  assistant: ["assistant", "reasoning", "call"],
  tool: ["result"],
} satisfies Record<charts.Category, ContextKind[]>;
export function categoryOf(kind: ContextKind, skill?: boolean): charts.Category {
  if (skill) return "skill";
  return (
    categories.find((c) => (categoryKinds[c] as readonly ContextKind[]).includes(kind)) ?? "inject"
  );
}
const hues = {
  system: "indigo",
  tools: "amber",
  user: "green",
  inject: "purple",
  skill: "orange",
  assistant: "blue",
  tool: "teal",
};
export function color(cat: charts.Category) {
  return `var(--color-${hues[cat]}-500)`;
}
export function categoryTotals(tokens: Readonly<Record<string, number>>) {
  const totals = {
    system: 0,
    tools: 0,
    user: 0,
    inject: 0,
    skill: tokens.skill ?? 0,
    assistant: 0,
    tool: 0,
  };
  for (const cat of categories)
    for (const kind of categoryKinds[cat]) totals[cat] += tokens[kind] ?? 0;
  return totals;
}
export function requestOf(
  turn: ContextTurn,
  point: ContextTimelinePoint,
  seq: number,
): charts.Request {
  const totals = categoryTotals(point.tokens);
  return {
    ...totals,
    turn: turn.ordinal,
    seq,
    time:
      point.time ??
      (point.step === null ? Date.parse(turn.completedAt ?? turn.startedAt ?? "") : NaN),
    total: Object.values(totals).reduce((a, b) => a + b, 0),
    ...(point.step === null ? {} : { step: point.step }),
    ...(point.input === null ? {} : { prompt: point.input }),
    ...(point.output === null ? {} : { output: point.output }),
    ...(point.cache === null ? {} : { cacheRead: point.cache }),
  };
}
export function bandsOf(turn: ContextTurn, req: charts.Request) {
  const bands: charts.Band[] = [];
  let off = 0;
  for (const cat of categories) {
    let remaining = req[cat];
    for (const b of turn.timeline?.bands ?? []) {
      if (
        categoryOf(b.kind, b.skill) !== cat ||
        b.start > (req.step ?? 0) ||
        (b.end !== null && b.end <= (req.step ?? 0))
      )
        continue;
      bands.push({
        key: b.key,
        cat,
        tokens: b.tokens,
        off,
        color: color(cat),
        node: { seq: bands.length, cat },
      });
      remaining -= b.tokens;
      off += b.tokens;
    }
    if (remaining > 0) {
      bands.push({ key: cat, cat, tokens: remaining, off, color: color(cat) });
      off += remaining;
    }
  }
  return bands;
}
const locales: Record<string, Record<string, string>> = { ...messages, ...additionalLocales };
export const noop = () => {};
function makeViews(locale: string) {
  const dict: Record<string, string> = locales[locale.split("-")[0] ?? "en"] ?? messages.en;
  const t: charts.Translate = (key, values = {}) => {
    if (
      key === "tip.turn1" ||
      (values.s === 0 && ["browser.stepAt", "detail.step", "tip.step"].includes(key))
    )
      return (dict["gran.turn"] ?? "Turn") + " " + values.t;
    return (dict[key] ?? locales.en?.[key] ?? key).replace(
      /\{(\w+)\}/g,
      (match: string, k: string) => String(values[k] ?? match),
    );
  };
  const kit = {
    t,
    fmt: charts.fmt,
    fmtTime: charts.fmtTime,
    fmtDuration: charts.fmtDuration,
    fmtShare: charts.fmtShare,
    catLabel: (key: string) => t("cat." + key),
    eventAt: () => null,
    eventLabel: () => t("timeline.ms.compaction"),
    useLocaleTick: noop,
  };
  const Bar = charts.makeStackedBar(kit),
    Legend = charts.makeLegend(kit);
  return {
    t,
    Chart: charts.makeTimelineChart(kit),
    Overview: charts.makeTimelineOverview(kit),
    Detail: charts.makeRequestDetail(kit, Bar, Legend),
    Bar,
    Legend,
  };
}
const viewsByLocale = new Map<string, ReturnType<typeof makeViews>>();
export function viewsFor(locale: string) {
  const cached = viewsByLocale.get(locale);
  if (cached) return cached;
  const views = makeViews(locale);
  viewsByLocale.set(locale, views);
  return views;
}

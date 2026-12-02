import type { ComponentType } from "react";
export type Category = "system" | "tools" | "user" | "inject" | "skill" | "assistant" | "tool";
export interface Request extends Record<Category, number> {
  seq: number;
  turn: number;
  step?: number;
  stepCount?: number;
  time: number;
  total: number;
  prompt?: number;
  output?: number;
  cacheRead?: number;
  activeMs?: number;
}
export interface SurfaceNode {
  seq: number;
  cat: Category;
  text?: string;
  tool?: string;
  calls?: string[];
  form?: string;
}
export interface Band {
  key: string;
  cat: Category;
  tokens: number;
  off: number;
  color: string;
  node?: SurfaceNode;
}
export type Translate = (key: string, params?: Record<string, string | number>) => string;
interface ViewKit {
  t: Translate;
  fmt: typeof fmt;
  fmtDuration: typeof fmtDuration;
  fmtTime: typeof fmtTime;
  fmtShare: typeof fmtShare;
  catLabel: (cat: string) => string;
  eventAt: () => null;
  eventLabel: () => string;
  useLocaleTick: () => void;
}
interface TimelineProps {
  requests: Request[];
  events: Array<{ seq: number; turn: number; step?: number; time: number; kind: "compaction" }>;
  selectedSeq: number | null;
  hoveredSeq: number | null;
  activeTurn: number | null;
  granularity: "step" | "turn";
  mode: "total" | "delta";
  hoverCat: string | null;
  metric: "cache" | "duration";
  onSelect: (seq: number | null) => void;
  onHover: (seq: number | null) => void;
  onHoverTurn: (turn: number | null) => void;
  onPickTurn: (turn: number) => void;
}
export function makeTimelineChart(kit: ViewKit): ComponentType<
  TimelineProps & {
    focusTurn: number | null;
    focusSeq: number | null;
    onFocusTurnHandled: () => void;
    onFocusSeqHandled: () => void;
    adaptive: boolean;
    dnaAt: ((seq: number) => Band[]) | null;
    onPickBand: (seq: number, band: Band) => void;
  }
>;
export function makeTimelineOverview(
  kit: ViewKit,
): ComponentType<TimelineProps & { onPickCat: (category: Category, seq: number) => void }>;
export function fmt(n: number): string;
export function fmtShare(n: number, total: number): string;
export function fmtTime(n: number): string;
export function fmtDuration(n: number): string;
export function aggregateByTurn(requests: Request[]): Request[];
interface Part {
  key: string;
  color: string;
  value: number;
  label?: string;
  raw?: number;
}
export function makeStackedBar(kit: ViewKit): ComponentType<{
  parts: Part[];
  height: number;
  max?: number;
  hoverKey?: string | null;
  tip?: boolean;
}>;
export function makeLegend(kit: ViewKit): ComponentType<{
  parts: Part[];
  hoverKey?: string | null;
  onHoverKey?: (key: string | null) => void;
}>;
export function makeRequestDetail(
  kit: ViewKit,
  bar: ReturnType<typeof makeStackedBar>,
  legend: ReturnType<typeof makeLegend>,
): ComponentType<{
  request: Request;
  prev?: Request | null;
  hoverKey: string | null;
  onHoverKey: (key: string | null) => void;
  stepsOf: () => number;
  brief?: { opener?: SurfaceNode; inputs: SurfaceNode[]; response?: SurfaceNode };
  onLocate: (node: SurfaceNode, response: boolean) => void;
}>;
export const ToolCallCard: ComponentType<{ name: string; argsRaw: string; arrow?: string }>;
export const ToolSchema: ComponentType<{
  schema: unknown;
  labels: { desc: string; title: string; empty: string; show: string; hide: string };
}>;

import type { ContextEntry, ContextReport, ContextTurn } from "@renaissancemind/contracts";
import { estimateTextTokens } from "@renaissancemind/provider-core/server/handoffBudget";

export interface TraceBlock {
  readonly key: string;
  readonly kind: ContextEntry["kind"];
  readonly source: ContextEntry["source"];
  readonly title: string;
  readonly callKey?: string;
  readonly text: string | null;
  readonly estimatedTokens?: number | null;
  readonly step: number;
  readonly carried?: boolean;
  readonly phase: ContextEntry["phase"];
}
export interface TurnTrace {
  readonly blocks: TraceBlock[];
  readonly reports: ContextReport[];
  partial: boolean;
  submittedPrompt?: string;
}
const summaries = new WeakMap<TraceBlock, ContextEntry>();
export function traceEntry(block: TraceBlock): ContextEntry {
  const cached = summaries.get(block);
  if (cached) return cached;
  const summary: ContextEntry = {
    key: block.key,
    kind: block.kind,
    ...(block.kind === "instructions" && block.title === "skill" ? { skill: true } : {}),
    source: block.source,
    title: block.title.slice(0, 160),
    preview: block.text?.trim().slice(0, 160) ?? "",
    estimatedTokens:
      block.estimatedTokens === undefined
        ? block.text === null
          ? null
          : estimateTextTokens(block.text)
        : block.estimatedTokens,
    expandable: Boolean(block.text),
    ...(block.callKey ? { callKey: block.callKey } : {}),
    step: block.step,
    carried: block.carried ?? false,
    phase: block.phase,
  };
  summaries.set(block, summary);
  return summary;
}

// A response becomes input to the following request. A compaction drops the prefix there too.
export function contextTimeline(trace: TurnTrace): NonNullable<ContextTurn["timeline"]> {
  const reports = trace.reports.slice(-256);
  const knownSteps = reports.length > 0;
  type Band = NonNullable<ContextTurn["timeline"]>["bands"][number];
  type Kind = ContextEntry["kind"] | "skill";
  const bands: Band[] = [];
  const compactions = new Set<number>();
  const changes = new Map<number, Map<Kind, number>>();
  function add(step: number, kind: Kind, n: number) {
    const bucket = changes.get(step) ?? new Map<Kind, number>();
    bucket.set(kind, (bucket.get(kind) ?? 0) + n);
    changes.set(step, bucket);
  }
  let end: number | null = null;
  for (let i = trace.blocks.length - 1; i >= 0; i--) {
    const block = trace.blocks[i]!;
    const start = !knownSteps || block.carried ? 0 : block.step + Number(block.phase !== "input");
    const row = traceEntry(block);
    const kind = row.skill ? "skill" : row.kind;
    if (row.estimatedTokens && (end === null || start < end)) {
      add(start, kind, row.estimatedTokens);
      if (end !== null) add(end, kind, -row.estimatedTokens);
      bands.push({
        key: row.key,
        kind: row.kind,
        ...(row.skill ? { skill: true } : {}),
        tokens: row.estimatedTokens,
        start,
        end,
      });
    }
    if (block.kind === "compaction") {
      if (!block.carried) compactions.add(block.step);
      if (knownSteps) end = block.step + 1;
    }
  }
  bands.reverse();
  const ordered = [...changes].sort(([a], [b]) => a - b);
  const tokens: Partial<Record<Kind, number>> = {};
  let next = 0;
  function advance(cutoff: number) {
    while (next < ordered.length) {
      const [step, delta] = ordered[next]!;
      if (step > cutoff) break;
      for (const [kind, n] of delta) tokens[kind] = (tokens[kind] ?? 0) + n;
      next++;
    }
  }
  const points = (knownSteps ? reports : [null]).map((report) => {
    advance(report?.step ?? 0);
    return {
      step: report?.step ?? null,
      time: report?.time ?? null,
      input: report?.inputTokens ?? null,
      output: report?.outputTokens ?? null,
      cache: report?.cachedTokens ?? null,
      compaction: compactions.has(report?.step ?? 1),
      tokens: { ...tokens },
    };
  });
  advance(Infinity);
  // Small bands beyond this budget remain in the category totals and appear as a single strip.
  const largest =
    bands.length > 128
      ? new Set(bands.toSorted((a, b) => b.tokens - a.tokens).slice(0, 128))
      : null;
  return {
    points,
    live: tokens,
    bands: largest ? bands.filter((b) => largest.has(b)) : bands,
    partial: trace.partial || trace.reports.length > reports.length,
  };
}

import type { ContextEntry, ContextReport } from "@t3tools/contracts";
import { estimateTextTokens } from "@t3tools/provider-core/server/handoffBudget";

export interface TraceBlock {
  readonly key: string;
  readonly kind: ContextEntry["kind"];
  readonly source: ContextEntry["source"];
  readonly title: string;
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
    step: block.step,
    carried: block.carried ?? false,
    phase: block.phase,
  };
  summaries.set(block, summary);
  return summary;
}

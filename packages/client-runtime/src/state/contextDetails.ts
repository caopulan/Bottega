import type {
  ContextKind,
  OrchestrationV2ContextSources,
  ServerProvider,
  ProviderInstanceId,
} from "@renaissancemind/contracts";
import { contextSessionRecords } from "@renaissancemind/shared/orchestrationV2Timeline";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import {
  deriveLatestContextWindowSnapshot,
  latestProviderTurnTokenUsage,
} from "./contextWindow.ts";
import type { ThreadStructure } from "./models.ts";
import { resolveProviderInstanceDisplayName } from "./providerInstanceDisplay.ts";

export function activeThreadContext(
  projection: ThreadStructure | null,
  entries = projection?.visibleTurnItems ?? [],
) {
  const thread = projection?.providerThreads.find(
    (row) => row.id === projection.thread.activeProviderThreadId,
  );
  const records = thread && projection ? contextSessionRecords(projection, thread) : null;
  const forkSource =
    !thread || thread.providerInstanceId === projection?.thread.modelSelection.instanceId
      ? projection
      : null;
  const liveUsage = latestProviderTurnTokenUsage(records?.turns ?? [], forkSource, thread);
  const compactions = entries.filter(
    ({ item }) => item.type === "compaction" && records?.includesItem(item),
  );
  const usage = deriveLatestContextWindowSnapshot(compactions, liveUsage, thread);
  const lastRun = records?.runs.at(-1);
  const instanceId =
    thread?.providerInstanceId ?? projection?.thread.modelSelection.instanceId ?? null;
  const model =
    (lastRun?.activeAttemptId == null
      ? undefined
      : records?.turns.findLast((turn) => turn.runAttemptId === lastRun.activeAttemptId)?.model) ??
    lastRun?.modelSelection.model ??
    (instanceId === projection?.thread.modelSelection.instanceId
      ? projection?.thread.modelSelection.model
      : null);
  // Refresh open inspectors at conversation boundaries without re-reading tool output on every token.
  const revision = JSON.stringify([
    thread?.nativeThreadRef?.nativeId,
    lastRun?.id,
    lastRun?.status,
    compactions.findLast(({ item }) => item.status === "completed")?.item.id,
  ]);
  const lastEvent = entries.findLast(
    ({ item }) => item.type !== "assistant_message" && item.status === "completed",
  )?.item;
  const traceRevision = JSON.stringify([revision, liveUsage?.updatedAt, lastEvent?.id]);
  return { thread, instanceId, model, usage, liveUsage, revision, traceRevision };
}

const sourceLabels = {
  user: msg("User messages"),
  assistant: msg("Agent messages and plans"),
  tools: msg("Tool calls and results"),
  files: msg("File changes"),
  reasoning: msg("Reasoning summaries"),
  attachments: msg("Attachments"),
  references: msg("Referenced content"),
  handoff: msg("Imported history"),
  compaction: msg("Compaction summary"),
} satisfies Record<OrchestrationV2ContextSources["sources"][number]["kind"], string>;

export function contextTokenRows(
  usage: ReturnType<typeof activeThreadContext>["usage"],
  locale: string,
  m: MFunctionType = mFallback,
) {
  const lastSample =
    usage?.lastUsedTokens != null ||
    usage?.lastInputTokens != null ||
    usage?.lastOutputTokens != null;
  const input = lastSample ? usage?.lastInputTokens : usage?.inputTokens;
  const output = lastSample ? usage?.lastOutputTokens : usage?.outputTokens;
  const number = new Intl.NumberFormat(locale);
  return [
    { label: msg("Input tokens"), value: input, subset: false },
    {
      label: input == null ? msg("Cached input tokens") : msg("Of which cached"),
      value: lastSample ? usage?.lastCachedInputTokens : usage?.cachedInputTokens,
      subset: input != null,
    },
    { label: msg("Output tokens"), value: output, subset: false },
    {
      label: output == null ? msg("Reasoning tokens") : msg("Of which reasoning"),
      value: lastSample ? usage?.lastReasoningOutputTokens : usage?.reasoningOutputTokens,
      subset: output != null,
    },
  ].flatMap((row) =>
    row.value == null
      ? []
      : [{ label: m(row.label), value: number.format(row.value), subset: row.subset }],
  );
}

export function presentContextDetails(
  context: ReturnType<typeof activeThreadContext>,
  providers: ReadonlyArray<ServerProvider>,
  nextProvider: ProviderInstanceId | null,
  saved: OrchestrationV2ContextSources | null,
  locale: string,
  m: MFunctionType = mFallback,
) {
  function providerName(id: ProviderInstanceId) {
    const provider = providers.find((entry) => entry.instanceId === id);
    return provider ? resolveProviderInstanceDisplayName(provider) : id;
  }
  const usage = context.usage;
  const number = new Intl.NumberFormat(locale);
  const usageRows = contextTokenRows(usage, locale, m);
  const sources = saved?.providerThreadId === context.thread?.id ? saved : null;
  const handoff = sources?.lastHandoff;
  return {
    owner: [context.instanceId === null ? null : providerName(context.instanceId), context.model]
      .filter(Boolean)
      .join(" · "),
    total:
      usage === null
        ? m(msg("Usage not reported"))
        : usage.maxTokens != null && usage.maxTokens > 0
          ? m(
              msg("{used} of {max} tokens", {
                used: number.format(usage.usedTokens),
                max: number.format(usage.maxTokens),
              }),
            )
          : m(msg("{usedTokens} tokens used", { usedTokens: number.format(usage.usedTokens) })),
    percentage: usage?.usedPercentage ?? null,
    usageRows,
    switchNotice:
      nextProvider !== null && nextProvider !== context.instanceId
        ? m(
            msg(
              "On your next send, {agent} receives selected history and starts tracking its own context.",
              { agent: providerName(nextProvider) },
            ),
          )
        : null,
    rows: (sources?.sources ?? []).map((row) => ({
      label: m(sourceLabels[row.kind]),
      count: m(
        msg("{count, plural, one {{count} item} other {{count} items}}", { count: row.count }),
      ),
      tokens:
        row.estimatedTokens === null
          ? null
          : m(msg("≈{tokens} tokens", { tokens: number.format(row.estimatedTokens) })),
    })),
    handoff:
      handoff == null
        ? null
        : m(
            handoff.strategy === "delta_since_target_last_seen"
              ? msg(
                  "Resumed session. {count, plural, one {{count} history item delivered} other {{count} history items delivered}} from turns {from}–{to}.",
                  { count: handoff.deliveredItems, from: handoff.fromRun, to: handoff.toRun },
                )
              : msg(
                  "{count, plural, one {{count} history item delivered} other {{count} history items delivered}} from turns {from}–{to}.",
                  { count: handoff.deliveredItems, from: handoff.fromRun, to: handoff.toRun },
                ),
          ),
  };
}

export const CONTEXT_SOURCE_NOTE = msg(
  "Estimates use the text Bottega saved since the last compaction. System instructions, tool definitions and attachment tokens are unmeasured.",
);

export const contextKindLabels = {
  system: msg("System instructions"),
  instructions: msg("Harness instructions"),
  schemas: msg("Tool definitions"),
  user: msg("User messages"),
  assistant: msg("Agent messages and plans"),
  reasoning: msg("Reasoning"),
  call: msg("Tool calls"),
  result: msg("Tool results"),
  handoff: msg("Imported history"),
  compaction: msg("Compaction summary"),
  reference: msg("Referenced content"),
  attachment: msg("Attachments"),
} satisfies Record<ContextKind, string>;
export const contextSourceLabels = {
  native: msg("Native history"),
  saved: msg("Bottega record"),
  delivered: msg("Delivered in handoff"),
};
export type ContextBrowserMode = "activity" | "input" | "response";
export const contextModeLabels = {
  activity: msg("Activity"),
  input: msg("Input history"),
  response: msg("Response"),
};

export const submittedContextPrompt = {
  key: "submitted-prompt",
  kind: "user",
  source: "native",
  title: "",
  preview: "",
  estimatedTokens: null,
  expandable: true,
  step: 1,
  carried: false,
  phase: "input",
} as const;

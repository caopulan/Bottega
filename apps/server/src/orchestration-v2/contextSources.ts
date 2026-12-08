import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_INPUT,
  type OrchestrationV2ContextSources,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
} from "@renaissancemind/contracts";
import { estimateTextTokens } from "@renaissancemind/provider-core/server/handoffBudget";
import { composerContextPartsForProvider } from "@renaissancemind/shared/composerContextReferences";
import type { contextSessionRecords } from "@renaissancemind/shared/orchestrationV2Timeline";
import { visibleConversationItems } from "./ContextHandoffService.ts";

type Source = OrchestrationV2ContextSources["sources"][number];

export const contextSourceItemTypes = [
  "user_message",
  "assistant_message",
  "reasoning",
  "proposed_plan",
  "todo_list",
  "command_execution",
  "dynamic_tool",
  "file_search",
  "web_search",
  "file_change",
  "compaction",
  "handoff",
] as const satisfies ReadonlyArray<OrchestrationV2TurnItem["type"]>;

function savedText(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : JSON.stringify(value);
}

export function summarizeContextSources(
  thread: OrchestrationV2ProviderThread,
  session: ReturnType<typeof contextSessionRecords>,
  records: Pick<OrchestrationV2ThreadProjection, "turnItems" | "contextHandoffs">,
): OrchestrationV2ContextSources {
  const sources = new Map<Source["kind"], { count: number; estimatedTokens: number | null }>();
  function add(kind: Source["kind"], text?: string, count = 1) {
    if (count === 0) return;
    const previous = sources.get(kind);
    sources.set(kind, {
      count: (previous?.count ?? 0) + count,
      estimatedTokens:
        text === undefined
          ? (previous?.estimatedTokens ?? null)
          : (previous?.estimatedTokens ?? 0) + estimateTextTokens(text),
    });
  }
  const items = visibleConversationItems(session, records.turnItems).filter(session.includesItem);
  const boundary = items.findLastIndex(
    (item) => item.type === "compaction" && item.status === "completed",
  );
  const handoffs = new Map(records.contextHandoffs.map((handoff) => [handoff.id, handoff]));
  let lastHandoff: OrchestrationV2ContextSources["lastHandoff"] = null;
  const transferredIds = new Set<string>();
  for (let i = Math.max(0, boundary); i < items.length; i++) {
    const item = items[i]!;
    switch (item.type) {
      case "user_message": {
        const prompt = composerContextPartsForProvider({
          text: item.text,
          records: item.context?.records ?? [],
        });
        add("user", prompt.body);
        add("references", prompt.envelope, prompt.references);
        add("attachments", undefined, item.attachments.length);
        break;
      }
      case "assistant_message":
        add("assistant", item.text);
        add("attachments", undefined, item.attachments?.length ?? 0);
        break;
      case "reasoning":
        add("reasoning", item.text);
        break;
      case "proposed_plan":
        add("assistant", item.markdown);
        break;
      case "todo_list":
        add(
          "assistant",
          [item.explanation, ...item.steps.map((step) => step.text)].filter(Boolean).join("\n"),
        );
        break;
      case "command_execution":
        if (
          item.providerTurnId === null &&
          item.nativeItemRef === null &&
          item.input === ORCHESTRATION_V2_WORKSPACE_PREPARATION_INPUT
        )
          break;
        add("tools", [item.input, item.output].filter(Boolean).join("\n"));
        break;
      case "dynamic_tool":
        add(
          "tools",
          [item.toolName, savedText(item.input), savedText(item.output)].filter(Boolean).join("\n"),
        );
        break;
      case "file_search":
      case "web_search":
        add(
          "tools",
          [
            item.type === "file_search" ? item.pattern : item.patterns?.join("\n"),
            savedText(item.results),
          ]
            .filter(Boolean)
            .join("\n"),
        );
        break;
      case "file_change":
        add(
          "files",
          item.diffStr ||
            [item.fileName, item.oldStr, item.newStr, savedText(item.changes)]
              .filter(Boolean)
              .join("\n"),
        );
        break;
      case "compaction":
        if (item.status === "completed") add("compaction", item.summary);
        break;
      case "handoff": {
        const handoff = handoffs.get(item.contextHandoffId);
        const delivery = handoff?.delivery;
        if (
          !handoff ||
          !delivery ||
          delivery.status === "pending" ||
          handoff.toProviderThreadId !== thread.id ||
          delivery.nativeThreadId !== thread.nativeThreadRef?.nativeId
        )
          break;
        const selected = new Set(delivery.itemIds);
        for (const message of handoff.history?.messages ?? []) {
          if (selected.has(message.itemId) && !transferredIds.has(message.itemId)) {
            add("handoff", message.text);
            transferredIds.add(message.itemId);
          }
        }
        lastHandoff = {
          strategy: handoff.strategy,
          fromRun: handoff.coveredRunOrdinals.from,
          toRun: handoff.coveredRunOrdinals.to,
          deliveredItems: selected.size,
        };
        break;
      }
    }
  }
  return {
    providerThreadId: thread.id,
    sources: Array.from(sources, ([kind, value]) => ({ kind, ...value })).sort(
      (left, right) => (right.estimatedTokens ?? -1) - (left.estimatedTokens ?? -1),
    ),
    lastHandoff,
  };
}

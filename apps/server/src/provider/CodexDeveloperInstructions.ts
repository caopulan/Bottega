import type { AgentFeedbackMode } from "@renaissancemind/contracts";
import type { V2TurnStartParams__AdditionalContextEntry } from "effect-codex-app-server/schema";
import { buildRuntimeInstructions } from "@renaissancemind/provider-core/server/runtimeInstructions";

import {
  BOTTEGA_CODE_BROWSER_TOOL_INSTRUCTIONS,
  BOTTEGA_CODE_DEVICE_TOOL_INSTRUCTIONS,
  BOTTEGA_CODE_ORCHESTRATION_SECTIONS,
} from "@renaissancemind/provider-core/server/orchestrationInstructions";

/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

export function codexUserInstructions(text: string | undefined) {
  if (!text) return undefined;
  const chunks: string[] = [];
  let start = 0;
  let bytes = 0;
  let offset = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES) {
      chunks.push(text.slice(start, offset));
      start = offset;
      bytes = 0;
    }
    bytes += size;
    offset += char.length;
  }
  chunks.push(text.slice(start));
  return Object.fromEntries(
    chunks.map((value, i) => [
      "bottega_user_instructions_" + String(i + 1).padStart(2, "0"),
      { kind: "application" as const, value },
    ]),
  );
}

export interface T3CodeToolAvailability {
  readonly browser: boolean;
  readonly device: boolean;
}

const normalizeAvailability = (
  availability: boolean | T3CodeToolAvailability,
): T3CodeToolAvailability =>
  typeof availability === "boolean" ? { browser: availability, device: false } : availability;

/** Instructions for unavailable tools would steer the model away from its remaining automation. */
const toolInstructions = (availability: boolean | T3CodeToolAvailability): string => {
  const tools = normalizeAvailability(availability);
  return [
    tools.browser ? BOTTEGA_CODE_BROWSER_TOOL_INSTRUCTIONS : "",
    tools.device ? BOTTEGA_CODE_DEVICE_TOOL_INSTRUCTIONS : "",
  ]
    .filter(Boolean)
    .join("\n\n");
};

export interface CodexRuntimeInfo {
  readonly agentFeedback?: AgentFeedbackMode;
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
}

/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  toolsAvailable: boolean | T3CodeToolAvailability = true,
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  const tools = toolInstructions(toolsAvailable);
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  return {
    ...Object.fromEntries(
      BOTTEGA_CODE_ORCHESTRATION_SECTIONS.map((section, index) => [
        `bottega_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "application" as const, value: section },
      ]),
    ),
    bottega_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({ harness: "Codex", ...runtime }),
    },
    ...(tools ? { bottega_tools: { kind: "application", value: tools } } : {}),
  };
}

import type {
  ProviderInstanceId,
  ServerProvider,
  ServerSettings,
  ServerSettingsPatch,
} from "@renaissancemind/contracts";

export const instructionModes = ["inherit", "append", "replace", "off"] as const;
export type InstructionMode = (typeof instructionModes)[number];

export function instructionDraft(
  saved: { value: string | null; mode?: InstructionMode; instanceId?: ProviderInstanceId },
  mode: InstructionMode | undefined,
  text: string,
) {
  const value = text.trim();
  const showText = mode !== "inherit" && mode !== "off";
  const changed = mode !== saved.mode || (showText && value !== (saved.value ?? ""));
  const canSave = mode === undefined || !showText || value.length > 0;
  const patch: ServerSettingsPatch =
    saved.instanceId === undefined || mode === undefined
      ? { agentInstructions: value }
      : {
          providerAgentInstructions: {
            [saved.instanceId]: mode === "inherit" ? null : { mode, text: value },
          },
        };
  return { showText, changed, canSave, patch };
}

export function defaultInstructionProvider(
  providers: readonly ServerProvider[],
  rules: ServerSettings["providerAgentInstructions"],
) {
  return (
    (
      providers.find((item) => Object.hasOwn(rules, item.instanceId)) ??
      providers.find((item) => item.enabled) ??
      providers[0]
    )?.instanceId ?? null
  );
}

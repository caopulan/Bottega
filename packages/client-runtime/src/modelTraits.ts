import type {
  ModelCapabilities,
  ModelSelection,
  ProviderInstanceId,
  ProviderOptionDescriptor,
  ProviderOptionSelection,
} from "@renaissancemind/contracts";
import {
  buildProviderOptionSelectionsFromDescriptors,
  getProviderOptionCurrentLabel,
  getProviderOptionCurrentValue,
  getProviderOptionDescriptors,
  isClaudeUltrathinkPrompt,
  withImplicitFastModeDefault,
} from "@renaissancemind/shared/model";
import { REASONING_EFFORT_OPTION_IDS } from "./state/threadExecution.ts";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

const REASONING_DESCRIPTOR_IDS: ReadonlySet<string> = new Set([
  ...REASONING_EFFORT_OPTION_IDS,
  "thinking",
]);

/** The model's reasoning control: a known effort id, or a select its agent marked as reasoning. */
export function isReasoningControl(descriptor: ProviderOptionDescriptor): boolean {
  return (
    (descriptor.type === "select" && descriptor.role === "reasoning") ||
    REASONING_DESCRIPTOR_IDS.has(descriptor.id)
  );
}

export function isReasoningSelect(
  descriptor: ProviderOptionDescriptor,
): descriptor is Extract<ProviderOptionDescriptor, { type: "select" }> {
  return descriptor.type === "select" && isReasoningControl(descriptor);
}

export function replaceDescriptorCurrentValue(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
  descriptorId: string,
  currentValue: string | boolean | undefined,
): ReadonlyArray<ProviderOptionDescriptor> {
  return descriptors.map((descriptor) =>
    descriptor.id !== descriptorId
      ? descriptor
      : descriptor.type === "boolean"
        ? {
            ...descriptor,
            ...(typeof currentValue === "boolean" ? { currentValue } : {}),
          }
        : {
            ...descriptor,
            ...(typeof currentValue === "string" ? { currentValue } : {}),
          },
  );
}

export function getDescriptorStringValue(
  descriptor: Extract<ProviderOptionDescriptor, { type: "select" }> | null,
  selection?: ModelSelection | null,
  reportedSelection?: ModelSelection | null,
): string | null {
  if (!descriptor) {
    return null;
  }
  const value = getProviderOptionCurrentValue(descriptor, selection, reportedSelection);
  return typeof value === "string" ? value : null;
}

// Prompt-injected levels such as Ultrathink still work when typed, but pickers do not offer them.
export function selectableProviderOptionChoices(
  descriptor: Extract<ProviderOptionDescriptor, { type: "select" }>,
) {
  return descriptor.options.filter(
    (option) => !descriptor.promptInjectedValues?.includes(option.id),
  );
}

export function getPromptControlledTraits(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
  prompt: string,
  allowPromptInjectedEffort = true,
) {
  const primarySelectDescriptor =
    descriptors.find((descriptor) => descriptor.type === "select") ?? null;
  const ultrathinkPromptControlled =
    allowPromptInjectedEffort &&
    (primarySelectDescriptor?.promptInjectedValues?.length ?? 0) > 0 &&
    isClaudeUltrathinkPrompt(prompt);
  const ultrathinkInBodyText =
    ultrathinkPromptControlled && isClaudeUltrathinkPrompt(prompt.replace(/^Ultrathink:\s*/i, ""));
  return { primarySelectDescriptor, ultrathinkPromptControlled, ultrathinkInBodyText };
}

export function getTraitSelectChange(
  selected: ReturnType<typeof getPromptControlledTraits> & {
    descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  },
  descriptor: Extract<ProviderOptionDescriptor, { type: "select" }>,
  prompt: string,
  value: string,
) {
  if (!value || descriptor.promptInjectedValues?.includes(value)) return null;
  const isPrimary = descriptor.id === selected.primarySelectDescriptor?.id;
  if (isPrimary && selected.ultrathinkInBodyText) return null;
  return {
    prompt:
      isPrimary && selected.ultrathinkPromptControlled
        ? prompt.replace(/^Ultrathink:\s*/i, "")
        : prompt,
    modelOptions: buildProviderOptionSelectionsFromDescriptors(
      replaceDescriptorCurrentValue(selected.descriptors, descriptor.id, value),
    ),
  };
}

export function buildTraitsTriggerDisplay(
  input: {
    descriptors: ReadonlyArray<ProviderOptionDescriptor>;
    primarySelectDescriptorId: string | null;
    ultrathinkPromptControlled: boolean;
    modelSelection?: ModelSelection | null;
    reportedModelSelection?: ModelSelection | null | undefined;
  },
  resolve: MFunctionType = mFallback,
): {
  label: string;
  /** "Fast" or "Ultrafast" when a speed option is on. */
  speedLabel: string | null;
  ultracode: boolean;
} {
  let fastModeFallbackLabel: string | null = null;
  let speedLabel: string | null = null;
  let reasoningLabelIndex = -1;
  let ultracodeLabelIndex = -1;
  const labels: Array<string> = [];
  for (const descriptor of input.descriptors) {
    if (descriptor.id === "fastMode" && descriptor.type === "boolean") {
      speedLabel = descriptor.currentValue === true ? "Fast" : null;
      fastModeFallbackLabel =
        speedLabel ?? resolve(msg("Normal", { $context: "model speed tier" }));
      continue;
    }
    if (descriptor.id === "ultracode" && descriptor.type === "boolean") {
      if (descriptor.currentValue === true) {
        ultracodeLabelIndex = labels.length;
        labels.push(descriptor.label);
      }
      continue;
    }
    if (descriptor.id === "serviceTier" && descriptor.type === "select") {
      const currentValue = getProviderOptionCurrentValue(descriptor);
      const fastTier = descriptor.options.find(({ label }) => label === "Fast");
      const ultrafastTier = descriptor.options.find(({ label }) => label === "Ultrafast");
      if (
        ((fastTier || ultrafastTier) && currentValue === "default") ||
        (fastTier && currentValue === fastTier.id) ||
        (ultrafastTier && currentValue === ultrafastTier.id)
      ) {
        speedLabel =
          ultrafastTier && currentValue === ultrafastTier.id
            ? "Ultrafast"
            : fastTier && currentValue === fastTier.id
              ? "Fast"
              : null;
        fastModeFallbackLabel =
          descriptor.options.find(({ id }) => id === currentValue)?.label ??
          resolve(msg("Normal", { $context: "model speed tier" }));
        continue;
      }
    }
    const label =
      input.ultrathinkPromptControlled && descriptor.id === input.primarySelectDescriptorId
        ? "Ultrathink"
        : descriptor.type === "boolean"
          ? descriptor.currentValue === true
            ? resolve(msg("{label} On", { label: descriptor.label }))
            : resolve(msg("{label} Off", { label: descriptor.label }))
          : (getProviderOptionCurrentLabel(
              descriptor,
              input.modelSelection,
              input.reportedModelSelection,
            ) ?? (descriptor.id === "thinking" ? descriptor.label : null));
    if (typeof label === "string" && label.length > 0) {
      if (reasoningLabelIndex === -1 && isReasoningSelect(descriptor)) {
        reasoningLabelIndex = labels.length;
      }
      labels.push(label);
    }
  }

  const ultracode = ultracodeLabelIndex >= 0;
  if (labels.length === 0 && fastModeFallbackLabel !== null) {
    return { label: fastModeFallbackLabel, speedLabel, ultracode };
  }
  if (speedLabel) {
    if (reasoningLabelIndex >= 0) {
      labels[reasoningLabelIndex] = `${labels[reasoningLabelIndex]} ${speedLabel}`;
    } else {
      labels.push(speedLabel);
    }
  }
  return { label: labels.join(" · "), speedLabel, ultracode };
}

function formatFallbackOptionId(id: string): string {
  return id
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (character) => character.toUpperCase());
}

/** Summarizes a favorite's saved option snapshot for picker rows; legacy favorites omit options. */
export function describeFavoriteModelOptions(
  input: {
    readonly capabilities: ModelCapabilities | null | undefined;
    readonly options: ReadonlyArray<ProviderOptionSelection> | undefined;
    readonly instanceId?: ProviderInstanceId | undefined;
    readonly model?: string | undefined;
  },
  resolve: MFunctionType = mFallback,
): {
  readonly label: string | null;
  readonly speedLabel: string | null;
  readonly ultracode: boolean;
} {
  if (input.options === undefined) {
    return { label: null, speedLabel: null, ultracode: false };
  }
  const caps = input.capabilities ?? {};
  const selections = withImplicitFastModeDefault(caps, input.options);
  const descriptors = getProviderOptionDescriptors({ caps, selections });
  const descriptorIds = new Set(descriptors.map((descriptor) => descriptor.id));
  const extraSelections = input.options.filter((selection) => !descriptorIds.has(selection.id));

  let speedLabel: string | null = null;
  let ultracode = false;
  const parts: Array<string> = [];

  if (descriptors.length > 0) {
    const modelSelection =
      input.instanceId && input.model
        ? { instanceId: input.instanceId, model: input.model, options: selections ?? [] }
        : null;
    const display = buildTraitsTriggerDisplay(
      {
        descriptors,
        primarySelectDescriptorId:
          descriptors.find((descriptor) => descriptor.type === "select")?.id ?? null,
        ultrathinkPromptControlled: false,
        modelSelection,
      },
      resolve,
    );
    speedLabel = display.speedLabel;
    ultracode = display.ultracode;
    if (display.label.length > 0) {
      parts.push(display.label);
    }
  }

  let fallbackNormalSpeed = false;
  for (const selection of extraSelections) {
    if (selection.id === "fastMode" && typeof selection.value === "boolean") {
      if (selection.value) {
        speedLabel = "Fast";
        parts.push("Fast");
      } else {
        fallbackNormalSpeed = true;
      }
      continue;
    }
    if (selection.id === "serviceTier" && typeof selection.value === "string") {
      const lowered = selection.value.toLowerCase();
      if (lowered === "priority" || lowered === "fast") {
        speedLabel = "Fast";
        parts.push("Fast");
      } else if (lowered === "ultrafast") {
        speedLabel = "Ultrafast";
        parts.push("Ultrafast");
      } else if (lowered === "default") {
        fallbackNormalSpeed = true;
      } else {
        parts.push(selection.value);
      }
      continue;
    }
    if (selection.id === "ultracode" && typeof selection.value === "boolean") {
      if (selection.value) {
        ultracode = true;
        parts.push("Ultracode");
      }
      continue;
    }
    if (typeof selection.value === "boolean") {
      const label = formatFallbackOptionId(selection.id);
      parts.push(
        selection.value
          ? resolve(msg("{label} On", { label }))
          : resolve(msg("{label} Off", { label })),
      );
    } else {
      parts.push(selection.value);
    }
  }

  if (parts.length === 0 && fallbackNormalSpeed) {
    parts.push(resolve(msg("Normal", { $context: "model speed tier" })));
  }

  return {
    label: parts.length > 0 ? parts.join(" · ") : null,
    speedLabel,
    ultracode,
  };
}

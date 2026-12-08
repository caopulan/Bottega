import type { ModelCapabilities, ProviderOptionDescriptor } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildTraitsTriggerDisplay,
  describeFavoriteModelOptions,
  getDescriptorStringValue,
} from "./modelTraits.ts";

describe("buildTraitsTriggerDisplay", () => {
  it.each([
    { currentValue: undefined, defaultValue: undefined, value: null, label: "Thinking" },
    { currentValue: undefined, defaultValue: "high", value: "high", label: "High" },
    { currentValue: "low", defaultValue: undefined, value: "low", label: "Low" },
    { currentValue: "max", defaultValue: "high", value: "max", label: "Max" },
    { id: "effort", currentValue: undefined, defaultValue: undefined, value: null, label: "" },
  ])("labels Pi thinking without inventing a selection: $label ($value)", (input) => {
    const descriptor: Extract<ProviderOptionDescriptor, { type: "select" }> = {
      id: input.id ?? "thinking",
      label: "Thinking",
      type: "select",
      options: ["low", "high", "max"].map((id) => ({
        id,
        label: id[0]!.toUpperCase() + id.slice(1),
        ...(id === input.defaultValue ? { isDefault: true } : {}),
      })),
      ...(input.currentValue ? { currentValue: input.currentValue } : {}),
    };

    expect(
      buildTraitsTriggerDisplay({
        descriptors: [descriptor],
        primarySelectDescriptorId: descriptor.id,
        ultrathinkPromptControlled: false,
      }).label,
    ).toBe(input.label);
    expect(getDescriptorStringValue(descriptor)).toBe(input.value);
  });
});

describe("describeFavoriteModelOptions", () => {
  const capabilities: ModelCapabilities = {
    optionDescriptors: [
      {
        id: "effort",
        label: "Effort",
        type: "select",
        options: [
          { id: "low", label: "Low" },
          { id: "medium", label: "Medium", isDefault: true },
          { id: "high", label: "High" },
        ],
        currentValue: "medium",
      },
      {
        id: "serviceTier",
        label: "Speed",
        type: "select",
        options: [
          { id: "default", label: "Standard", isDefault: true },
          { id: "priority", label: "Fast" },
        ],
        currentValue: "default",
      },
    ],
  };

  it("returns null for legacy favorites that saved no option snapshot", () => {
    expect(describeFavoriteModelOptions({ capabilities, options: undefined })).toEqual({
      label: null,
      speedLabel: null,
      ultracode: false,
    });
  });

  it("formats saved thinking and speed selections as well as explicit default snapshots", () => {
    expect(
      describeFavoriteModelOptions({
        capabilities,
        options: [
          { id: "effort", value: "high" },
          { id: "serviceTier", value: "priority" },
        ],
      }),
    ).toEqual({
      label: "High Fast",
      speedLabel: "Fast",
      ultracode: false,
    });
    expect(describeFavoriteModelOptions({ capabilities, options: [] })).toEqual({
      label: "Medium",
      speedLabel: null,
      ultracode: false,
    });
  });

  it("falls back to formatting saved options when model capabilities are unavailable", () => {
    expect(
      describeFavoriteModelOptions({
        capabilities: null,
        options: [
          { id: "effort", value: "high" },
          { id: "fastMode", value: true },
        ],
      }),
    ).toEqual({
      label: "high · Fast",
      speedLabel: "Fast",
      ultracode: false,
    });
  });
});

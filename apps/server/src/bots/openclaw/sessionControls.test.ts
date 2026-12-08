import { expect, it } from "@effect/vitest";
import { sessionModelSettings } from "./sessionControls.ts";

const defaults = {
  modelProvider: "openai",
  model: "gpt-5-mini",
  thinkingDefault: "off",
  thinkingOptions: ["off", "low", "medium", "high"],
  contextTokens: 10_000,
};
const key = "agent:main:main";

it("presents the agent's model and available effort on Main before its first message", () => {
  expect(sessionModelSettings(null, defaults)).toEqual({
    model: "openai/gpt-5-mini",
    agentModel: "openai/gpt-5-mini",
    modelSource: null,
    effort: "off",
    effortOverridden: false,
    levels: defaults.thinkingOptions.map((id) => ({ id, label: id })),
    usedTokens: null,
    contextTokens: 10_000,
  });
});

it("keeps overrides and their token window separate from another model's defaults", () => {
  const result = sessionModelSettings(
    { key, model: "gpt-5-nano", modelProvider: "openai", thinkingLevel: "medium", totalTokens: 15 },
    defaults,
    { levels: [{ id: "medium", label: "Medium" }] },
  );
  expect(result).toMatchObject({
    model: "openai/gpt-5-nano",
    agentModel: "openai/gpt-5-mini",
    modelSource: "session",
    effort: "medium",
    effortOverridden: true,
    usedTokens: 15,
    contextTokens: null,
    levels: [{ id: "medium", label: "Medium" }],
  });
  expect(
    sessionModelSettings({ key, model: "gpt-5-nano", modelProvider: "openai" }, defaults),
  ).toMatchObject({ levels: [], effort: null });
});

it("hides effort when unsupported and does not turn a stale context count into a percentage", () => {
  const session = {
    key,
    model: "openai/gpt-5-mini",
    modelProvider: "openai",
    totalTokens: 175,
    totalTokensFresh: false,
  };
  expect(
    sessionModelSettings(
      { ...session, modelOverrideSource: "user" },
      { thinkingDefault: "high", thinkingOptions: ["low", "high"], contextTokens: 2_000 },
    ),
  ).toMatchObject({ levels: [], effort: null, contextTokens: null });
  expect(sessionModelSettings(session, defaults, { reasoning: false, levels: [] })).toMatchObject({
    levels: [],
    effort: null,
    usedTokens: null,
  });
  expect(
    sessionModelSettings({ ...session, thinkingLevels: [{ id: "off" }] }, defaults).levels,
  ).toEqual([]);
  expect(
    sessionModelSettings({ ...session, totalTokens: 0, totalTokensFresh: true }, defaults)
      .usedTokens,
  ).toBe(0);
});

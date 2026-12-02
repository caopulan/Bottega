import * as Schema from "effect/Schema";
import { NonNegativeInt, PositiveInt, RunId, ThreadId } from "./baseSchemas.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

const ContextKind = Schema.Literals([
  "system",
  "instructions",
  "schemas",
  "user",
  "assistant",
  "reasoning",
  "call",
  "result",
  "handoff",
  "compaction",
  "reference",
  "attachment",
]);
export type ContextKind = typeof ContextKind.Type;
const QueryBase = {
  threadId: ThreadId,
  revision: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(2048))),
};
const turnsView = { view: Schema.Literal("turns"), before: Schema.optionalKey(PositiveInt) };
const eventsView = {
  view: Schema.Literal("events"),
  runId: RunId,
  step: Schema.optionalKey(PositiveInt),
  mode: Schema.optionalKey(Schema.Literals(["activity", "input", "response"])),
  kind: Schema.optionalKey(ContextKind),
  offset: Schema.optionalKey(NonNegativeInt),
};
const bodyView = {
  view: Schema.Literal("body"),
  runId: RunId,
  key: Schema.String.check(Schema.isMaxLength(4096)),
  offset: NonNegativeInt,
};
export const ContextExplorerSelection = Schema.Union([
  Schema.Struct(turnsView),
  Schema.Struct(eventsView),
  Schema.Struct(bodyView),
]);
export const ContextExplorerInput = Schema.Union([
  Schema.Struct({ ...QueryBase, ...turnsView }),
  Schema.Struct({ ...QueryBase, ...eventsView }),
  Schema.Struct({ ...QueryBase, ...bodyView }),
]);
export type ContextExplorerInput = typeof ContextExplorerInput.Type;
const ContextTurn = Schema.Struct({
  id: RunId,
  ordinal: PositiveInt,
  instanceId: ProviderInstanceId,
  model: Schema.String,
  usedTokens: Schema.NullOr(NonNegativeInt),
});
export type ContextTurn = typeof ContextTurn.Type;
const ContextEntry = Schema.Struct({
  key: Schema.String,
  kind: ContextKind,
  source: Schema.Literals(["native", "saved", "delivered"]),
  title: Schema.String,
  preview: Schema.String,
  estimatedTokens: Schema.NullOr(NonNegativeInt),
  expandable: Schema.Boolean,
  step: NonNegativeInt,
  phase: Schema.Literals(["input", "response", "event"]),
  carried: Schema.Boolean,
});
export type ContextEntry = typeof ContextEntry.Type;
const ContextReport = Schema.Struct({
  step: PositiveInt,
  usedTokens: NonNegativeInt,
  inputTokens: Schema.NullOr(NonNegativeInt),
  outputTokens: Schema.NullOr(NonNegativeInt),
});
export type ContextReport = typeof ContextReport.Type;
export const ContextExplorerResult = Schema.Union([
  Schema.Struct({
    view: Schema.Literal("turns"),
    turns: Schema.Array(ContextTurn),
    earlier: Schema.NullOr(ContextTurn),
  }),
  Schema.Struct({
    view: Schema.Literal("events"),
    hasSubmittedPrompt: Schema.Boolean,
    basis: Schema.Literals(["native", "saved"]),
    selectedStep: PositiveInt,
    composition: Schema.Array(
      Schema.Struct({
        kind: ContextKind,
        count: PositiveInt,
        estimatedTokens: Schema.NullOr(NonNegativeInt),
      }),
    ),
    entries: Schema.Array(ContextEntry),
    reports: Schema.Array(ContextReport),
    partial: Schema.Boolean,
    nextOffset: Schema.NullOr(NonNegativeInt),
  }),
  Schema.Struct({
    view: Schema.Literal("body"),
    text: Schema.String,
    nextOffset: Schema.NullOr(NonNegativeInt),
  }),
]);
export type ContextExplorerResult = typeof ContextExplorerResult.Type;

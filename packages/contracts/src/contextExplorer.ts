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
const turnsView = {
  view: Schema.Literal("turns"),
  timeline: Schema.optionalKey(Schema.Boolean),
  before: Schema.optionalKey(PositiveInt),
};
const eventsView = {
  view: Schema.Literal("events"),
  runId: RunId,
  step: Schema.optionalKey(PositiveInt),
  mode: Schema.optionalKey(Schema.Literals(["activity", "input", "response"])),
  kind: Schema.optionalKey(ContextKind),
  kinds: Schema.optionalKey(Schema.Array(ContextKind).check(Schema.isMaxLength(12))),
  search: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(256))),
  sort: Schema.optionalKey(Schema.Literals(["size", "name", "recent"])),
  skill: Schema.optionalKey(Schema.Boolean),
  added: Schema.optionalKey(Schema.Literals(["step", "turn"])),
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
const TimelinePoint = Schema.Struct({
  step: Schema.NullOr(PositiveInt),
  time: Schema.NullOr(NonNegativeInt),
  input: Schema.NullOr(NonNegativeInt),
  output: Schema.NullOr(NonNegativeInt),
  cache: Schema.NullOr(NonNegativeInt),
  compaction: Schema.Boolean,
  tokens: Schema.Record(Schema.String, NonNegativeInt),
});
export type ContextTimelinePoint = typeof TimelinePoint.Type;
const TimelineBand = Schema.Struct({
  key: Schema.String,
  kind: ContextKind,
  skill: Schema.optionalKey(Schema.Boolean),
  tokens: PositiveInt,
  start: NonNegativeInt,
  end: Schema.NullOr(PositiveInt),
});
const ContextTurn = Schema.Struct({
  id: RunId,
  ordinal: PositiveInt,
  instanceId: ProviderInstanceId,
  model: Schema.String,
  startedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  completedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  usedTokens: Schema.NullOr(NonNegativeInt),
  timeline: Schema.optionalKey(
    Schema.Struct({
      points: Schema.Array(TimelinePoint),
      live: Schema.Record(Schema.String, NonNegativeInt),
      bands: Schema.Array(TimelineBand),
      partial: Schema.Boolean,
    }),
  ),
});
export type ContextTurn = typeof ContextTurn.Type;
const ContextEntry = Schema.Struct({
  key: Schema.String,
  kind: ContextKind,
  skill: Schema.optionalKey(Schema.Boolean),
  source: Schema.Literals(["native", "saved", "delivered"]),
  title: Schema.String,
  preview: Schema.String,
  estimatedTokens: Schema.NullOr(NonNegativeInt),
  expandable: Schema.Boolean,
  callKey: Schema.optionalKey(Schema.String),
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
  time: Schema.optionalKey(NonNegativeInt),
  cachedTokens: Schema.optionalKey(NonNegativeInt),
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
        skill: Schema.optionalKey(Schema.Boolean),
        count: PositiveInt,
        estimatedTokens: Schema.NullOr(NonNegativeInt),
      }),
    ),
    brief: Schema.optionalKey(
      Schema.Struct({
        user: Schema.NullOr(ContextEntry),
        input: Schema.NullOr(ContextEntry),
        response: Schema.NullOr(ContextEntry),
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

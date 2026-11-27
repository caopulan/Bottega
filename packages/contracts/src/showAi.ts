import * as Schema from "effect/Schema";
import { ThreadId } from "./baseSchemas.ts";

// Kept in the server-issued id so failed/closed events and stream URLs have the same access check.
export const SHOW_AI_TAB_PREFIX = "showai-";
export function isShowAiTabId(id: unknown): boolean {
  return typeof id === "string" && id.startsWith(SHOW_AI_TAB_PREFIX);
}

export const ShowAiId = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/));

export const ShowAiPageTarget = Schema.Struct({
  projectId: ShowAiId,
  pageId: ShowAiId,
  blockId: Schema.optionalKey(ShowAiId),
});
export type ShowAiPageTarget = typeof ShowAiPageTarget.Type;

export const ShowAiOpenInput = Schema.Struct({
  threadId: ThreadId,
  page: Schema.optionalKey(ShowAiPageTarget),
});
export type ShowAiOpenInput = typeof ShowAiOpenInput.Type;

export const ShowAiPreview = Schema.Struct({
  origin: Schema.String,
  title: Schema.String,
  page: Schema.optionalKey(ShowAiPageTarget),
});
export type ShowAiPreview = typeof ShowAiPreview.Type;

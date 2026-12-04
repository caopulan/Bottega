import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const GROK_BOT_EXPORT_MAX_BYTES = 256 * 1024;
const name = TrimmedNonEmptyString.check(Schema.isMaxLength(100));
const markdown = Schema.String.check(Schema.isMaxLength(12_288));
export const GrokBotExport = Schema.Struct({
  format: Schema.Literal("t3.grok-bot/v1"),
  name,
  identity: markdown,
  instructions: markdown,
  user: markdown,
  memory: markdown,
  topics: Schema.Array(
    Schema.Struct({ name, text: Schema.String.check(Schema.isMaxLength(32_768)) }),
  ).check(Schema.isMaxLength(64)),
});
export type GrokBotExport = typeof GrokBotExport.Type;
export const GrokBotImportResult = Schema.Struct({
  botId: Schema.String,
  existing: Schema.Boolean,
});

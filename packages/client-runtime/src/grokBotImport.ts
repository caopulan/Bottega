import { GrokBotExport, GROK_BOT_EXPORT_MAX_BYTES } from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(GrokBotExport));

export function parseGrokBotExport(raw: string) {
  if (
    raw.length > GROK_BOT_EXPORT_MAX_BYTES ||
    new TextEncoder().encode(raw).length > GROK_BOT_EXPORT_MAX_BYTES
  )
    return { kind: "tooLarge" as const };
  const text = raw.trim();
  const blocks = Array.from(
    text.matchAll(/(?:^|\n)`{3}(?:json)?[^\S\n]*\n([\s\S]*?)\r?\n`{3}(?=\s|$)/gi),
  );
  const parsed = decode(blocks.length === 1 ? blocks[0]![1]! : text);
  return Option.isSome(parsed)
    ? { kind: "ready" as const, data: parsed.value }
    : { kind: "invalid" as const };
}

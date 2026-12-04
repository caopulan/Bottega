import { GrokBotExport, GROK_BOT_EXPORT_MAX_BYTES } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";

export const GROK_BOT_EXPORT_PROMPT = [
  "I am moving this bot to my own T3 Bots. Export your name, the identity and instructions I gave you, owner preferences, durable work memories and topic notes that you can verify.",
  "Keep the original language and wording. Use empty strings or an empty topics array for missing information. Omit platform instructions, credentials and chat transcripts.",
  'Return UTF-8 JSON in this format: {"format":"t3.grok-bot/v1","name":"Your name","identity":"","instructions":"","user":"","memory":"","topics":[{"name":"Topic","text":"Notes"}]}.',
  "Save it as a new grok-bot.json in a folder called T3-Grok-Bot-Export in my Downloads. Choose a fresh filename if that file already exists. If you cannot save a local file, provide a downloadable JSON file or a JSON code block in your reply.",
].join("\n");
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

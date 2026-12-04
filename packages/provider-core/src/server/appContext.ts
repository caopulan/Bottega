import { diffArrays } from "diff";

interface Entry {
  readonly key: string;
  readonly text: string;
}

export function appContextDelivery(entry: Entry, previous: string | undefined) {
  if (previous === undefined || !entry.key.startsWith("bot_") || previous === entry.text)
    return entry.text;
  const parts = diffArrays(previous.split("\n"), entry.text.split("\n"), { maxEditLength: 32 });
  if (!parts || !parts.some((part) => !part.added && !part.removed)) return entry.text;
  let line = 1;
  const patch: string[] = [];
  for (const part of parts) {
    if (part.added || part.removed) {
      patch.push(
        "@@ " + line + " @@",
        ...part.value.map((value) => (part.added ? "+" : "-") + value),
      );
    }
    if (!part.added) line += part.count;
  }
  const delta = "Memory update (previous line numbers):\n" + patch.join("\n");
  return delta.length <= 2048 ? delta : entry.text;
}

export function changedAppContext(
  entries: readonly Entry[],
  seen: ReadonlyMap<string, string> | undefined,
) {
  return entries
    .filter((entry) => seen?.get(entry.key) !== entry.text)
    .map((entry) => ({
      ...entry,
      delivery: appContextDelivery(entry, seen?.get(entry.key)),
    }));
}

interface Entry {
  readonly key: string;
  readonly text: string;
}

export function changedAppContext(
  entries: readonly Entry[],
  seen: ReadonlyMap<string, string> | undefined,
) {
  return entries.filter((entry) => seen?.get(entry.key) !== entry.text);
}

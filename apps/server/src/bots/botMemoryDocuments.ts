import { BotRequestError, type BotDocRef } from "@t3tools/contracts";
import * as Disk from "./botWorkspaceDisk.ts";

export function documentPath(ref: Pick<BotDocRef, "projectId" | "document">) {
  const name = ref.document ?? "MEMORY.md";
  Disk.segments(name);
  if (
    !(
      name === "MEMORY.md" ||
      (name === "USER.md" && !ref.projectId) ||
      (name.startsWith("memory/") && name.endsWith(".md"))
    )
  )
    throw new BotRequestError({ reason: "workspace_path" });
  return (ref.projectId ? `projects/${Disk.projectFolder(ref.projectId)}/` : "") + name;
}
export const isHistoryFile = (name: string) =>
  name === "memory/archive.md" ||
  name.startsWith("memory/archive/") ||
  name.startsWith("memory/journal/");

export function memoryEntries(body: string) {
  const counts = new Map<string, number>();
  return body.split(/\r?\n/).map((text) => {
    const hash = Disk.digest(text).slice(0, 20);
    const occurrence = counts.get(hash) ?? 0;
    counts.set(hash, occurrence + 1);
    return { id: hash + "." + occurrence, text };
  });
}

export function removedFacts(before: string, after: string) {
  const remaining = new Set(memoryEntries(after).map((row) => row.id));
  return memoryEntries(before)
    .filter((row) => row.text.trim() && !remaining.has(row.id))
    .map((row) => row.text);
}
export const appendLines = (body: string, lines: readonly string[]) =>
  body + (body && !body.endsWith("\n") ? "\n" : "") + lines.join("\n") + "\n";

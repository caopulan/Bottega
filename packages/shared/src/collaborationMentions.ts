import type { CollaborationMember } from "@renaissancemind/contracts";

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function resolveCollaborationMentions(
  text: string,
  members: readonly CollaborationMember[],
  selectedIds: Iterable<string> = [],
): string[] {
  const selected = new Set(selectedIds);
  const aliases = new Map<string, Set<string>>();
  for (const member of members) {
    for (const alias of [member.id, member.name, member.agent.agentId]) {
      const key = alias.trim().toLowerCase();
      if (!key) continue;
      const ids = aliases.get(key) ?? new Set<string>();
      ids.add(member.id);
      aliases.set(key, ids);
    }
  }
  const tokens = ["all", ...aliases.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(?:^|\\s|[(])@(${tokens.map(escapeRegex).join("|")})(?=$|\\s|[.,!?;:()，。！？；：、])`,
    "gi",
  );
  for (const match of text.matchAll(pattern)) {
    const token = match[1]!.toLowerCase();
    if (token === "all") {
      for (const member of members) selected.add(member.id);
      continue;
    }
    const ids = aliases.get(token);
    if (ids?.size === 1) for (const id of ids) selected.add(id);
  }
  return members
    .filter((member) => member.mode !== "paused" && selected.has(member.id))
    .map((member) => member.id);
}

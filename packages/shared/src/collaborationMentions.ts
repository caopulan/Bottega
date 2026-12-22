import type { CollaborationMember } from "@renaissancemind/contracts";

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collaborationMentionPattern(tokens: Iterable<string>) {
  const sorted = [...tokens].sort((a, b) => b.length - a.length);
  return new RegExp(
    `(^|\\s|[(])@(${sorted.map(escapeRegex).join("|")})(?=$|\\s|[.,!?;:()，。！？；：、])`,
    "gi",
  );
}

export function collaborationMemberLabel(
  member: CollaborationMember,
  members: readonly CollaborationMember[],
  hostLabel: string | null = member.agent.environmentId,
): string {
  if (!members.some((other) => other.id !== member.id && other.name === member.name))
    return member.name;
  const qualifier = hostLabel ? `${hostLabel}, ${member.agent.agentId}` : member.agent.agentId;
  return `${member.name} (${qualifier})`;
}

export function makeCollaborationMentionFormatter(members: readonly CollaborationMember[]) {
  const labels = new Map(
    members.map((member) => [member.id.toLowerCase(), collaborationMemberLabel(member, members)]),
  );
  if (labels.size === 0) return (text: string) => text;
  const pattern = collaborationMentionPattern(labels.keys());
  return (text: string) =>
    text.replace(
      pattern,
      (_match, prefix: string, id: string) => `${prefix}@${labels.get(id.toLowerCase()) ?? id}`,
    );
}

function stripMarkdownCodeAndQuotes(text: string): string {
  return text
    .replace(
      /(^|\r?\n)[ \t]*(`{3,}|~{3,})[^\r\n]*[\s\S]*?(?:\r?\n[ \t]*\2[ \t]*(?=\r?\n|$)|$)/g,
      "$1 ",
    )
    .replace(/(`+)([^`\r\n]+?)\1/g, " ")
    .replace(/^[ \t]*>.*$/gm, " ");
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
  const scannable = stripMarkdownCodeAndQuotes(text);
  const pattern = collaborationMentionPattern(["all", ...aliases.keys()]);
  for (const match of scannable.matchAll(pattern)) {
    const token = match[2]!.toLowerCase();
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

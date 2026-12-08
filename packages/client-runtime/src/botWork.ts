import type { CollaborationMember, OpenClawAssignments } from "@renaissancemind/contracts";
import { msg } from "gt-i18n";

export const botPresenceText = {
  idle: msg("Idle"),
  running: msg("Running"),
  pending: msg("Queued"),
  needs_you: msg("Needs you"),
  paused: msg("Paused"),
  offline: msg("Offline"),
  unavailable: msg("Unavailable"),
};

export type BotPresence = keyof typeof botPresenceText;

export function roomBotPresence(
  member: Pick<CollaborationMember, "mode" | "state">,
  live: boolean,
): BotPresence {
  if (live || member.state === "running") return "running";
  if (member.mode === "paused") return "paused";
  return member.state === "ready" ? "idle" : member.state;
}

const assignmentPresencePriority = {
  running: 5,
  needs_you: 4,
  pending: 3,
  unavailable: 2,
  idle: 1,
} as const;

export function openClawAssignmentBotStatuses(items: (typeof OpenClawAssignments.Type)["items"]) {
  const bots = new Map<
    string,
    {
      key: string;
      bindingId: string;
      agentId: string;
      status: keyof typeof assignmentPresencePriority;
    }
  >();
  for (const item of items) {
    const key = JSON.stringify([item.bindingId, item.agentId]);
    const candidate =
      item.status === "done" || item.status === "stopped" || item.status === "failed"
        ? "idle"
        : item.status;
    const current = bots.get(key);
    if (
      !current ||
      assignmentPresencePriority[candidate] > assignmentPresencePriority[current.status]
    ) {
      bots.set(key, { key, bindingId: item.bindingId, agentId: item.agentId, status: candidate });
    }
  }
  return [...bots.values()];
}

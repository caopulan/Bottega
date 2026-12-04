import type { OpenClawChat, OpenClawChatUpdate } from "@t3tools/contracts";

export function reduceOpenClawChat(
  current: typeof OpenClawChat.Type | null,
  update: typeof OpenClawChatUpdate.Type,
): typeof OpenClawChat.Type | null {
  if (update.kind === "snapshot") return update.chat;
  if (!current) return null;
  const prior = current.liveReplies.find((reply) => reply.runId === update.runId);
  const text = ((update.replace ? "" : (prior?.text ?? "")) + update.text).slice(-128_000);
  const next = { runId: update.runId, text };
  return {
    ...current,
    active: true,
    activeRunIds: current.activeRunIds.includes(update.runId)
      ? current.activeRunIds
      : [...current.activeRunIds, update.runId],
    liveReplies: prior
      ? current.liveReplies.map((reply) => (reply === prior ? next : reply))
      : [...current.liveReplies, next],
  };
}

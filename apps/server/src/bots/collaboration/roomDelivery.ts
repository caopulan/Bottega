import type {
  CollaborationMember,
  CollaborationMessage,
  CollaborationRoom,
  EnvironmentId,
} from "@renaissancemind/contracts";
import type { RoomDeliveryInput } from "./gatewayProtocol.ts";

export function prepareRoomDelivery(input: {
  deliveryId: string;
  room: CollaborationRoom;
  recipient: CollaborationMember;
  source: CollaborationMessage;
  quote?: CollaborationMessage;
  history: readonly CollaborationMessage[];
  environmentId: EnvironmentId;
  projectTitle?: string;
}): RoomDeliveryInput {
  const { room, recipient, source, history, environmentId, projectTitle } = input;
  const workerLinked = room.workerThreadId !== null;
  const agentTools =
    !workerLinked &&
    recipient.agent.environmentId === environmentId &&
    (source.author.kind === "user" ||
      (source.author.kind === "bot" &&
        source.author.agent.environmentId === environmentId &&
        room.members.every((member) => member.agent.environmentId === environmentId)));

  const policy = agentTools
    ? "Use your configured OpenClaw tools when the current request calls for action. For Bottega project work, use the t3code MCP with the project and environment identifiers below if available. Earlier read-only discussion messages do not describe this turn's tool policy."
    : "Discuss the visible information without tools. Do not claim to execute work.";
  const roster = room.members
    .map(
      (member) =>
        `${member.name.slice(0, 200)}: @${member.id} (OpenClaw agent: ${member.agent.agentId})`,
    )
    .join("\n");
  const context = [
    ...(room.settings?.purpose ? [`Room goal: ${room.settings.purpose}`] : []),
    ...(room.settings?.context ? [`Shared background: ${room.settings.context}`] : []),
    `Bottega environment ID: ${environmentId}`,
    ...(room.projectId
      ? [
          ...(projectTitle ? [`Bottega project: ${projectTitle.slice(0, 200)}`] : []),
          `Bottega project ID: ${room.projectId}`,
        ]
      : []),
    ...(room.workerThreadId ? [`Bottega thread ID: ${room.workerThreadId}`] : []),
  ].join("\n");
  const dispatch =
    room.settings?.autoDispatch === false
      ? "The room owner reviews Worker instructions before dispatch."
      : "T3 dispatches the proposal to the Worker automatically.";
  const prefix = `${policy} To hand the discussion to another participant, include the participant's exact @handle in your visible reply. You cannot invoke yourself.${workerLinked ? ` If a new Worker instruction is useful, propose it. ${dispatch}` : ""}\n\n${context}\n\nParticipants:\n${roster}\n\nRecent shared room messages:\n`;
  const quote = input.quote
    ? `\n\nQuoted message from ${input.quote.author.name.slice(0, 200)}:\n${input.quote.text.slice(0, 2000)}`
    : "";
  const suffix = `${quote}\n\nCurrent message from ${source.author.name.slice(0, 200)}:\n${source.text.slice(0, 16_000)}`;
  const historyBudget = Math.max(0, Math.min(28_000, 48_000 - prefix.length - suffix.length));
  const visible = historyBudget
    ? history
        .map((entry) => `${entry.author.name.slice(0, 200)}: ${entry.text.slice(0, 1500)}`)
        .join("\n")
        .slice(-historyBudget)
    : "";
  const base = {
    deliveryId: input.deliveryId,
    roomId: room.id,
    agentId: recipient.agent.agentId,
    title: room.title,
    text: prefix + visible + suffix,
  };
  return agentTools
    ? { ...base, workerLinked: false, policy: "agent-tools" }
    : { ...base, workerLinked, policy: "text-only" };
}

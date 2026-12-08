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
  const agentTools = recipient.agent.environmentId === environmentId;
  const projectName = projectTitle?.slice(0, 200);

  const invitation = workerLinked
    ? projectName
      ? `The user mentioned you in an Agent session in the Bottega project "${projectName}" and invited you to participate.`
      : "The user mentioned you in a Bottega Agent session and invited you to participate."
    : projectName
      ? `The user mentioned you in a Bottega collaboration room for project "${projectName}" and invited you to participate.`
      : "The user mentioned you in a Bottega collaboration room and invited you to participate.";
  const capabilities = agentTools
    ? "You can use your expertise, judgment, memory, skills, and normally available tools to help the user move the work forward."
    : "Use your expertise, judgment, memory, and skills to help the user move the work forward.";
  const introduction = `${invitation}\n\nThis ${workerLinked ? "session" : "conversation"} may already contain extensive context. Start with the user's instruction and recent messages, then review earlier discussion as needed. ${capabilities}`;
  const request = `User instruction:\n${source.text.slice(0, 16_000)}`;
  const sessionContext = [
    workerLinked ? "Related session:" : "Bottega context:",
    ...(room.projectId && projectName ? [`Bottega project: ${projectName}`] : []),
    ...(room.projectId ? [`Bottega project ID: ${room.projectId}`] : []),
    `Bottega environment ID: ${environmentId}`,
    ...(room.workerThreadId ? [`Bottega thread ID: ${room.workerThreadId}`] : []),
  ].join("\n");
  const roster = room.members
    .map(
      (member) =>
        `${member.name.slice(0, 200)}: @${member.id} (OpenClaw agent: ${member.agent.agentId})`,
    )
    .join("\n");
  const collaborationContext = [
    ...(room.settings?.purpose ? [`Room goal: ${room.settings.purpose}`] : []),
    ...(room.settings?.context ? [`Shared background: ${room.settings.context}`] : []),
    `Participants:\n${roster}`,
  ].join("\n\n");
  const beforeHistory = [
    introduction,
    request,
    sessionContext,
    `Current collaboration context:\n${collaborationContext}`,
  ].join("\n\n");
  const quote = input.quote
    ? `Quoted message from ${input.quote.author.name.slice(0, 200)}:\n${input.quote.text.slice(0, 2000)}`
    : "";
  const dispatch =
    room.settings?.autoDispatch === false
      ? "The room owner reviews Worker instructions before dispatch."
      : "Bottega dispatches the proposal to the Worker automatically.";
  const inspect = workerLinked
    ? agentTools
      ? "Using available Bottega MCP tools, first inspect the related session's status and details: the user's goal, current progress, established conclusions, active work, recent results, and unresolved questions. Review earlier messages, project files, or execution results when needed."
      : "Use the user's instruction and the supplied collaboration context to understand the related session's current state."
    : "Use the user's instruction and the supplied collaboration context to understand the current state.";
  const guidance = agentTools
    ? `Work:\n${inspect}\n\nDecide for yourself how best to respond and act. Use the session and project context already available before asking the user to repeat information. When work is needed, carry it forward and complete appropriate verification. Return your conclusions, completed work, important progress, and anything the user should know to the current conversation. To involve another participant, include the participant's exact @handle and a specific request.`
    : `Work:\n${inspect}\n\nContribute the most useful response you can from the visible information.${workerLinked ? ` If a new Worker instruction is useful, propose it. ${dispatch}` : ""} To involve another participant, include the participant's exact @handle and a specific request.`;
  const afterHistory = [quote, guidance].filter(Boolean).join("\n\n");
  const assemble = (historySection: string) =>
    [beforeHistory, historySection, afterHistory].filter(Boolean).join("\n\n");
  const historyHeader = "Recent shared room messages:\n";
  const historyBudget = Math.max(0, Math.min(28_000, 48_000 - assemble(historyHeader).length));
  const visible = historyBudget
    ? history
        .filter((entry) => entry.id !== source.id)
        .map((entry) => `${entry.author.name.slice(0, 200)}: ${entry.text.slice(0, 1500)}`)
        .join("\n")
        .slice(-historyBudget)
    : "";
  const text = assemble(visible ? historyHeader + visible : "");
  const base = {
    deliveryId: input.deliveryId,
    roomId: room.id,
    agentId: recipient.agent.agentId,
    title: room.title,
    text,
  };
  return agentTools
    ? { ...base, workerLinked: false, policy: "agent-tools" }
    : { ...base, workerLinked, policy: "text-only" };
}

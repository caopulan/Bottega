import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationReadScope, type CollaborationAgentRef } from "@renaissancemind/contracts";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { ClawAttention } from "../openclaw/OpenClawChat";
import { useClawDirectory } from "../openclaw/shared";

export function RoomTurnAttention({
  roomId,
  agent,
}: {
  roomId: string;
  agent: CollaborationAgentRef;
}) {
  const canRead = useEnvironmentScope(agent.environmentId, AuthOrchestrationReadScope);
  const directory = useClawDirectory(agent.environmentId, canRead);
  const sessionKey = `agent:${agent.agentId}:t3:group:${roomId}`;
  const connected =
    directory.data?.state === "ready" && directory.data.bindingId === agent.bindingId;
  const query = useEnvironmentQuery(
    connected
      ? serverEnvironment.openClawChat({
          environmentId: agent.environmentId,
          input: { agentId: agent.agentId, bindingId: agent.bindingId, sessionKey, limit: 1 },
        })
      : null,
  );
  const canAnswer = useAtomValue(
    serverEnvironment.openClawOperate.permissionAtom(agent.environmentId),
  );
  if (
    !canAnswer ||
    !connected ||
    !query.data ||
    (query.data.approvals.length === 0 && query.data.questions.length === 0)
  ) {
    return null;
  }
  return (
    <div className="grid min-w-0 gap-2 pt-1">
      <ClawAttention
        chat={query.data}
        target={{ env: agent.environmentId, agent, sessionKey, scopes: directory.data!.scopes }}
      />
    </div>
  );
}

export function RoomMemberModel({
  agent,
  sessionKey,
}: {
  agent: CollaborationAgentRef;
  sessionKey: string | null;
}) {
  const enabled = useAtomValue(
    serverEnvironment.configValueAtom(agent.environmentId),
  )?.openClawConversationControls;
  const allowed = useEnvironmentScope(agent.environmentId, AuthOrchestrationReadScope);
  const result = useEnvironmentQuery(
    enabled && allowed && sessionKey
      ? serverEnvironment.openClawControls({
          environmentId: agent.environmentId,
          input: { agentId: agent.agentId, bindingId: agent.bindingId, sessionKey },
        })
      : null,
  );
  const value = result.data;
  if (!value?.model) return null;
  return (
    <span className="block truncate text-2xs text-muted-foreground">
      {[value.model, value.effort].filter(Boolean).join(" · ")}
    </span>
  );
}

import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationReadScope,
  openClawAllows,
  type CollaborationAgentRef,
} from "@renaissancemind/contracts";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useEnvironmentScope } from "../../../state/session";
import { OpenClawApprovalCard } from "../openclaw/OpenClawApprovalCard";
import { QuestionForm } from "../openclaw/OpenClawChat";
import { Notice, useOpenClawCommand } from "../openclaw/controls";

export function RoomTurnAttention({
  roomId,
  agent,
}: {
  roomId: string;
  agent: CollaborationAgentRef;
}) {
  const canRead = useEnvironmentScope(agent.environmentId, AuthOrchestrationReadScope);
  const dir = useEnvironmentQuery(
    canRead
      ? serverEnvironment.openClawDirectory({ environmentId: agent.environmentId, input: {} })
      : null,
  );
  const sessionKey = `agent:${agent.agentId}:t3:group:${roomId}`;
  const connected = dir.data?.state === "ready" && dir.data.bindingId === agent.bindingId;
  const session = { bindingId: agent.bindingId, agentId: agent.agentId, sessionKey };
  const read = useEnvironmentQuery(
    connected
      ? serverEnvironment.openClawChat({
          environmentId: agent.environmentId,
          input: { ...session, limit: 1 },
        })
      : null,
  );
  const operate = useOpenClawCommand(agent.environmentId, serverEnvironment.openClawOperate);
  const allowed = useAtomValue(
    serverEnvironment.openClawOperate.permissionAtom(agent.environmentId),
  );
  const canAct = allowed && connected && operate.online && !operate.busy;
  const target = { ...session, ...(read.data?.sessionId && { sessionId: read.data.sessionId }) };
  if (
    !connected ||
    !read.data ||
    (read.data.questions.length === 0 && read.data.approvals.length === 0 && !operate.error)
  ) {
    return null;
  }
  return (
    <View className="gap-2 pt-1">
      {read.data.questions.map((q) => (
        <QuestionForm
          key={q.id}
          question={q}
          disabled={!canAct || !openClawAllows(dir.data!.scopes, "question")}
          submit={(answers, requestId) =>
            void operate.run({ ...target, kind: "question", id: q.id, requestId, answers })
          }
        />
      ))}
      {read.data.approvals.map((a) => (
        <OpenClawApprovalCard
          key={a.kind + a.id}
          approval={a}
          disabled={!canAct || !openClawAllows(dir.data!.scopes, "approval")}
          onDecide={(decision) =>
            void operate.run({
              ...target,
              kind: "approval",
              approvalKind: a.kind,
              id: a.id,
              decision,
              ...(a.runId && { runId: a.runId }),
            })
          }
        />
      ))}
      <Notice text={operate.error} />
    </View>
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
    <AppText numberOfLines={1} className="text-xs text-foreground-muted">
      {[value.model, value.effort].filter(Boolean).join(" · ")}
    </AppText>
  );
}

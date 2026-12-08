import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationReadScope,
  openClawAllows,
  type CollaborationLiveReply,
  type CollaborationAgentRef,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { Button } from "../../../components/ui/Button";
import { AppText } from "../../../components/ui/AppText";
import { uuidv4 } from "../../../lib/uuid";
import { serverEnvironment } from "../../../state/server";
import { useEnvironmentQuery } from "../../../state/query";
import { useEnvironmentScope } from "../../../state/session";
import { useVisibleSecondClock } from "../../threads/use-visible-second-clock";
import { OpenClawApprovalCard } from "../openclaw/OpenClawApprovalCard";
import { QuestionForm } from "../openclaw/OpenClawChat";
import { Notice, useOpenClawCommand } from "../openclaw/controls";

export function RoomActivity({
  env,
  roomId,
  reply,
  canStop,
}: {
  env: EnvironmentId;
  roomId: string;
  reply: CollaborationLiveReply;
  canStop: boolean;
}) {
  const gt = useGT(),
    now = useVisibleSecondClock(true);
  const { agent, name, memberId } = reply.author;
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
  const action = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  const allowed = useAtomValue(
    serverEnvironment.openClawOperate.permissionAtom(agent.environmentId),
  );
  const stopAllowed = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const canAct = allowed && connected && operate.online && !operate.busy;
  const target = { ...session, ...(read.data?.sessionId && { sessionId: read.data.sessionId }) };
  const quiet = !!reply.activityAt && now - reply.activityAt > 90_000;
  return (
    <View className="gap-1 rounded-lg border border-border p-2">
      <View className="flex-row items-center gap-2">
        <AppText numberOfLines={1} className="font-t3-medium text-xs">
          {name}
        </AppText>
        <AppText numberOfLines={1} className="min-w-0 flex-1 text-xs text-foreground-muted">
          {reply.tool ?? gt("Working…")}
          {reply.startedAt
            ? " · " +
              gt("{seconds}s", { seconds: Math.max(0, Math.floor((now - reply.startedAt) / 1000)) })
            : ""}
          {quiet ? " · " + gt("No recent update") : ""}
        </AppText>
        {canStop && stopAllowed && (
          <Button
            label={gt("Stop")}
            disabled={action.busy || !action.online}
            onPress={() => void action.run({ kind: "stop", roomId, memberId, requestId: uuidv4() })}
          />
        )}
      </View>
      {connected &&
        read.data?.questions.map((q) => (
          <QuestionForm
            key={q.id}
            question={q}
            disabled={!canAct || !openClawAllows(dir.data!.scopes, "question")}
            submit={(answers, requestId) =>
              void operate.run({ ...target, kind: "question", id: q.id, requestId, answers })
            }
          />
        ))}
      {connected &&
        read.data?.approvals.map((a) => (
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
      <Notice text={action.error || operate.error} />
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

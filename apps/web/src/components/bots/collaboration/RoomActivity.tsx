import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationReadScope,
  type CollaborationLiveReply,
  type CollaborationAgentRef,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useNowSecond } from "~/hooks/useNowSecond";
import { randomUUID } from "~/lib/utils";
import { Button } from "../../ui/button";
import { ClawAttention } from "../openclaw/OpenClawChat";
import { ClawNotice, useClawDirectory, useClawMutation } from "../openclaw/shared";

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
  const gt = useGT();
  const { agent, memberId, name } = reply.author;
  const now = useNowSecond();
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
  const cmd = useClawMutation(env, serverEnvironment.collaborationCommand);
  const canAnswer = useAtomValue(
    serverEnvironment.openClawOperate.permissionAtom(agent.environmentId),
  );
  const quiet = !!reply.activityAt && now - reply.activityAt > 90_000;
  return (
    <div className="grid min-w-0 gap-1 rounded-lg border border-border p-2 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <strong className="truncate">{name}</strong>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {reply.tool ?? gt("Working…")}
          {reply.startedAt
            ? " · " +
              gt("{seconds}s", { seconds: Math.max(0, Math.floor((now - reply.startedAt) / 1000)) })
            : ""}
          {quiet ? " · " + gt("No recent update") : ""}
        </span>
        {canStop && cmd.allowed && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={!cmd.online || cmd.busy}
            onClick={() =>
              void cmd.submit({ kind: "stop", roomId, memberId, requestId: randomUUID() })
            }
          >
            {gt("Stop")}
          </Button>
        )}
      </div>
      {canAnswer && connected && query.data && (
        <ClawAttention
          chat={query.data}
          target={{ env: agent.environmentId, agent, sessionKey, scopes: directory.data!.scopes }}
        />
      )}
      <ClawNotice message={cmd.error} />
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

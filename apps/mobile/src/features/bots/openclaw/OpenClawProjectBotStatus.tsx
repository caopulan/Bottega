import { useAtomValue } from "@effect/atom-react";
import { openClawAssignmentBotStatuses } from "@renaissancemind/client-runtime/botWork";
import {
  AuthOrchestrationReadScope,
  offersOpenClawBots,
  type EnvironmentId,
  type OpenClawAgentRef,
  type ThreadId,
} from "@renaissancemind/contracts";

import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useEnvironmentScope } from "../../../state/session";
import { BotStatusStrip } from "../BotStatusStrip";

export function OpenClawProjectBotStatus({
  env,
  threadId,
  onMention,
}: {
  env: EnvironmentId;
  threadId: ThreadId;
  onMention?: ((bot: typeof OpenClawAgentRef.Type) => void) | undefined;
}) {
  const configured = offersOpenClawBots(useAtomValue(serverEnvironment.configValueAtom(env)));
  const canRead = useEnvironmentScope(env, AuthOrchestrationReadScope);
  const feed = useEnvironmentQuery(
    configured && canRead
      ? serverEnvironment.openClawSource({ environmentId: env, input: { threadId } })
      : null,
  );
  return (
    <BotStatusStrip
      bots={openClawAssignmentBotStatuses(feed.data?.items ?? []).map((bot) => ({
        id: bot.key,
        name: bot.agentId,
        status: bot.status,
        ...(onMention && { mention: () => onMention(bot) }),
      }))}
    />
  );
}

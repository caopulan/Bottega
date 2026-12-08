import { useAtomValue } from "@effect/atom-react";
import { openClawAssignmentBotStatuses } from "@renaissancemind/client-runtime/botWork";
import {
  AuthOrchestrationReadScope,
  offersOpenClawBots,
  type EnvironmentId,
  type OpenClawAgentRef,
  type ThreadId,
} from "@renaissancemind/contracts";

import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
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
  const bots = openClawAssignmentBotStatuses(feed.data?.items ?? []);
  if (!bots.length) return null;
  return (
    <div className="mx-auto mb-1.5 w-full max-w-(--chat-content-max-width) px-3 sm:px-5">
      <BotStatusStrip
        bots={bots.map((bot) => ({
          id: bot.key,
          name: bot.agentId,
          status: bot.status,
          ...(onMention && { mention: () => onMention(bot) }),
        }))}
      />
    </div>
  );
}

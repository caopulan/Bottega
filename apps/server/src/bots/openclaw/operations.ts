import type { OpenClawAgent } from "@t3tools/contracts";
import { makeConversations } from "./conversations.ts";
import { makeManagement } from "./management.ts";
import { readRoster, type GatewayRequest } from "./wire.ts";

export { openClawChatEvent, openClawSessionKey } from "./conversations.ts";

export function makeOpenClawOperations(request: GatewayRequest, scopes: () => readonly string[]) {
  async function agents(): Promise<ReadonlyArray<typeof OpenClawAgent.Type>> {
    const { agents } = await readRoster(request);
    return agents.map((a) => ({ id: a.id, name: a.identity?.name || a.name || a.id }));
  }
  const conversations = makeConversations(request, scopes);
  const management = makeManagement(
    request,
    async (agentId, workspace) =>
      (
        await conversations.ensureSession({
          agentId,
          cwd: workspace,
          requestId: workspace,
          prefix: "skills",
        })
      ).sessionKey,
  );
  return { agents, ...conversations, ...management };
}

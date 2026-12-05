import { type OpenClawConfigure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { makeConversations } from "./conversations.ts";
import { makeManagement } from "./management.ts";
import { invalid, read, readRoster, type GatewayRequest } from "./wire.ts";

const CreatedAgent = Schema.Struct({ ok: Schema.Literal(true), agentId: Schema.String });

export { openClawChatEvent, openClawSessionKey } from "./conversations.ts";

export function makeOpenClawOperations(request: GatewayRequest, scopes: () => readonly string[]) {
  async function agents() {
    const { agents, scope, mainKey } = await readRoster(request);
    return agents.map((a) => ({
      id: a.id,
      name: a.identity?.name || a.name || a.id,
      mainSessionKey: scope === "global" ? "global" : `agent:${a.id}:${mainKey}`,
    }));
  }
  const conversations = makeConversations(request, scopes);
  async function createAgent(
    input: Extract<typeof OpenClawConfigure.Type, { kind: "createAgent" }>,
  ) {
    const result = read(
      CreatedAgent,
      await request("agents.create", {
        agentId: input.agentId,
        name: input.name ?? input.agentId,
      }),
    );
    if (result.agentId !== input.agentId) throw invalid("conflict");
  }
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
  return { agents, createAgent, ...conversations, ...management };
}

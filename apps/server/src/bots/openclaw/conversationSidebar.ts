import type { OpenClawAgentRef, OpenClawOrganizeConversation } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export const makeConversationSidebar = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const list = Effect.fn("OpenClawConversationSidebar.list")(function* (
    agent: typeof OpenClawAgentRef.Type,
  ) {
    const rows = yield* sql<{ session_key: string; pinned: number | null; settled: number }>`
      SELECT session_key, pinned, settled FROM openclaw_conversation_sidebar
      WHERE binding_id=${agent.bindingId} AND agent_id=${agent.agentId}`;
    return rows.map((row) => ({
      key: row.session_key,
      pinned: row.pinned === null ? null : !!row.pinned,
      settled: !!row.settled,
    }));
  });
  const organize = Effect.fn("OpenClawConversationSidebar.organize")(function* (
    input: typeof OpenClawOrganizeConversation.Type,
  ) {
    const { action, bindingId, agentId, sessionKey } = input;
    const pins = action === "pin" || action === "unpin";
    const column = sql(pins ? "pinned" : "settled");
    const value = action === "pin" || action === "settle" ? 1 : 0;
    yield* sql`INSERT INTO openclaw_conversation_sidebar (binding_id, agent_id, session_key, ${column})
      VALUES (${bindingId}, ${agentId}, ${sessionKey}, ${value})
      ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET ${column}=${value}`;
  });
  return { list, organize };
});

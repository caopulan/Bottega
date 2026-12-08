import type {
  OpenClawAgentRef,
  OpenClawOrganizeConversation,
  OpenClawSessionRef,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

type SessionRef = typeof OpenClawSessionRef.Type;

export const makeConversationSidebar = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const list = Effect.fn("OpenClawConversationSidebar.list")(function* (
    agent: typeof OpenClawAgentRef.Type,
  ) {
    const rows = yield* sql<{
      session_key: string;
      pinned: number | null;
      settled: number;
      title: string | null;
    }>`
      SELECT session_key, pinned, settled, title FROM openclaw_conversation_sidebar
      WHERE binding_id=${agent.bindingId} AND agent_id=${agent.agentId}`;
    return rows.map((row) => ({
      key: row.session_key,
      pinned: row.pinned === null ? null : !!row.pinned,
      settled: !!row.settled,
      ...(row.title ? { title: row.title } : {}),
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
  const titleEligible = Effect.fn("OpenClawConversationSidebar.titleEligible")(function* (
    ref: SessionRef,
  ) {
    const [row] = yield* sql<{ title_source: string | null }>`
      SELECT title_source FROM openclaw_conversation_sidebar
      WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey}`;
    return row === undefined || row.title_source === null;
  });
  const getTitle = Effect.fn("OpenClawConversationSidebar.getTitle")(function* (ref: SessionRef) {
    const [row] = yield* sql<{ title: string | null }>`
      SELECT title FROM openclaw_conversation_sidebar
      WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey}`;
    return row?.title ?? null;
  });
  const setTitle = Effect.fn("OpenClawConversationSidebar.setTitle")(function* (
    ref: SessionRef,
    title: string,
    source: "auto" | "manual",
    onlyIfAutoEligible = false,
  ) {
    if (onlyIfAutoEligible) {
      const rows = yield* sql<{ title_source: string | null }>`
        INSERT INTO openclaw_conversation_sidebar (binding_id, agent_id, session_key, title, title_source)
        VALUES (${ref.bindingId}, ${ref.agentId}, ${ref.sessionKey}, ${title}, ${source})
        ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
          title=CASE WHEN title_source IS NULL THEN excluded.title ELSE title END,
          title_source=CASE WHEN title_source IS NULL THEN excluded.title_source ELSE title_source END
        RETURNING title_source`;
      return rows[0]?.title_source === source;
    }
    yield* sql`
      INSERT INTO openclaw_conversation_sidebar (binding_id, agent_id, session_key, title, title_source)
      VALUES (${ref.bindingId}, ${ref.agentId}, ${ref.sessionKey}, ${title}, ${source})
      ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
        title=excluded.title, title_source=excluded.title_source`;
    return true;
  });
  return { list, organize, titleEligible, getTitle, setTitle };
});

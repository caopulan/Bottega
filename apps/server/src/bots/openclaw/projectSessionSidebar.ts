import {
  OpenClawError,
  type OpenClawProjectSessionSettle,
  type OpenClawSessionRef,
} from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

type SessionRef = typeof OpenClawSessionRef.Type;

export const makeProjectSessionSidebar = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const recordSend = Effect.fn("OpenClawProjectSessionSidebar.recordSend")(function* (
    ref: SessionRef,
    requestId: string,
    at: number,
  ) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const inserted = yield* sql`INSERT INTO openclaw_project_session_sends
          (binding_id, agent_id, session_key, request_id)
          SELECT ${ref.bindingId}, ${ref.agentId}, ${ref.sessionKey}, ${requestId}
          WHERE EXISTS (SELECT 1 FROM openclaw_project_assignments
            WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey})
          ON CONFLICT DO NOTHING RETURNING request_id`;
        if (inserted.length === 0) return;
        yield* sql`INSERT INTO openclaw_project_session_sidebar
          (binding_id, agent_id, session_key, latest_user_message_at)
          VALUES(${ref.bindingId}, ${ref.agentId}, ${ref.sessionKey}, ${at})
          ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
            latest_user_message_at=MAX(COALESCE(latest_user_message_at, 0), excluded.latest_user_message_at),
            settled_at=CASE WHEN settled_at < excluded.latest_user_message_at THEN NULL ELSE settled_at END`;
      }),
    );
  });

  const setSettled = Effect.fn("OpenClawProjectSessionSidebar.setSettled")(function* (
    input: typeof OpenClawProjectSessionSettle.Type,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const rows = yield* sql`INSERT INTO openclaw_project_session_sidebar
      (binding_id, agent_id, session_key, settled_at, unsettled_at)
      SELECT ${input.bindingId}, ${input.agentId}, ${input.sessionKey},
        ${input.settled ? now : null}, ${input.settled ? null : now}
      WHERE EXISTS (SELECT 1 FROM openclaw_project_assignments
        WHERE binding_id=${input.bindingId} AND agent_id=${input.agentId} AND session_key=${input.sessionKey})
      ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
        settled_at=CASE WHEN ${input.settled} THEN COALESCE(settled_at, excluded.settled_at) ELSE NULL END,
        unsettled_at=CASE WHEN ${input.settled} THEN NULL ELSE COALESCE(unsettled_at, excluded.unsettled_at) END
      RETURNING session_key`;
    if (rows.length === 0) return yield* new OpenClawError({ reason: "missing" });
  });

  return { recordSend, setSettled };
});

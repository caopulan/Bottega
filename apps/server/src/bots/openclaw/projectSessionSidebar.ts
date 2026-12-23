import {
  OpenClawError,
  type OpenClawProjectSessionSettle,
  type OpenClawSessionRef,
  type ProjectId,
} from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

type SessionRef = typeof OpenClawSessionRef.Type;

export const makeProjectSessionSidebar = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const existsInProjectTables = (ref: SessionRef) => sql`(
    EXISTS (SELECT 1 FROM openclaw_project_sessions
      WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey})
    OR EXISTS (SELECT 1 FROM openclaw_project_assignments
      WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey})
  )`;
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
          WHERE ${existsInProjectTables(ref)}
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
      WHERE ${existsInProjectTables(input)}
      ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
        settled_at=CASE WHEN ${input.settled} THEN COALESCE(settled_at, excluded.settled_at) ELSE NULL END,
        unsettled_at=CASE WHEN ${input.settled} THEN NULL ELSE COALESCE(unsettled_at, excluded.unsettled_at) END
      RETURNING session_key`;
    if (rows.length === 0) return yield* new OpenClawError({ reason: "missing" });
  });

  const projectInfo = Effect.fn("OpenClawProjectSessionSidebar.projectInfo")(function* (
    ref: SessionRef,
  ) {
    const [row] = yield* sql<{
      project_id: ProjectId;
      title: string | null;
      title_source: string | null;
    }>`SELECT p.project_id, s.title, s.title_source
      FROM (
        SELECT binding_id, agent_id, session_key, project_id, 0 AS priority FROM openclaw_project_sessions
        WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey}
        UNION ALL
        SELECT binding_id, agent_id, session_key, project_id, 1 AS priority FROM openclaw_project_assignments
        WHERE binding_id=${ref.bindingId} AND agent_id=${ref.agentId} AND session_key=${ref.sessionKey}
      ) p
      LEFT JOIN openclaw_project_session_sidebar s USING (binding_id, agent_id, session_key)
      ORDER BY p.priority ASC
      LIMIT 1`;
    return row ?? null;
  });

  const setTitle = Effect.fn("OpenClawProjectSessionSidebar.setTitle")(function* (
    ref: SessionRef,
    title: string,
    source: "auto" | "manual",
    onlyIfAutoEligible = false,
  ) {
    if (onlyIfAutoEligible) {
      const rows = yield* sql<{ title_source: string | null }>`
        INSERT INTO openclaw_project_session_sidebar (binding_id, agent_id, session_key, title, title_source)
        SELECT ${ref.bindingId}, ${ref.agentId}, ${ref.sessionKey}, ${title}, ${source}
        WHERE ${existsInProjectTables(ref)}
        ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
          title=CASE WHEN title_source IS NULL THEN excluded.title ELSE title END,
          title_source=CASE WHEN title_source IS NULL THEN excluded.title_source ELSE title_source END
        RETURNING title_source`;
      return rows[0]?.title_source === source;
    }
    const rows = yield* sql`
      INSERT INTO openclaw_project_session_sidebar (binding_id, agent_id, session_key, title, title_source)
      SELECT ${ref.bindingId}, ${ref.agentId}, ${ref.sessionKey}, ${title}, ${source}
      WHERE ${existsInProjectTables(ref)}
      ON CONFLICT(binding_id, agent_id, session_key) DO UPDATE SET
        title=excluded.title, title_source=excluded.title_source
      RETURNING session_key`;
    return rows.length > 0;
  });

  return { recordSend, setSettled, projectInfo, setTitle };
});

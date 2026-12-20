import type { OpenClawDirectoryAgent } from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HookSession } from "./hookReports.ts";
import { flag, integer, read, text, type GatewayRequest } from "./wire.ts";

const Session = Schema.Struct({
  ...HookSession.fields,
  unread: flag,
  hasActiveRun: flag,
  activeRunIds: Schema.optional(Schema.Array(Schema.String)),
  status: text,
  lastReadAt: integer,
  updatedAt: integer,
  lastActivityAt: integer,
  lastInteractionAt: integer,
  endedAt: integer,
  suppressErrorNotice: flag,
});
const Page = Schema.Struct({ sessions: Schema.Array(Session), hasMore: flag, nextOffset: integer });
const readEvent = Schema.decodeUnknownOption(Schema.Struct({ session: Session }));
type Status = NonNullable<OpenClawDirectoryAgent["mainStatus"]>;

export function hasOpenClawFailureNotice(row: {
  readonly status?: string | null | undefined;
  readonly suppressErrorNotice?: boolean | null | undefined;
  readonly lastReadAt?: number | null | undefined;
  readonly updatedAt?: number | null | undefined;
  readonly endedAt?: number | null | undefined;
}) {
  return (
    (row.status === "failed" || row.status === "timeout") &&
    !row.suppressErrorNotice &&
    (row.lastReadAt == null || (row.endedAt ?? row.updatedAt ?? 0) > row.lastReadAt)
  );
}

export function makeOpenClawActivity() {
  const sessions = new Map<string, Map<string, Status>>();
  const projectTimes = new Map<string, { updatedAt: number; lastInteractionAt: number }>();
  function update(row: typeof Session.Type) {
    const agent = row.agentId ?? /^agent:([^:]+):/.exec(row.key)?.[1];
    if (!agent) return;
    if (row.key.includes(":t3-project-")) {
      const previous = projectTimes.get(row.key);
      const lastInteractionAt = Math.max(
        row.lastInteractionAt ?? 0,
        previous?.lastInteractionAt ?? 0,
      );
      projectTimes.set(row.key, {
        updatedAt: Math.max(
          row.lastActivityAt ?? row.updatedAt ?? 0,
          previous?.updatedAt ?? 0,
          lastInteractionAt,
        ),
        lastInteractionAt,
      });
    }
    const entries = sessions.get(agent);
    const active = row.hasActiveRun || row.activeRunIds?.length;
    const failed = hasOpenClawFailureNotice(row);
    const unread = row.unread === true && row.status !== "failed" && row.status !== "timeout";
    if (row.archived || !(active || failed || unread)) {
      entries?.delete(row.key);
      if (!entries?.size) sessions.delete(agent);
      return;
    }
    const byKey = entries ?? new Map<string, Status>();
    byKey.set(row.key, active ? "running" : failed ? "failed" : "unread");
    if (!entries) sessions.set(agent, byKey);
  }
  return {
    async load(request: GatewayRequest, observe?: (session: typeof HookSession.Type) => void) {
      sessions.clear();
      projectTimes.clear();
      let offset = 0;
      for (;;) {
        const page = read(
          Page,
          await request("sessions.list", {
            source: "agent-roster",
            rowMode: "compact",
            includeGlobal: true,
            archived: false,
            limit: 200,
            offset,
          }),
        );
        for (const row of page.sessions) {
          update(row);
          observe?.(row);
        }
        const next = page.nextOffset ?? offset + page.sessions.length;
        if (!page.hasMore || next <= offset) return;
        offset = next;
      }
    },
    apply(payload: unknown, observe?: (session: typeof HookSession.Type) => void) {
      const event = readEvent(payload);
      if (Option.isNone(event)) return false;
      update(event.value.session);
      observe?.(event.value.session);
      return true;
    },
    sessionStatus(agentId: string, sessionKey: string) {
      return sessions.get(agentId)?.get(sessionKey);
    },
    sessionTimes(_agentId: string, sessionKey: string) {
      return projectTimes.get(sessionKey);
    },
    agentRunning(agentId: string) {
      return [...(sessions.get(agentId)?.values() ?? [])].some((status) => status === "running");
    },
  };
}

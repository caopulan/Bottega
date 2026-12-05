import type { OpenClawDirectoryAgent } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { flag, integer, read, text, type GatewayRequest } from "./wire.ts";

const Session = Schema.Struct({
  key: Schema.String,
  agentId: text,
  archived: flag,
  unread: flag,
  hasActiveRun: flag,
  activeRunIds: Schema.optional(Schema.Array(Schema.String)),
  lastActivityAt: integer,
  updatedAt: integer,
});
const Page = Schema.Struct({ sessions: Schema.Array(Session), hasMore: flag, nextOffset: integer });
const readEvent = Schema.decodeUnknownOption(Schema.Struct({ session: Session }));
type Activity = NonNullable<OpenClawDirectoryAgent["activity"]>;
type Entry = Activity & { at: number };

export function makeOpenClawActivity() {
  const sessions = new Map<string, Map<string, Entry>>();
  function update(row: typeof Session.Type) {
    const agent = row.agentId ?? /^agent:([^:]+):/.exec(row.key)?.[1];
    if (!agent) return;
    const entries = sessions.get(agent);
    const active = row.hasActiveRun || row.activeRunIds?.length;
    if (row.archived || !(active || row.unread)) {
      entries?.delete(row.key);
      if (!entries?.size) sessions.delete(agent);
      return;
    }
    const byKey = entries ?? new Map<string, Entry>();
    byKey.set(row.key, {
      kind: active ? "running" : "unread",
      sessionKey: row.key,
      at: row.lastActivityAt ?? row.updatedAt ?? 0,
    });
    if (!entries) sessions.set(agent, byKey);
  }
  return {
    async load(request: GatewayRequest) {
      sessions.clear();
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
        for (const row of page.sessions) update(row);
        const next = page.nextOffset ?? offset + page.sessions.length;
        if (!page.hasMore || next <= offset) return;
        offset = next;
      }
    },
    apply(payload: unknown) {
      const event = readEvent(payload);
      if (Option.isNone(event)) return false;
      update(event.value.session);
      return true;
    },
    sessionStatus(agentId: string, sessionKey: string) {
      return sessions.get(agentId)?.get(sessionKey)?.kind;
    },
    forAgent(agentId: string): Activity | undefined {
      let pick: Entry | undefined;
      for (const entry of sessions.get(agentId)?.values() ?? []) {
        if (!pick || (entry.kind === pick.kind ? entry.at > pick.at : entry.kind === "running"))
          pick = entry;
      }
      return pick && { kind: pick.kind, sessionKey: pick.sessionKey };
    },
  };
}

import { Link } from "@tanstack/react-router";
import { openClawSessionRows } from "@t3tools/client-runtime/openClawChat";
import { openClawAllows, type OpenClawDirectoryAgent } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { HouseIcon, MessageSquareIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import {
  agentSearch,
  ClawNotice,
  ClawActivity,
  ClawPages,
  type AgentTarget,
  type AgentView,
  useClawMutation,
} from "./shared";

export function OpenClawSessionList({
  target,
  mainKey,
  mainStatus,
  scopes,
  selected,
  panel,
  onOpen,
}: {
  target: AgentTarget;
  mainKey: string;
  mainStatus?: OpenClawDirectoryAgent["mainStatus"];
  scopes: readonly string[];
  selected?: string | undefined;
  panel?: AgentView | undefined;
  onOpen: (session: string) => void;
}) {
  const gt = useGT();

  const [offset, setOffset] = useState(0);
  const [requestId, setRequestId] = useState(randomUUID);
  const size = 12;
  const sessions = useEnvironmentQuery(
    serverEnvironment.openClawSessions({
      environmentId: target.env,
      input: { ...target.agent, offset, limit: size },
    }),
  );
  const create = useClawMutation(target.env, serverEnvironment.openClawOperate);
  return (
    <div className="min-w-0">
      <nav aria-label={gt("Conversations")}>
        {openClawSessionRows(mainKey, sessions.data?.sessions ?? [], mainStatus).map((s) => {
          const Icon = s.key === mainKey ? HouseIcon : MessageSquareIcon;
          return (
            <Link
              key={s.key}
              to="/bots"
              search={agentSearch(target, s.key, panel)}
              title={s.title || s.key}
              aria-current={s.key === selected ? "page" : undefined}
              onClick={(e) => {
                if (!e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey) {
                  e.preventDefault();
                  onOpen(s.key);
                }
              }}
              className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent aria-[current=page]:bg-accent"
            >
              <Icon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{s.title || gt("New conversation")}</span>
              {(s.active || s.unread) && <ClawActivity status={s.active ? "running" : "unread"} />}
            </Link>
          );
        })}
      </nav>
      <ClawNotice message={sessions.error || create.error} />
      <ClawPages
        size={size}
        offset={offset}
        hasMore={sessions.data?.hasMore ?? false}
        setOffset={setOffset}
      />
      {create.allowed && openClawAllows(scopes, "chat") && (
        <Button
          size="xs"
          variant="ghost"
          disabled={!create.online || create.busy}
          onClick={() =>
            void create.submit({ kind: "create", ...target.agent, requestId }, (receipt) => {
              setRequestId(randomUUID());
              onOpen(receipt.sessionKey);
            })
          }
        >
          <PlusIcon />
          {gt("New conversation")}
        </Button>
      )}
    </div>
  );
}

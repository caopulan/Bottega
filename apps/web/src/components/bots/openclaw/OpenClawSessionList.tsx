import { Link } from "@tanstack/react-router";
import { openClawSessionRows } from "@t3tools/client-runtime/openClawChat";
import { openClawAllows, type OpenClawDirectoryAgent } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  HouseIcon,
  MessageSquareIcon,
  PlusIcon,
} from "lucide-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { Button } from "../../ui/button";
import { Spinner } from "../../ui/spinner";
import {
  agentSearch,
  ClawNotice,
  type AgentTarget,
  type AgentView,
  useClawMutation,
} from "./shared";

function SessionTime({ at }: { at: number }) {
  const resolve = useMessages();
  const format = useClientSettings((settings) => settings.timestampFormat);
  const date = new Date(at);
  if (at <= 0 || !Number.isFinite(date.getTime())) return null;
  const iso = date.toJSON();
  return (
    <time dateTime={iso} className="ml-auto shrink-0 tabular-nums">
      {formatDayAwareTimestamp(iso, format, undefined, undefined, resolve)}
    </time>
  );
}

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
  const canCreate = create.allowed && openClawAllows(scopes, "chat");
  const hasMore = sessions.data?.hasMore ?? false;
  return (
    <div className="grid min-w-0 gap-3">
      {canCreate && (
        <Button
          size="sm"
          variant="outline"
          className="w-full"
          disabled={!create.online || create.busy}
          aria-busy={create.busy || undefined}
          onClick={() =>
            void create.submit({ kind: "create", ...target.agent, requestId }, (receipt) => {
              setRequestId(randomUUID());
              setOffset(0);
              onOpen(receipt.sessionKey);
            })
          }
        >
          {create.busy ? <Spinner size="sm" /> : <PlusIcon />}
          {gt("New conversation")}
        </Button>
      )}
      <ClawNotice message={create.error} />
      <nav aria-label={gt("Conversations")} className="grid gap-1">
        {openClawSessionRows(mainKey, sessions.data?.sessions ?? [], mainStatus).map((s) => {
          const Icon = s.key === mainKey ? HouseIcon : MessageSquareIcon;
          const current = s.key === selected;
          const title =
            s.key === mainKey
              ? gt("Main", { $context: "main OpenClaw conversation" })
              : s.title || gt("New conversation");
          return (
            <Link
              key={s.key}
              to="/bots"
              search={agentSearch(target, s.key, panel)}
              title={title}
              aria-current={current ? "page" : undefined}
              onClick={(e) => {
                if (!e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey) {
                  e.preventDefault();
                  onOpen(s.key);
                }
              }}
              className="group flex min-w-0 items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none transition-colors hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-accent"
            >
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground group-aria-[current=page]:bg-background/70 group-aria-[current=page]:text-foreground">
                <Icon className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
                  {current && (
                    <CheckIcon
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  )}
                </span>
                <span className="mt-0.5 flex min-h-4 items-center gap-2 text-xs text-muted-foreground">
                  {s.active ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-info-foreground">
                      <span className="size-1.5 rounded-full bg-current" />
                      {gt("Running")}
                    </span>
                  ) : (
                    s.unread && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-success-foreground">
                        <span className="size-1.5 rounded-full bg-current" />
                        {gt("New message")}
                      </span>
                    )
                  )}
                  <SessionTime at={s.updatedAt} />
                </span>
              </span>
            </Link>
          );
        })}
      </nav>
      <ClawNotice
        message={sessions.error || (!sessions.data && sessions.isPending ? gt("Loading…") : null)}
      />
      {(offset > 0 || hasMore) && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
          <Button
            size="xs"
            variant="ghost"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - size))}
          >
            <ChevronLeftIcon />
            {gt("Previous")}
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            {gt("Page {page}", { page: offset / size + 1 })}
          </span>
          <Button
            size="xs"
            variant="ghost"
            disabled={!hasMore}
            onClick={() => setOffset(offset + size)}
          >
            {gt("Next")}
            <ChevronRightIcon />
          </Button>
        </div>
      )}
    </div>
  );
}

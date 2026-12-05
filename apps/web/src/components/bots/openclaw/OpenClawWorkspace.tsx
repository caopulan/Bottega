import { Link, useNavigate } from "@tanstack/react-router";
import { openClawAllows } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ChevronRightIcon,
  ListIcon,
  MessageSquareIcon,
  PlusIcon,
  SettingsIcon,
} from "lucide-react";
import { useState } from "react";

import { WorkspacePageHeader } from "../../WorkspacePageHeader";
import { isElectron } from "~/env";
import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import { ClawAvatar } from "./OpenClawDirectory";
import { ClawBack, ClawState, OpenClawConnection, OpenClawConsole } from "./OpenClawConnection";
import type { OpenClawMessageDraft } from "@t3tools/client-runtime/openClawChat";
import { OpenClawChatView } from "./OpenClawChat";
import { OpenClawFiles, OpenClawJobsView } from "./OpenClawManagement";
import {
  agentSearch,
  ClawNotice,
  ClawPages,
  type AgentTarget,
  type AgentView,
  useClawDirectory,
  useClawMutation,
} from "./shared";

function ClawSessionList({
  target,
  selected,
  scopes,
  onOpen,
  onSelect,
}: {
  target: AgentTarget;
  selected?: string | undefined;
  scopes: readonly string[];
  onOpen: (key: string) => void;
  onSelect: () => void;
}) {
  const gt = useGT();
  const [offset, setOffset] = useState(0);
  const [requestId, setRequestId] = useState(randomUUID);
  const sessions = useEnvironmentQuery(
    serverEnvironment.openClawSessions({
      environmentId: target.env,
      input: { ...target.agent, offset, limit: 25 },
    }),
  );
  const create = useClawMutation(target.env, serverEnvironment.openClawOperate);
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-1 px-1">
        <h2 className="text-sm font-medium">{gt("Conversations")}</h2>
        {create.allowed && openClawAllows(scopes, "chat") && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt("New conversation")}
            disabled={create.busy}
            onClick={() =>
              void create.submit({ kind: "create", ...target.agent, requestId }, (r) => {
                setRequestId(randomUUID());
                onOpen(r.sessionKey);
              })
            }
          >
            <PlusIcon />
          </Button>
        )}
      </div>
      <ClawNotice message={sessions.error || create.error} />
      <nav aria-label={gt("Conversations")} className="min-h-0 overflow-y-auto">
        {sessions.data?.sessions.map((s) => (
          <Link
            key={s.key}
            to="/bots"
            search={agentSearch(target, s.key)}
            title={s.title || s.key}
            aria-current={s.key === selected ? "page" : undefined}
            onClick={onSelect}
            className="flex min-w-0 items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-accent aria-[current=page]:bg-accent"
          >
            <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="flex-1 truncate">{s.title || gt("New conversation")}</span>
            {s.active && (
              <span
                aria-label={gt("Running")}
                className="size-1.5 shrink-0 rounded-full bg-primary"
              />
            )}
          </Link>
        ))}
      </nav>
      {sessions.data?.sessions.length === 0 && <ClawNotice message={gt("No conversations yet.")} />}
      <ClawPages
        size={25}
        offset={offset}
        hasMore={sessions.data?.hasMore ?? false}
        setOffset={setOffset}
      />
    </div>
  );
}

export function OpenClawWorkspace(
  props: AgentTarget & { conversation?: string | undefined; panel?: AgentView | undefined },
) {
  const { env, agent, conversation, panel = "chats" } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const directory = useClawDirectory(env);
  const [configure, setConfigure] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, OpenClawMessageDraft>>(() => new Map());
  const state = directory.data;
  const currentAgent = state?.agents.find((a) => a.id === agent.agentId);
  const connected = state?.bindingId === agent.bindingId && state.state === "ready";
  const scope = state?.scopes ?? [];
  const open = (key: string) => {
    setListOpen(false);
    void navigate({ to: "/bots", search: agentSearch(props, key) });
  };
  const tabs: readonly { id: AgentView; title: string }[] = [
    { id: "chats", title: gt("Chats") },
    { id: "memory", title: gt("Memory") },
    { id: "skills", title: gt("Skills") },
    { id: "automations", title: gt("Automations") },
  ];
  return (
    <main className="@container flex h-full min-h-0 flex-1 flex-col">
      <WorkspacePageHeader electron={isElectron} className="gap-2 border-b border-border">
        <ClawBack env={env} />
        <ChevronRightIcon className="size-3 text-muted-foreground" />
        <ClawAvatar small />
        <h1 className="min-w-0 flex-1 truncate font-semibold">
          {currentAgent?.name ?? agent.agentId}
        </h1>
        {state && (
          <>
            <ClawState env={env} directory={state} compact />
            <OpenClawConsole env={env} directory={state} compact />
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("OpenClaw connection")}
              onClick={() => setConfigure(true)}
            >
              <SettingsIcon />
            </Button>
          </>
        )}
      </WorkspacePageHeader>
      {configure && state && (
        <OpenClawConnection env={env} directory={state} close={() => setConfigure(false)} />
      )}
      {!connected || !currentAgent || directory.error ? (
        <div className="p-5">
          <ClawNotice
            message={
              directory.error ||
              (state?.bindingId && state.bindingId !== agent.bindingId
                ? gt("This Gateway connection has changed. Select an assistant from Bots.")
                : state?.state === "ready"
                  ? gt("This assistant is no longer available.")
                  : state?.detail ||
                    (state
                      ? gt("Connect the OpenClaw Gateway to open this conversation.")
                      : gt("Loading…")))
            }
          />
        </div>
      ) : (
        <>
          <nav
            aria-label={gt("Bot workspace")}
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-3"
          >
            {tabs.map((t) => (
              <Link
                key={t.id}
                to="/bots"
                search={agentSearch(props, conversation, t.id)}
                aria-current={t.id === panel ? "page" : undefined}
                className="border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
              >
                {t.title}
              </Link>
            ))}
          </nav>
          {panel === "chats" ? (
            <div className="flex min-h-0 flex-1">
              <aside
                className={`min-h-0 w-56 shrink-0 overflow-auto border-r border-border p-3 ${conversation && !listOpen ? "hidden @min-[640px]:block" : "max-w-full @max-[639px]:w-full"}`}
              >
                <ClawSessionList
                  target={props}
                  scopes={scope}
                  selected={conversation}
                  onOpen={open}
                  onSelect={() => setListOpen(false)}
                />
              </aside>
              <section
                className={`flex min-h-0 min-w-0 flex-1 flex-col ${listOpen || !conversation ? "@max-[639px]:hidden" : ""}`}
              >
                {conversation ? (
                  <>
                    <div className="border-b border-border px-2 py-1 @min-[640px]:hidden">
                      <Button size="sm" variant="ghost" onClick={() => setListOpen(true)}>
                        <ListIcon />
                        {gt("Conversations")}
                      </Button>
                    </div>
                    <OpenClawChatView
                      key={conversation}
                      env={env}
                      agent={agent}
                      sessionKey={conversation}
                      draft={drafts.get(conversation)}
                      changeDraft={(nextDraft, expectedRequest) =>
                        setDrafts((previous) => {
                          if (
                            expectedRequest &&
                            previous.get(conversation)?.requestId !== expectedRequest
                          )
                            return previous;
                          const next = new Map(previous);
                          if (nextDraft) next.set(conversation, nextDraft);
                          else next.delete(conversation);
                          return next;
                        })
                      }
                      scopes={scope}
                    />
                  </>
                ) : (
                  <div className="m-auto p-4 text-center text-sm text-muted-foreground">
                    {gt("Select a conversation or start a new one.")}
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto scrollbar-gutter-both">
              <div className="mx-auto grid w-full max-w-3xl gap-4 p-4 sm:p-6">
                {panel === "automations" ? (
                  <OpenClawJobsView {...props} scopes={scope} />
                ) : (
                  <OpenClawFiles key={panel} {...props} scopes={scope} view={panel} />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}

import { Link } from "@tanstack/react-router";
import {
  openClawMainSessionKey,
  openClawProjectName,
  type OpenClawMessageDraft,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react";
import { ChevronRightIcon, ListIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { WorkspacePageHeader } from "../../WorkspacePageHeader";
import { isElectron } from "~/env";
import { Button } from "../../ui/button";
import { ClawAvatar } from "./OpenClawDirectory";
import { ClawBack, ClawState, OpenClawConnection, OpenClawConsole } from "./OpenClawConnection";
import { Popover, PopoverTrigger, PopoverPopup } from "../../ui/popover";
import { OpenClawSessionList } from "./OpenClawSessionList";
import { OpenClawChatView } from "./OpenClawChat";
import { OpenClawFiles, OpenClawJobsView } from "./OpenClawManagement";
import {
  agentSearch,
  ClawNotice,
  type AgentTarget,
  type AgentView,
  useClawDirectory,
} from "./shared";

export function OpenClawWorkspace(
  props: AgentTarget & { conversation?: string | undefined; panel?: AgentView | undefined },
) {
  const { env, agent, panel = "chats" } = props;
  const gt = useGT();
  const directory = useClawDirectory(env);
  const [configure, setConfigure] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, OpenClawMessageDraft>>(() => new Map());
  const state = directory.data;
  const currentAgent = state?.agents.find((a) => a.id === agent.agentId);
  const mainKey = openClawMainSessionKey(currentAgent ?? { id: agent.agentId });
  const conversation = props.conversation ?? mainKey;
  const connected = state?.bindingId === agent.bindingId && state.state === "ready";
  const scope = state?.scopes ?? [];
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
          {currentAgent ? openClawProjectName(currentAgent) : agent.agentId}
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
            {panel === "chats" && (
              <div className="ml-auto flex items-center">
                <Popover open={listOpen} onOpenChange={setListOpen}>
                  <PopoverTrigger
                    aria-label={gt("Conversations")}
                    render={<Button size="sm" variant="ghost" />}
                  >
                    <ListIcon />
                    <span className="@max-[520px]:sr-only">{gt("Conversations")}</span>
                  </PopoverTrigger>
                  <PopoverPopup
                    align="end"
                    width="sm"
                    padding="compact"
                    aria-label={gt("Conversations")}
                  >
                    <OpenClawSessionList
                      target={props}
                      mainKey={mainKey}
                      scopes={scope}
                      selected={conversation}
                      onSelect={() => setListOpen(false)}
                    />
                  </PopoverPopup>
                </Popover>
              </div>
            )}
          </nav>
          {panel === "chats" ? (
            <OpenClawChatView
              key={conversation}
              env={env}
              agent={agent}
              sessionKey={conversation}
              draft={drafts.get(conversation)}
              changeDraft={(nextDraft, expectedRequest) =>
                setDrafts((previous) => {
                  if (expectedRequest && previous.get(conversation)?.requestId !== expectedRequest)
                    return previous;
                  const next = new Map(previous);
                  if (nextDraft) next.set(conversation, nextDraft);
                  else next.delete(conversation);
                  return next;
                })
              }
              scopes={scope}
            />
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

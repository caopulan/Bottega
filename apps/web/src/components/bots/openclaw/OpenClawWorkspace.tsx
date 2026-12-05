import { useNavigate } from "@tanstack/react-router";
import {
  openClawMainSessionKey,
  openClawProjectName,
  type OpenClawMessageDraft,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  PanelRightOpenIcon,
  SettingsIcon,
  XIcon,
} from "lucide-react";
import { type CSSProperties, useState } from "react";

import { useResizableWidth } from "../../../hooks/useResizableWidth";
import { RightPanelResizeHandle } from "../../preview/RightPanelResizeHandle";
import { WorkspacePageHeader } from "../../WorkspacePageHeader";
import { isElectron } from "~/env";
import { Button } from "../../ui/button";
import { ClawAvatar } from "./OpenClawDirectory";
import { ClawBack, ClawState, OpenClawConnection, OpenClawConsole } from "./OpenClawConnection";
import { OpenClawSessionList } from "./OpenClawSessionList";
import { OpenClawToolLinks } from "./OpenClawToolLinks";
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
  const navigate = useNavigate();
  const directory = useClawDirectory(env);
  const [configure, setConfigure] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, OpenClawMessageDraft>>(() => new Map());
  const state = directory.data;
  const currentAgent = state?.agents.find((a) => a.id === agent.agentId);
  const mainKey = openClawMainSessionKey(currentAgent ?? { id: agent.agentId });
  const conversation = props.conversation ?? mainKey;
  const connected = state?.bindingId === agent.bindingId && state.state === "ready";
  const scopes = state?.scopes ?? [];
  const resize = useResizableWidth({
    storageKey: "t3.botDetails.width",
    defaultWidth: 336,
    minWidth: 272,
    maxWidth: 560,
    edge: "left",
  });
  const select = (page: AgentView) =>
    void navigate({ to: "/bots", search: agentSearch(props, conversation, page) });
  const showTools = panel !== "chats";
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
            {connected && currentAgent ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={gt("OpenClaw tools")}
                title={gt("OpenClaw tools")}
                aria-expanded={showTools}
                onClick={() => select(showTools ? "chats" : "tools")}
              >
                <PanelRightOpenIcon />
                <span className="@max-[520px]:sr-only">{gt("OpenClaw tools")}</span>
              </Button>
            ) : (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt("OpenClaw connection")}
                onClick={() => setConfigure(true)}
              >
                <SettingsIcon />
              </Button>
            )}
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
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <section
            className={`min-h-0 min-w-0 flex-1 flex-col ${showTools ? "hidden @min-[680px]:flex" : "flex"}`}
          >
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
              scopes={scopes}
            />
          </section>
          {showTools && (
            <aside
              aria-label={gt("OpenClaw tools")}
              className="relative flex min-h-0 w-full min-w-0 shrink-0 flex-col border-l bg-sidebar/40 @min-[680px]:w-[min(var(--resizable-width),48%)]"
              style={{ "--resizable-width": resize.width + "px" } as CSSProperties}
            >
              <RightPanelResizeHandle
                className="hidden @min-[680px]:block"
                tabIndex={0}
                aria-valuenow={resize.width}
                aria-valuemin={272}
                aria-valuemax={560}
                handlers={resize.handlers}
                label={gt("Resize bot details")}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    resize.setWidth(resize.width + (event.key === "ArrowLeft" ? 16 : -16));
                  }
                }}
              />
              <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                {panel === "tools" ? (
                  <h2 className="flex-1 text-sm font-semibold">{gt("OpenClaw tools")}</h2>
                ) : (
                  <div className="flex-1">
                    <Button size="sm" variant="ghost" onClick={() => select("tools")}>
                      <ArrowLeftIcon />
                      {gt("OpenClaw tools")}
                    </Button>
                  </div>
                )}
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={gt("Close")}
                  onClick={() => select("chats")}
                >
                  <XIcon />
                </Button>
              </div>
              <div className="@container min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
                {panel === "tools" ? (
                  <>
                    <OpenClawToolLinks target={props} conversation={conversation} />
                    <div className="flex flex-col items-start gap-2 border-t border-border pt-2">
                      <Button size="sm" variant="outline" onClick={() => setConfigure(true)}>
                        <SettingsIcon />
                        {gt("OpenClaw connection")}
                      </Button>
                      <OpenClawConsole env={env} directory={state} />
                    </div>
                  </>
                ) : panel === "sessions" ? (
                  <OpenClawSessionList
                    target={props}
                    mainKey={mainKey}
                    scopes={scopes}
                    selected={conversation}
                  />
                ) : panel === "automations" ? (
                  <OpenClawJobsView {...props} scopes={scopes} />
                ) : (
                  <OpenClawFiles key={panel} {...props} scopes={scopes} view={panel} />
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </main>
  );
}

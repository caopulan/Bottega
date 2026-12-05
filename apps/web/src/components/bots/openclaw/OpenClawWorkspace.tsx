import { useNavigate } from "@tanstack/react-router";
import {
  openClawMainSessionKey,
  openClawProjectName,
  type OpenClawMessageDraft,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react";
import {
  PanelLeftOpenIcon,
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
import { ClawBack, ClawState, OpenClawConnection } from "./OpenClawConnection";
import { OpenClawSessionList } from "./OpenClawSessionList";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { observeResize } from "~/lib/observeResize";
import { OpenClawDashboard } from "./OpenClawDashboard";
import { OpenClawToolLinks } from "./OpenClawToolLinks";
import { OpenClawChatView } from "./OpenClawChat";
import { OpenClawFiles } from "./OpenClawManagement";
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
  const { env, agent, panel } = props;
  const [wide, setWide] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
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
  const sessions = useEnvironmentQuery(
    connected
      ? serverEnvironment.openClawSessions({
          environmentId: env,
          input: { ...agent, offset: 0, limit: 12 },
        })
      : null,
  );
  const conversationTitle =
    conversation === mainKey
      ? "main"
      : sessions.data?.sessions.find((session) => session.key === conversation)?.title ||
        conversation;
  const resize = useResizableWidth({
    storageKey: "t3.openClawDashboard.width",
    defaultWidth: 446,
    minWidth: 310,
    maxWidth: 840,
    edge: "left",
  });
  const select = (page: AgentView) =>
    void navigate({ to: "/bots", search: agentSearch(props, conversation, page) });
  const showTools = panel === undefined ? wide : panel !== "chats";
  const section = !panel || panel === "chats" || panel === "tools" ? "usage" : panel;
  const showSessions = sessionsOpen && section !== "sessions";
  const pickSession = (key: string, selectedAgentId?: string) => {
    const agentId = selectedAgentId ?? agent.agentId;
    if (!wide) setSessionsOpen(false);
    void navigate({
      to: "/bots",
      search: agentSearch({ env, agent: { ...agent, agentId } }, key, wide ? panel : "chats"),
    });
  };
  return (
    <main
      className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col"
      ref={(el) =>
        el
          ? observeResize(el, ([entry]) => {
              if (entry) setWide(entry.contentRect.width >= 760);
            })
          : undefined
      }
    >
      <WorkspacePageHeader electron={isElectron} className="gap-2 border-b border-border">
        <ClawBack env={env} />
        <ChevronRightIcon className="size-3 text-muted-foreground" />
        <ClawAvatar small />
        {connected && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt("Sessions")}
            title={gt("Sessions")}
            aria-expanded={showSessions || (section === "sessions" && showTools)}
            onClick={() => {
              if (!wide) select(section === "sessions" && showTools ? "chats" : "sessions");
              else if (section === "sessions" && showTools) {
                select("chats");
                setSessionsOpen(false);
              } else setSessionsOpen(!sessionsOpen);
            }}
          >
            <PanelLeftOpenIcon />
          </Button>
        )}
        <h1 className="min-w-0 flex-1 truncate font-semibold">
          {currentAgent ? openClawProjectName(currentAgent) : agent.agentId}
          {connected && (
            <span className="ml-2 font-normal text-muted-foreground">{conversationTitle}</span>
          )}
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
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {wide && showSessions && (
            <aside
              aria-label={gt("Sessions")}
              className="w-40 shrink-0 overflow-y-auto border-r border-border bg-sidebar/40 p-2 @min-[1150px]:w-48"
            >
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <h2 className="text-xs font-semibold text-muted-foreground">{gt("Sessions")}</h2>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt("Close")}
                  onClick={() => setSessionsOpen(false)}
                >
                  <XIcon />
                </Button>
              </div>
              <OpenClawSessionList
                target={props}
                mainKey={mainKey}
                scopes={scopes}
                selected={conversation}
                panel={panel}
                onOpen={pickSession}
              />
            </aside>
          )}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col" inert={!wide && showTools}>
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
            <>
              {!wide && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={gt("Close")}
                  className="absolute inset-0 z-10 bg-black/25"
                  onClick={() => select("chats")}
                />
              )}
              <aside
                aria-label={gt("OpenClaw tools")}
                className="absolute inset-y-0 right-0 z-20 flex w-[min(92%,32rem)] min-w-0 flex-col border-l border-border bg-background @min-[760px]:relative @min-[760px]:z-auto @min-[760px]:w-[min(var(--resizable-width),50%)] @min-[760px]:shrink-0"
                style={{ "--resizable-width": resize.width + "px" } as CSSProperties}
              >
                {wide && (
                  <RightPanelResizeHandle
                    tabIndex={0}
                    aria-valuenow={resize.width}
                    aria-valuemin={310}
                    aria-valuemax={840}
                    handlers={resize.handlers}
                    label={gt("Resize bot details")}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                        event.preventDefault();
                        resize.setWidth(resize.width + (event.key === "ArrowLeft" ? 16 : -16));
                      }
                    }}
                  />
                )}
                <div className="flex min-w-0 items-center border-b border-border">
                  <div className="min-w-0 flex-1">
                    <OpenClawToolLinks
                      target={props}
                      conversation={conversation}
                      selected={section}
                    />
                  </div>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Close")}
                    onClick={() => select("chats")}
                  >
                    <XIcon />
                  </Button>
                </div>
                {section === "usage" || section === "plugins" || section === "automations" ? (
                  <OpenClawDashboard
                    {...props}
                    scopes={scopes}
                    page={section}
                    sessionKey={conversation}
                    openSession={pickSession}
                  />
                ) : (
                  <div className="@container min-h-0 flex-1 overflow-y-auto p-3">
                    {section === "sessions" ? (
                      <OpenClawSessionList
                        target={props}
                        mainKey={mainKey}
                        scopes={scopes}
                        selected={conversation}
                        panel={wide ? panel : "chats"}
                        onOpen={pickSession}
                      />
                    ) : (
                      <OpenClawFiles key={section} {...props} scopes={scopes} view={section} />
                    )}
                  </div>
                )}
              </aside>
            </>
          )}
        </div>
      )}
    </main>
  );
}

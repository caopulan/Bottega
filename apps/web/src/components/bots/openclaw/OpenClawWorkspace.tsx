import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  OPENCLAW_TOOL_SECTIONS,
  openClawAgentExpanded,
  openClawMainSessionKey,
  type OpenClawToolSection,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  isOpenClawIndependentChatKey,
  openClawAgentDisplayName,
  openClawProjectSessions,
  openClawAllows,
  privatePushBotKey,
} from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { botReferenceCopyTarget } from "@renaissancemind/client-runtime/thread-reference";
import { copyThreadReference } from "~/lib/copyThreadReference";
import {
  BellIcon,
  BellOffIcon,
  GitForkIcon,
  LinkIcon,
  MessagesSquare,
  PencilIcon,
  RefreshCwIcon,
  SettingsIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { randomUUID } from "~/lib/utils";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import { RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY } from "~/rightPanelLayout";
import { privatePushStatusQuery, privatePushSetMutedBotCommand } from "~/state/privatePush";
import { useProjects } from "~/state/entities";
import { useAtomCommand } from "~/state/use-atom-command";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { ChatHeaderBar, ConversationTitleButton } from "../../chat/ChatHeaderBar";
import { WorkspaceRightPanel } from "../../chat/ChatRightPanel";
import { RightPanelMaximizeControl, WorkspacePanelToggle } from "../../chat/PanelLayoutControls";
import { PreviewPanelShell } from "../../preview/PreviewPanelShell";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../../WorkspaceBreadcrumb";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../../ui/menu";
import { OpenClawChatView } from "./OpenClawChat";
import { ClawState, OpenClawConnection, OpenClawConsole } from "./OpenClawConnection";
import { OpenClawDashboard } from "./OpenClawDashboard";
import { useSidebarVisibility } from "../../ui/sidebar";
import { botSectionExpanded } from "./sidebarState";
import { ClawAvatar } from "./OpenClawDirectory";
import { OpenClawFiles } from "./OpenClawManagement";
import { OpenClawPanelTabs, openClawPanelShortcutContext } from "./OpenClawPanelTabs";
import { NewOpenClawConversationButton, OpenClawSessionList } from "./OpenClawSessionList";
import {
  agentSearch,
  ClawNotice,
  type AgentTarget,
  type AgentView,
  useClawDirectory,
  useClawMutation,
} from "./shared";

const Section = Schema.Literals(OPENCLAW_TOOL_SECTIONS);
const PanelState = Schema.Struct({
  selected: Section,
  open: Schema.optionalKey(Schema.Boolean),
});
const initialPanelState: typeof PanelState.Type = { selected: "memory", open: false };

export function OpenClawWorkspace(
  props: AgentTarget & { conversation?: string | undefined; panel?: AgentView | undefined },
) {
  const { env, agent, panel } = props;
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const directory = useClawDirectory(env);
  const [configure, setConfigure] = useState(false);
  const state = directory.data;
  const currentAgent = state?.agents.find((a) => a.id === agent.agentId);
  const agentName = openClawAgentDisplayName(currentAgent ?? { id: agent.agentId });
  const pushQuery = privatePushStatusQuery({ environmentId: env, input: {} });
  const pushStatus = useAtomValue(pushQuery);
  const refreshPush = useAtomRefresh(pushQuery);
  const setMuted = useAtomCommand(privatePushSetMutedBotCommand);
  const canMute = useAtomValue(privatePushSetMutedBotCommand.permissionAtom(env));
  const pushTarget = {
    kind: "openclaw" as const,
    bindingId: agent.bindingId,
    agentId: agent.agentId,
  };
  const muted =
    AsyncResult.isSuccess(pushStatus) &&
    pushStatus.value.mutedBots?.some(
      (bot) => privatePushBotKey(bot.target) === privatePushBotKey(pushTarget),
    );

  const mainKey = openClawMainSessionKey(currentAgent ?? { id: agent.agentId });
  const conversation = props.conversation ?? mainKey;
  const connected = state?.bindingId === agent.bindingId && state.state === "ready";
  const scopes = state?.scopes ?? [];
  const sessions = useEnvironmentQuery(
    connected
      ? serverEnvironment.openClawSessions({
          environmentId: env,
          input:
            conversation === mainKey || isOpenClawIndependentChatKey(conversation)
              ? { ...agent, conversationMainKey: mainKey }
              : { ...agent, offset: 0, limit: 12 },
        })
      : null,
  );
  const projects = useProjects();
  const currentSession = sessions.data?.sessions.find((s) => s.key === conversation);
  const sidebarTitle = sessions.data?.sidebar?.find((s) => s.key === conversation)?.title;
  const projectSession = openClawProjectSessions(state).find(
    (s) =>
      s.bindingId === agent.bindingId &&
      s.agentId === agent.agentId &&
      s.sessionKey === conversation,
  );
  const projectSessionTitle = projectSession?.title;
  const boundProjectName =
    projectSession?.projectTitle ||
    (projectSession
      ? projects.find(
          (p) =>
            p.id === projectSession.projectId &&
            p.environmentId === (projectSession.projectEnvironmentId ?? env),
        )?.title
      : undefined);
  const isMainConversation = conversation === mainKey;
  const conversationTitle = isMainConversation
    ? gt("Main", { $context: "main OpenClaw conversation" })
    : sidebarTitle ||
      projectSessionTitle ||
      (currentSession ? currentSession.title || gt("Untitled thread") : conversation);
  const operateSession = useClawMutation(env, serverEnvironment.openClawOperate);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const storageKey = JSON.stringify([env, agent.bindingId, agent.agentId]);
  const sidebarVisible = useSidebarVisibility();
  const sectionExpanded = useAtomValue(botSectionExpanded);
  const rowExpanded = useAtomValue(openClawAgentExpanded(env, agent));
  const sidebarShowsSessions = sidebarVisible && sectionExpanded && rowExpanded;
  const [saved, save] = useLocalStorage(
    "bottega.openClawPanel.tabs:" + storageKey,
    initialPanelState,
    PanelState,
  );
  const requestedSection = panel && panel !== "tools" && panel !== "chats" ? panel : saved.selected;
  const section =
    requestedSection === "sessions" && sidebarShowsSessions && panel !== "sessions"
      ? "memory"
      : requestedSection;
  const [maximized, setMaximized] = useState(false);
  const narrow = useMediaQuery(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  const open = !!(
    connected &&
    currentAgent &&
    !directory.error &&
    (panel === undefined ? (!narrow || maximized) && saved.open === true : panel !== "chats")
  );
  const sheet = narrow && !maximized;
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const { active: animated, durationMs } = usePanelAnimationSettings();
  const presence = usePanelPresence(open, section, animated, storageKey, durationMs);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const select = (view: AgentView) =>
    void navigate({ to: "/bots", search: agentSearch(props, conversation, view) });
  const activate = (next: OpenClawToolSection) => {
    save({ selected: next, open: true });
    select(next);
  };
  const closePanel = () => {
    setMaximized(false);
    save({ selected: section, open: false });
    select("chats");
  };
  const togglePanel = () => (open ? closePanel() : activate(section));
  const pickSession = (key: string, selectedAgentId?: string) => {
    const agentId = selectedAgentId ?? agent.agentId;
    void navigate({
      to: "/bots",
      search: agentSearch({ env, agent: { ...agent, agentId } }, key, sheet ? "chats" : panel),
    });
  };
  const copyConversation = () =>
    copyThreadReference(
      botReferenceCopyTarget(
        { view: "chat", environmentId: env, ...agent, sessionKey: conversation },
        isMainConversation
          ? openClawAgentDisplayName(currentAgent ?? { id: agent.agentId })
          : conversationTitle,
        messages,
      ),
    );
  const runPanelCommand = useEffectEvent((action: string | null) => {
    if (action === "thread.copyReference") {
      void copyConversation();
      return true;
    }
    if (!connected || !currentAgent || directory.error) return false;
    if (action === "rightPanel.toggle") togglePanel();
    else if (action === "rightPanel.toggleMaximized" && open && !sheet) setMaximized(!maximized);
    else if (action === "rightPanel.close" && open) closePanel();
    else return false;
    return true;
  });
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- dispatch the workspace panel's keyboard and desktop menu commands while this conversation is mounted
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      const action = resolveShortcutCommand(event, keybindings, {
        context: { ...openClawPanelShortcutContext(), rightPanelOpen: open },
      });
      if (runPanelCommand(action)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", keydown);
    const stop = window.desktopBridge?.onMenuAction(runPanelCommand);
    return () => {
      window.removeEventListener("keydown", keydown);
      stop?.();
    };
  }, [open, keybindings]);
  const toggle = (
    <WorkspacePanelToggle
      open={open}
      available={!!connected}
      shortcut={shortcutLabelForCommand(keybindings, "rightPanel.toggle")}
      onToggle={togglePanel}
    />
  );
  const controls = (
    <div className="flex h-full shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
      {section === "sessions" && (
        <NewOpenClawConversationButton target={props} scopes={scopes} onOpen={pickSession} />
      )}
      {!sheet && open && (
        <RightPanelMaximizeControl
          maximized={maximized}
          onToggle={() => setMaximized(!maximized)}
        />
      )}
      {toggle}
    </div>
  );
  return (
    <main
      ref={setContainer}
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
    >
      <div
        data-chat-column
        className={
          open && maximized
            ? "flex w-0 flex-none flex-col overflow-hidden"
            : "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        }
        inert={open && maximized}
      >
        <ChatHeaderBar reserveNativeControls={!open || sheet}>
          <WorkspaceBreadcrumb ariaLabel={gt("Thread breadcrumb")} className="min-w-0 flex-1">
            <WorkspaceBreadcrumbItem className="shrink">
              <Link
                to="/bots"
                search={{ env }}
                className="flex min-w-0 items-center gap-1.5 rounded-sm hover:text-foreground"
              >
                <ClawAvatar
                  small
                  avatar={currentAgent?.avatar}
                  name={agentName}
                  identity={agent.agentId}
                />
                <WorkspaceBreadcrumbText>{agentName}</WorkspaceBreadcrumbText>
              </Link>
            </WorkspaceBreadcrumbItem>
            {boundProjectName && boundProjectName !== conversationTitle && (
              <>
                <WorkspaceBreadcrumbSeparator />
                <WorkspaceBreadcrumbItem className="shrink">
                  <WorkspaceBreadcrumbText>{boundProjectName}</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbItem>
              </>
            )}
            <WorkspaceBreadcrumbSeparator />
            <WorkspaceBreadcrumbItem current className="min-w-0">
              {renaming && !isMainConversation ? (
                <form
                  className="flex min-w-0 items-center gap-1 [-webkit-app-region:no-drag]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const trimmed = renameDraft.trim();
                    if (!trimmed) return;
                    void operateSession.submit(
                      {
                        kind: "rename",
                        ...agent,
                        sessionKey: conversation,
                        title: trimmed,
                      },
                      () => setRenaming(false),
                    );
                  }}
                >
                  <Input
                    autoFocus
                    aria-label={gt("Rename thread")}
                    value={renameDraft}
                    maxLength={200}
                    onChange={(event) => setRenameDraft(event.target.value)}
                  />
                  <Button
                    type="submit"
                    size="xs"
                    disabled={operateSession.busy || !renameDraft.trim()}
                  >
                    {gt("Save")}
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Cancel")}
                    onClick={() => setRenaming(false)}
                  >
                    <XIcon />
                  </Button>
                </form>
              ) : (
                <Menu>
                  <MenuTrigger
                    render={
                      <ConversationTitleButton
                        title={conversationTitle}
                        aria-label={gt("Thread actions for {title}", { title: conversationTitle })}
                      />
                    }
                  />
                  <MenuPopup align="start">
                    <MenuItem onClick={() => void copyConversation()}>
                      <LinkIcon />
                      {gt("Copy link")}
                    </MenuItem>
                    {!isMainConversation && operateSession.allowed && (
                      <>
                        <MenuItem
                          disabled={!connected || operateSession.busy}
                          onClick={() => {
                            setRenameDraft(conversationTitle);
                            setRenaming(true);
                          }}
                        >
                          <PencilIcon />
                          {gt("Rename thread")}
                        </MenuItem>
                        <MenuItem
                          disabled={!connected || operateSession.busy}
                          onClick={() =>
                            void operateSession.submit({
                              kind: "regenerateTitle",
                              ...agent,
                              sessionKey: conversation,
                            })
                          }
                        >
                          <RefreshCwIcon />
                          {gt("Regenerate title")}
                        </MenuItem>
                      </>
                    )}
                    {operateSession.allowed && openClawAllows(scopes, "chat") && (
                      <MenuItem
                        disabled={!connected || operateSession.busy}
                        onClick={() =>
                          void operateSession.submit(
                            {
                              kind: "fork",
                              ...agent,
                              sessionKey: conversation,
                              requestId: randomUUID(),
                              title: gt("{title} (fork)", { title: conversationTitle }).slice(
                                0,
                                200,
                              ),
                            },
                            (receipt) => pickSession(receipt.sessionKey),
                          )
                        }
                      >
                        <GitForkIcon />
                        {gt("Fork conversation")}
                      </MenuItem>
                    )}
                    {AsyncResult.isSuccess(pushStatus) && (
                      <MenuItem
                        disabled={!canMute}
                        onClick={async () => {
                          await setMuted({
                            environmentId: env,
                            input: {
                              target: pushTarget,
                              label: agentName,
                              muted: !muted,
                            },
                          });
                          refreshPush();
                        }}
                      >
                        {muted ? <BellIcon /> : <BellOffIcon />}
                        {muted ? gt("Unmute notifications") : gt("Mute notifications")}
                      </MenuItem>
                    )}
                    <MenuItem disabled={!connected} onClick={() => activate("sessions")}>
                      <MessagesSquare />
                      {gt("Sessions")}
                    </MenuItem>
                    <MenuItem disabled={!state} onClick={() => setConfigure(true)}>
                      <SettingsIcon />
                      {gt("OpenClaw connection")}
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              )}
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {state && <OpenClawConsole env={env} directory={state} compact />}
          {!connected && state && <ClawState env={env} directory={state} compact />}
          {(!open || sheet) && toggle}
        </ChatHeaderBar>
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
          <OpenClawChatView
            key={JSON.stringify([env, agent.bindingId, agent.agentId, conversation])}
            env={env}
            agent={agent}
            sessionKey={conversation}
            botAvatar={currentAgent?.avatar}
            botLabel={agentName}
            viewing={!configure && !(presence.present && (sheet || maximized))}
            scopes={scopes}
            onOpenFilesPanel={() => activate("files")}
          />
        )}
      </div>
      {presence.present && connected && currentAgent && (
        <WorkspaceRightPanel
          sheet={sheet}
          workspaceLayoutElement={container}
          open={open}
          widthStorageKey="bottega.openClawDashboard.width"
          sheetAnimationDurationMs={durationMs}
          onCloseSheet={closePanel}
        >
          {(mode, size) => (
            <PreviewPanelShell
              mode={mode}
              inlineSize={size}
              maximized={maximized}
              open={open}
              workspaceArea
              workspaceFocusKey={storageKey + ":" + section}
              workspaceLabel={gt("Workspace panel")}
            >
              <OpenClawPanelTabs
                showSessions={!sidebarShowsSessions || section === "sessions"}
                mode={mode}
                active={section}
                controls={controls}
                open={open}
                maximized={maximized}
                select={activate}
              />
              <div className="flex min-h-0 flex-1 flex-col" data-right-panel-surface-content>
                {section === "files" ||
                section === "usage" ||
                section === "plugins" ||
                section === "automations" ? (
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
                        key={JSON.stringify([env, agent.bindingId, agent.agentId])}
                        target={props}
                        botName={agentName}
                        botAvatar={currentAgent.avatar}
                        mainKey={mainKey}
                        mainStatus={currentAgent?.mainStatus}
                        pendingSessionKeys={currentAgent?.pendingSessionKeys}
                        selected={conversation}
                        panel={sheet ? "chats" : section}
                        onOpen={pickSession}
                      />
                    ) : (
                      <OpenClawFiles key={section} {...props} scopes={scopes} view={section} />
                    )}
                  </div>
                )}
              </div>
            </PreviewPanelShell>
          )}
        </WorkspaceRightPanel>
      )}
    </main>
  );
}

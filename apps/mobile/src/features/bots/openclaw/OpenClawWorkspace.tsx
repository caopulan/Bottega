import { openClawProjectSessions, privatePushBotKey } from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import { useAtomCommand } from "../../../state/use-atom-command";
import { privatePushStatusQuery, privatePushSetMutedBotCommand } from "../../private-push/state";
import { hasSavedOpenClawCredential } from "@renaissancemind/client-runtime/openClawChat";
import { Pressable } from "react-native";
import { OpenClawAgentAvatar } from "./OpenClawAgentAvatar";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { Inspector } from "../../layout/AdaptiveWorkspaceLayout";
import { useGatewayLabels } from "./OpenClawDirectoryRows";
import {
  isOpenClawToolsPanel,
  openClawMainSessionKey,
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolSection,
} from "@renaissancemind/client-runtime/openClawChat";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  CommonActions,
  type StaticScreenProps,
  useNavigation,
  useNavigationState,
  useRoute,
} from "@react-navigation/native";
import {
  EnvironmentId,
  isOpenClawIndependentChatKey,
  offersOpenClawBots,
  openClawAgentDisplayName,
  openClawAllows,
  ProjectId,
  type OpenClawConfigure,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { use, useCallback, useState } from "react";
import { Keyboard, Platform, ScrollView, View } from "react-native";
import { AppBar } from "../../../components/ui/AppBar";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { useEnvironmentPresentation } from "../../../state/presentation";
import { useLinkedEnvironments } from "../../../state/peerLinks";
import { useConnectLinkedEnvironment } from "../../../state/linkedThread";
import { formatBotLink } from "@renaissancemind/shared/botLinks";
import { serverEnvironment } from "../../../state/server";
import { useContentTopInset, useContentBottomInset } from "../../../components/ui/useBarInset";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { rootStackState } from "../../../lib/root-stack-reset";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../../layout/adaptive-workspace-context";
import { InspectorSheetContext } from "../../layout/workspace-inspector-sheet";
import { ConversationAppBar } from "../../threads/ConversationAppBar";
import { HeaderStatusSubtitle } from "../../connection/ConnectionStatusBadge";
import { loopbackUrlForDevice } from "../../browser/browserTabs";
import { OpenClawAddAgent } from "./OpenClawAddAgent";
import { OpenClawConsole } from "./OpenClawConsole";
import { OpenClawChatView } from "./OpenClawChat";
import {
  CollaborationCreateView,
  CollaborationRoomAppBar,
  CollaborationRoomChatView,
} from "../collaboration/CollaborationRoomScreen";
import { OpenClawSkillsView, OpenClawFileView } from "./OpenClawFiles";
import { OpenClawSessionList, useNewOpenClawConversation } from "./OpenClawSessions";
import { OpenClawDashboard } from "./OpenClawDashboard";
import {
  Field,
  Loading,
  Notice,
  useOpenClawCommand,
  useOpenClawNavigation,
  type AgentRef,
  type WorkspaceParams,
} from "./controls";

type Directory = typeof OpenClawDirectory.Type;

function Gateway({ env, directory }: { env: EnvironmentId; directory: Directory }) {
  const gt = useGT(),
    names = useGatewayLabels(),
    go = useOpenClawNavigation(env);
  const can = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.openClawConfigure);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(directory.url ?? "ws://127.0.0.1:18789");
  const [consoleUrl, setConsoleUrl] = useState(directory.publicConsoleUrl ?? "");
  const [auth, setAuth] = useState<
    Extract<typeof OpenClawConfigure.Type, { kind: "connect" }>["auth"]
  >(directory.auth ?? "token");
  const [credential, setCredential] = useState("");
  const [reachableUrl, setReachableUrl] = useState("");
  const enhanced =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const savedCredential = hasSavedOpenClawCredential(directory, url, auth);
  const pairingCommand = directory.pairingRequestId
    ? "openclaw devices approve " + directory.pairingRequestId
    : "openclaw devices list";
  const authLabels = { token: gt("Token"), password: gt("Password"), bootstrap: gt("Setup token") };
  const bind = directory.bindingId;
  const disconnect = () =>
    bind &&
    Dialog.confirm({
      title: gt("Disconnect OpenClaw?"),
      message: gt("This environment will stop accessing the Gateway."),
      confirmText: gt("Disconnect"),
      destructive: true,
      onConfirm: () =>
        void command.run({ kind: "disconnect", bindingId: bind }, () => {
          setCredential("");
          setEditing(false);
        }),
    });
  return (
    <>
      {directory.state !== "unconfigured" && (
        <View className="gap-1">
          <AppText className="font-t3-medium">
            {names[command.online ? directory.state : "offline"]}
          </AppText>
          <Notice text={directory.url} />
          <Notice text={directory.detail} />
        </View>
      )}
      {directory.state === "pairing" && (
        <View className="gap-1">
          <AppText selectable>{pairingCommand}</AppText>
          <Button
            size="compact"
            label={gt("Copy command")}
            onPress={() => void copyTextWithHaptic(pairingCommand)}
          />
          {can && (
            <Button
              size="compact"
              label={gt("Check approval")}
              disabled={command.busy}
              onPress={() =>
                void command.run({
                  kind: "connect",
                  url,
                  auth,
                  ...(consoleUrl ? { consoleUrl } : {}),
                })
              }
            />
          )}
        </View>
      )}
      {can && (directory.state === "unconfigured" || editing) ? (
        <>
          <View className="flex-row gap-2">
            <Button
              size="compact"
              label={gt("This host")}
              onPress={() => setUrl("ws://127.0.0.1:18789")}
            />
            <Button
              size="compact"
              label={gt("Remote Gateway")}
              onPress={() => setUrl(url.startsWith("wss:") ? url : "")}
            />
          </View>
          <Field
            label={gt("Gateway URL")}
            value={url}
            onChangeText={setUrl}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Field
            label={gt("Public console URL (optional)")}
            value={consoleUrl}
            onChangeText={setConsoleUrl}
            keyboardType="url"
            placeholder="https://"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View className="flex-row flex-wrap gap-1">
            {(["token", "password", "bootstrap"] as const).map((choice) => (
              <Button
                key={choice}
                label={authLabels[choice]}
                tone={auth === choice ? "primary" : "secondary"}
                onPress={() => {
                  setAuth(choice);
                  setCredential("");
                }}
              />
            ))}
          </View>
          <Field
            label={authLabels[auth]}
            secureTextEntry
            value={credential}
            placeholder={savedCredential ? gt("Saved credential") : ""}
            onChangeText={setCredential}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
          />
          <View className="flex-row flex-wrap gap-2">
            <Button
              tone="primary"
              label={gt("Connect")}
              loading={command.busy}
              disabled={!command.online || !url.trim()}
              onPress={() =>
                void command.run(
                  {
                    kind: "connect",
                    url: url.trim(),
                    auth,
                    ...(credential ? { credential } : {}),
                    ...(consoleUrl.trim() ? { consoleUrl: consoleUrl.trim() } : {}),
                  },
                  () => {
                    setCredential("");
                    setEditing(false);
                  },
                )
              }
            />
            {editing && (
              <Button
                label={gt("Cancel")}
                onPress={() => {
                  setEditing(false);
                  setCredential("");
                }}
              />
            )}
          </View>
        </>
      ) : (
        <>
          <OpenClawConsole env={env} directory={directory} />
          {can && (
            <View className="flex-row flex-wrap gap-2">
              <Button label={gt("Edit connection")} onPress={() => setEditing(true)} />
              {bind && (
                <Button
                  label={gt("Disconnect")}
                  tone="danger"
                  disabled={command.busy || !command.online}
                  onPress={disconnect}
                />
              )}
            </View>
          )}
        </>
      )}
      {enhanced && can && (
        <View className="gap-1">
          <Button
            size="compact"
            label={gt("Test connection")}
            disabled={!command.online || command.busy || !url.trim()}
            onPress={() => {
              setReachableUrl("");
              void command.run({ kind: "probe", url: url.trim() }, () => setReachableUrl(url));
            }}
          />
          {reachableUrl && reachableUrl === url ? (
            <Notice text={gt("Gateway endpoint is reachable.")} />
          ) : null}
        </View>
      )}
      <Notice text={command.error} />
      {bind &&
        directory.agents.map((agent) => (
          <ListActionRow
            key={agent.id}
            label={openClawAgentDisplayName(agent)}
            leading={
              <OpenClawAgentAvatar
                avatar={agent.avatar}
                name={openClawAgentDisplayName(agent)}
                identity={agent.id}
                size={22}
              />
            }
            onPress={() => go({ view: "agent", bindingId: bind, agentId: agent.id })}
          />
        ))}
    </>
  );
}

function OpenClawToolsPane({
  env,
  target,
  directory,
  mainKey,
  section,
  sessionKey,
  select,
  openSession,
}: {
  env: EnvironmentId;
  target: AgentRef;
  mainKey: string;
  directory: Directory;
  section: OpenClawToolSection;
  select: (section: OpenClawToolSection) => void;
  sessionKey: string;
  openSession: (key: string, title: string, agentId?: string, inSheet?: boolean) => void;
}) {
  const gt = useGT();
  const top = useContentTopInset();
  const bottomInset = useContentBottomInset();
  const dismissSheet = use(InspectorSheetContext);
  const agent = directory.agents.find((agent) => agent.id === target.agentId);
  const onOpenSession = (key: string, title: string, agentId?: string) => {
    if (dismissSheet) dismissSheet(() => openSession(key, title, agentId, true));
    else openSession(key, title, agentId);
  };
  const labels = {
    files: gt("Files"),
    usage: gt("Usage"),
    plugins: gt("Plugins"),
    automations: gt("Automations"),
    memory: gt("Memory", { $context: "bot long-term memory" }),
    skills: gt("Skills"),
    sessions: gt("Sessions"),
  };
  const create = useNewOpenClawConversation(env, target, directory.scopes, onOpenSession);
  return (
    <View className="flex-1 bg-screen">
      <AppBar title={labels[section]} actions={section === "sessions" && create ? [create] : []} />
      <View className="min-h-0 flex-1" style={{ paddingTop: top }}>
        <View className="shrink-0 border-b border-border">
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="items-center gap-1 px-2 py-1"
          >
            {OPENCLAW_TOOL_SECTIONS.map((key) => (
              <Button
                key={key}
                size="compact"
                tone={section === key ? "primary" : "secondary"}
                label={labels[key]}
                onPress={() => select(key)}
              />
            ))}
          </ScrollView>
        </View>
        {section === "files" ||
        section === "usage" ||
        section === "plugins" ||
        section === "automations" ? (
          <OpenClawDashboard
            env={env}
            target={target}
            scopes={directory.scopes}
            page={section}
            sessionKey={sessionKey}
            openSession={(key, agentId) => onOpenSession(key, key, agentId)}
          />
        ) : (
          <ScrollView
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="never"
            contentContainerClassName="gap-3 px-3 pt-3"
            contentContainerStyle={{ paddingBottom: 12 + bottomInset }}
          >
            {section === "sessions" ? (
              <OpenClawSessionList
                key={target.agentId}
                env={env}
                target={target}
                botName={openClawAgentDisplayName(agent ?? { id: target.agentId })}
                botAvatar={agent?.avatar}
                mainKey={mainKey}
                mainStatus={agent?.mainStatus}
                pendingSessionKeys={agent?.pendingSessionKeys}
                selected={sessionKey}
                onOpen={onOpenSession}
              />
            ) : section === "skills" ? (
              <OpenClawSkillsView env={env} target={target} scopes={directory.scopes} />
            ) : (
              <OpenClawFileView
                env={env}
                target={target}
                file={{ kind: "memory" }}
                scopes={directory.scopes}
              />
            )}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function LinkedBotConnection({ env, via }: { env: EnvironmentId; via: EnvironmentId }) {
  const gt = useGT();
  const nav = useNavigation();
  const label = useLinkedEnvironments(via, [env]).get(env);
  const { state, connect } = useConnectLinkedEnvironment({
    environmentId: env,
    viaEnvironmentId: via,
    label: label ?? "",
  });
  const open = async () => {
    if (!label) {
      nav.navigate("ConnectionsNew", {});
      return;
    }
    const result = await connect();
    if (result.type === "manual" && nav.isFocused()) {
      nav.navigate("ConnectionsNew", { linked: env });
    }
  };
  return (
    <View className="flex-1 bg-screen">
      <AppBar title={label || gt("Bots")} />
      <View className="flex-1 items-center justify-center gap-3 px-5">
        {state.phase === "unreachable" && (
          <Notice text={gt("{label} is not reachable from this device", { label: state.label })} />
        )}
        <Button
          label={label ? gt("Connect to interact") : gt("Add environment")}
          disabled={state.phase === "connecting"}
          onPress={() => void open()}
        />
      </View>
    </View>
  );
}

export function OpenClawWorkspaceScreen({ route }: StaticScreenProps<WorkspaceParams>) {
  const env = EnvironmentId.make(route.params.environmentId);
  const current = useEnvironmentPresentation(env);
  const via = "viaEnvironmentId" in route.params ? route.params.viaEnvironmentId : undefined;
  if (current.isReady && !current.presentation && via?.trim() && via !== env) {
    return <LinkedBotConnection env={env} via={EnvironmentId.make(via)} />;
  }
  return <OpenClawWorkspace route={route} />;
}

function OpenClawWorkspace({ route }: StaticScreenProps<WorkspaceParams>) {
  const gt = useGT(),
    nav = useNavigation(),
    p = route.params;
  const routeKey = useRoute().key;
  // A retained native tab can still render its old route while another tab owns the sidebar.
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const routeActive = useNavigationState((state) => state.routes[state.index]?.key === routeKey);
  const env = EnvironmentId.make(p.environmentId);
  const { panes, inspectorSheetOpen } = useWorkspacePaneState();
  const { toggleAuxiliaryPane } = useAdaptiveWorkspaceLayout();
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const roomPage = p.view === "room" || p.view === "new-room";
  const supported =
    offersOpenClawBots(config) && (!roomPage || config?.openClawCollaboration === true);
  const isAgentChat = p.view === "agent" || p.view === "sessions" || p.view === "chat";
  const q = useEnvironmentQuery(
    supported && (isAgentChat || p.view === "new-agent" || p.view === "gateway")
      ? serverEnvironment.openClawDirectory({ environmentId: env, input: {} })
      : null,
  );
  const directory = q.data;
  const agent = isAgentChat ? directory?.agents.find((a) => a.id === p.agentId) : null;
  const pushQuery = privatePushStatusQuery({ environmentId: env, input: {} });
  const pushStatus = useAtomValue(pushQuery);
  const refreshPush = useAtomRefresh(pushQuery);
  const setMuted = useAtomCommand(privatePushSetMutedBotCommand);
  const canMute = useAtomValue(privatePushSetMutedBotCommand.permissionAtom(env));
  const pushTarget = isAgentChat
    ? { kind: "openclaw" as const, bindingId: p.bindingId, agentId: p.agentId }
    : null;
  const muted =
    pushTarget &&
    AsyncResult.isSuccess(pushStatus) &&
    pushStatus.value.mutedBots?.some(
      (bot) => privatePushBotKey(bot.target) === privatePushBotKey(pushTarget),
    );

  const bound = isAgentChat && p.bindingId === directory?.bindingId;
  const names = useGatewayLabels();
  let notice: string | null = null;
  if (!supported) notice = gt("Connect to an environment that supports OpenClaw.");
  else if (p.view === "gateway" || p.view === "new-agent" || isAgentChat) {
    if (!directory) notice = q.error ?? gt("Connecting…");
    else if (isAgentChat) {
      if (!bound) notice = gt("This Gateway is no longer connected.");
      else if (directory.state !== "ready")
        notice = [names[directory.state], directory.detail].filter(Boolean).join(" · ");
      else if (!agent) notice = gt("This agent is no longer available.");
    }
  }
  const mainKey = agent && openClawMainSessionKey(agent);
  const chat = isAgentChat;
  const go = useOpenClawNavigation(env);
  const sessionKey = p.view === "chat" ? p.sessionKey : mainKey;
  const projectName = agent ? openClawAgentDisplayName(agent) : "OpenClaw";
  const currentProjectSession =
    p.view === "chat"
      ? openClawProjectSessions(directory).find(
          (entry) =>
            entry.bindingId === p.bindingId &&
            entry.agentId === p.agentId &&
            entry.sessionKey === sessionKey,
        )
      : undefined;
  const linkedChat = p.view === "chat" && !p.title && p.sessionKey !== mainKey ? p : null;
  const titles = useEnvironmentQuery(
    linkedChat && mainKey && !notice && isOpenClawIndependentChatKey(linkedChat.sessionKey)
      ? serverEnvironment.openClawSessions({
          environmentId: env,
          input: {
            bindingId: linkedChat.bindingId,
            agentId: linkedChat.agentId,
            conversationMainKey: mainKey,
          },
        })
      : null,
  );
  const linkedTitle =
    linkedChat &&
    (titles.data?.sidebar?.find((entry) => entry.key === sessionKey)?.title ||
      titles.data?.sessions.find((entry) => entry.key === sessionKey)?.title);
  const chatTitle =
    p.view !== "chat" || p.sessionKey === mainKey
      ? gt("Main", { $context: "main OpenClaw conversation" })
      : currentProjectSession?.title || p.title || linkedTitle || gt("Chat");
  const headerSubtitle =
    currentProjectSession?.projectTitle && currentProjectSession.projectTitle !== chatTitle
      ? `${projectName} · ${currentProjectSession.projectTitle}`
      : projectName;
  const requestedPanel = isAgentChat
    ? (p.panel ?? (p.view === "sessions" ? "sessions" : undefined))
    : undefined;
  const section =
    isOpenClawToolsPanel(requestedPanel) && requestedPanel !== "tools" ? requestedPanel : "memory";
  const selectPanel = useCallback(
    (next: OpenClawToolSection) => {
      const root = rootStackState(nav);
      if (!root?.routes.some((entry) => entry.key === routeKey)) return;
      nav.dispatch({
        ...CommonActions.setParams({ panel: next }),
        source: routeKey,
        target: root.key,
      });
    },
    [nav, routeKey],
  );
  const toolsAvailable = chat && !!mainKey && !!directory && notice === null;
  const operateCommand = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const canOperateChat =
    useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env)) &&
    Boolean(directory && openClawAllows(directory.scopes, "chat")) &&
    toolsAvailable;
  const consoleUrl = directory?.publicConsoleUrl ?? directory?.consoleUrl ?? null;
  const openGatewayConsole = async () => {
    if (!consoleUrl) return;
    const local = loopbackUrlForDevice(consoleUrl);
    if (local) {
      nav.navigate("ThreadLocalPreview", { environmentId: env, url: local });
      return;
    }
    if (consoleUrl.startsWith("https://")) {
      await tryOpenExternalUrl(consoleUrl);
    }
  };
  if (p.view === "room") {
    return (
      <View className="flex-1 bg-screen">
        {supported ? (
          <CollaborationRoomAppBar
            env={env}
            roomId={p.roomId}
            title={p.title}
            active={tabActive && routeActive}
          />
        ) : (
          <ConversationAppBar
            title={p.title || gt("Bot room")}
            subtitle={p.title ? gt("Bot room") : undefined}
          />
        )}
        {!supported ? (
          <View className="p-4">
            <Notice text={notice} />
          </View>
        ) : (
          <CollaborationRoomChatView
            key={JSON.stringify([env, p.roomId])}
            env={env}
            roomId={p.roomId}
          />
        )}
      </View>
    );
  }
  if (p.view === "new-room") {
    return (
      <View className="flex-1 bg-screen">
        <AppBar
          title={p.projectId ? gt("New bot session") : gt("New bot room")}
          onBack={() => nav.goBack()}
        />
        <ScreenScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-3 px-4 py-4"
        >
          {!supported ? (
            <Notice text={notice} />
          ) : (
            <CollaborationCreateView
              env={env}
              initialProjectId={p.projectId ? ProjectId.make(p.projectId) : null}
            />
          )}
        </ScreenScrollView>
      </View>
    );
  }
  return (
    <View className="flex-1 bg-screen">
      {chat ? (
        <ConversationAppBar
          title={chatTitle}
          interactiveTitle={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Sessions") + " · " + projectName}
              disabled={!toolsAvailable}
              onPress={() => {
                Keyboard.dismiss();
                selectPanel("sessions");
                if (!panes.auxiliaryPaneVisible && !inspectorSheetOpen) toggleAuxiliaryPane();
              }}
              className="min-h-[44px] max-w-64 flex-row items-center justify-center gap-2 android:min-h-[48px]"
            >
              <OpenClawAgentAvatar
                avatar={agent?.avatar}
                name={projectName}
                identity={agent?.id}
                size={24}
              />
              <View className="min-w-0 shrink">
                <AppText numberOfLines={1} className="font-t3-semibold">
                  {chatTitle} ⌄
                </AppText>
                <HeaderStatusSubtitle
                  connection={operateCommand.connection}
                  contextSubtitle={headerSubtitle}
                  syncing={operateCommand.online && q.isPending && !directory}
                />
              </View>
            </Pressable>
          }
          subtitle={headerSubtitle}
          actions={[
            ...(isAgentChat && sessionKey
              ? [
                  {
                    icon: "link" as const,
                    accessibilityLabel: gt("Copy link"),
                    onPress: () =>
                      copyTextWithHaptic(
                        formatBotLink(
                          {
                            view: "chat",
                            environmentId: env,
                            bindingId: p.bindingId,
                            agentId: p.agentId,
                            sessionKey,
                          },
                          sessionKey === mainKey ? projectName : chatTitle,
                        ),
                      ),
                  },
                ]
              : []),
            ...(consoleUrl
              ? [
                  {
                    icon: "safari" as const,
                    accessibilityLabel: gt("Open OpenClaw console"),
                    onPress: () => {
                      Keyboard.dismiss();
                      void openGatewayConsole();
                    },
                  },
                ]
              : []),
            ...(canOperateChat && sessionKey
              ? [
                  {
                    icon: "arrow.triangle.branch" as const,
                    accessibilityLabel: gt("Fork conversation"),
                    disabled: operateCommand.busy || !operateCommand.online,
                    onPress: () => {
                      Keyboard.dismiss();
                      const forkTitle = gt("{title} (fork)", { title: chatTitle }).slice(0, 200);
                      void operateCommand.run(
                        {
                          kind: "fork",
                          bindingId: p.bindingId,
                          agentId: p.agentId,
                          sessionKey,
                          requestId: uuidv4(),
                          title: forkTitle,
                        },
                        (receipt) =>
                          go({
                            view: "chat",
                            bindingId: p.bindingId,
                            agentId: p.agentId,
                            sessionKey: receipt.sessionKey,
                            title: forkTitle,
                          }),
                      );
                    },
                  },
                ]
              : []),
            ...(pushTarget && AsyncResult.isSuccess(pushStatus)
              ? [
                  {
                    icon: "bell.badge" as const,
                    accessibilityLabel: muted
                      ? gt("Unmute notifications")
                      : gt("Mute notifications"),
                    selected: Boolean(muted),
                    disabled: !canMute,
                    onPress: async () => {
                      await setMuted({
                        environmentId: env,
                        input: {
                          target: pushTarget,
                          label: openClawAgentDisplayName(agent ?? { id: pushTarget.agentId }),
                          muted: !muted,
                        },
                      });
                      refreshPush();
                    },
                  },
                ]
              : []),
            {
              icon: "sidebar.right",
              accessibilityLabel: gt("OpenClaw tools"),
              selected: panes.auxiliaryPaneVisible,
              disabled: !toolsAvailable,
              separateBackground: false,
              onPress: () => {
                Keyboard.dismiss();
                toggleAuxiliaryPane();
              },
            },
          ]}
        />
      ) : (
        <AppBar
          title={p.view === "new-agent" ? gt("New bot") : gt("OpenClaw Gateway")}
          onBack={() => nav.goBack()}
        />
      )}
      {chat && sessionKey ? (
        <>
          <OpenClawChatView
            key={JSON.stringify([env, p.bindingId, p.agentId, sessionKey])}
            env={env}
            target={{ bindingId: p.bindingId, agentId: p.agentId, sessionKey }}
            scopes={directory?.scopes ?? []}
            botAvatar={agent?.avatar}
            botLabel={openClawAgentDisplayName(agent ?? { id: p.agentId })}
            available={notice === null}
            viewing={tabActive && routeActive && !inspectorSheetOpen}
            connectionNotice={notice}
          />
          {toolsAvailable && mainKey && directory && tabActive && routeActive && (
            <Inspector
              revealKey={JSON.stringify([env, p.bindingId, p.agentId, sessionKey, requestedPanel])}
              initialVisibility={
                requestedPanel === "chats" ? "closed" : requestedPanel ? "open" : undefined
              }
              content={{
                active: "openclaw",
                resetKeys: [env, p.bindingId, p.agentId],
                panes: [
                  {
                    key: "openclaw",
                    render: () => (
                      <OpenClawToolsPane
                        env={env}
                        target={{ bindingId: p.bindingId, agentId: p.agentId }}
                        directory={directory}
                        mainKey={mainKey}
                        section={section}
                        select={selectPanel}
                        sessionKey={sessionKey}
                        openSession={(key, title, selectedAgentId, inSheet) => {
                          if (
                            key === sessionKey &&
                            (!selectedAgentId || selectedAgentId === p.agentId)
                          )
                            return;
                          go({
                            view: "chat",
                            agentId: selectedAgentId ?? p.agentId,
                            bindingId: p.bindingId,
                            sessionKey: key,
                            title,
                            panel: inSheet ? "chats" : section,
                          });
                        }}
                      />
                    ),
                  },
                ],
              }}
            />
          )}
        </>
      ) : (
        <ScreenScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-3 px-4 py-4"
        >
          {supported && !directory ? (
            <Loading error={q.error} retry={q.refresh} />
          ) : notice || !directory ? (
            <Notice text={notice} />
          ) : p.view === "gateway" ? (
            <Gateway key={directory.bindingId ?? "new"} env={env} directory={directory} />
          ) : p.view === "new-agent" ? (
            <OpenClawAddAgent env={env} directory={directory} />
          ) : null}
        </ScreenScrollView>
      )}
    </View>
  );
}

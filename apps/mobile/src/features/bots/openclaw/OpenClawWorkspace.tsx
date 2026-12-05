import {
  isOpenClawToolsPanel,
  openClawEntryAgent,
  openClawMainSessionKey,
  openClawProjectName,
  type OpenClawToolsPanel,
  type OpenClawMessageDraft,
} from "@t3tools/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import {
  CommonActions,
  type StaticScreenProps,
  useNavigation,
  useFocusEffect,
  useNavigationState,
  useRoute,
} from "@react-navigation/native";
import {
  EnvironmentId,
  offersBots,
  type OpenClawConfigure,
  type OpenClawDirectory,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { use, useCallback, useState } from "react";
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, View } from "react-native";
import { AppBar } from "../../../components/ui/AppBar";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useBarOverlap, useContentBottomInset } from "../../../components/ui/useBarInset";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { RowPressable } from "../../../components/ui/RowPressable";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
import { rootStackState } from "../../../lib/root-stack-reset";
import { useWorkspacePaneState } from "../../layout/adaptive-workspace-context";
import { OpenClawToolLinks, useOpenClawToolLabels } from "./OpenClawToolLinks";
import { loopbackUrlForDevice } from "../../browser/browserTabs";
import { OpenClawChatView } from "./OpenClawChat";
import { OpenClawSkillsView, OpenClawFileView } from "./OpenClawFiles";
import { OpenClawSessionList } from "./OpenClawSessions";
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

function useGatewayLabels() {
  const gt = useGT();
  return {
    unconfigured: gt("Connect OpenClaw"),
    connecting: gt("Connecting…"),
    ready: gt("Connected"),
    offline: gt("Disconnected"),
    pairing: gt("Approve the T3 device in OpenClaw"),
  };
}

export function OpenClawDirectoryRows({
  env,
  query = "",
  compact = false,
  drawer = false,
  environmentLabel,
}: {
  env: EnvironmentId;
  query?: string;
  compact?: boolean;
  drawer?: boolean;
  environmentLabel?: string;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const names = useGatewayLabels();
  const { data, error } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const canConfigure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const active = useNavigationState((state) => {
    const route = state.routes[state.index];
    return (
      route?.name === "OpenClawWorkspace" &&
      route.params &&
      "bindingId" in route.params &&
      route.params.bindingId === data?.bindingId
    );
  });
  if (!data) return compact ? null : <Notice text={error} />;
  const term = query.trim().toLowerCase();
  const agents = data.agents.filter(
    (a) => !term || [a.id, a.name, "openclaw"].some((v) => v.toLowerCase().includes(term)),
  );
  const bindingId = data.bindingId;
  const entry = openClawEntryAgent(agents) ?? { id: "main", name: "OpenClaw" };
  if (compact) {
    if (!bindingId) return null;
    return (
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel="OpenClaw"
        accessibilityState={{ selected: !!active }}
        className={`min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2 ${active ? "bg-thread-selected" : ""}`}
        onPress={() =>
          go({
            view: "chat",
            bindingId,
            agentId: entry.id,
            sessionKey: openClawMainSessionKey(entry),
            title: "main",
          })
        }
      >
        <SymbolView
          name="robot"
          size={16}
          tintColorClassName={drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted"}
        />
        <AppText
          className={
            drawer ? "text-sm font-t3-medium text-drawer-foreground" : "text-sm font-t3-medium"
          }
        >
          OpenClaw
        </AppText>
        {environmentLabel && (
          <AppText numberOfLines={1} className="shrink text-xs text-foreground-muted">
            {environmentLabel}
          </AppText>
        )}
      </RowPressable>
    );
  }
  return (
    <View className="gap-0.5">
      {!term && (canConfigure || bindingId) && (
        <ListActionRow
          label={data.state === "unconfigured" ? gt("Connect OpenClaw") : gt("OpenClaw Gateway")}
          description={data.state === "unconfigured" ? undefined : names[data.state]}
          icon="server.rack"
          onPress={() => go({ view: "gateway" })}
        />
      )}
      {bindingId &&
        agents.map((agent) => (
          <ListActionRow
            key={agent.id}
            icon="robot"
            label={openClawProjectName(agent)}
            onPress={() =>
              go({
                view: "chat",
                bindingId,
                agentId: agent.id,
                sessionKey: openClawMainSessionKey(agent),
                title: "main",
              })
            }
          />
        ))}
    </View>
  );
}

function OpenConsole({
  env,
  directory,
  leave,
}: {
  env: EnvironmentId;
  directory: Directory;
  leave?: () => void;
}) {
  const gt = useGT();
  const nav = useNavigation();
  const [error, setError] = useState("");
  const value = directory.publicConsoleUrl ?? directory.consoleUrl;
  if (!value) return null;
  const local = loopbackUrlForDevice(value);
  return (
    <View className="gap-1">
      <Button
        icon="safari"
        label={gt("Open OpenClaw console")}
        onPress={async () => {
          if (local) {
            leave?.();
            nav.navigate("ThreadLocalPreview", { environmentId: env, url: local });
          } else if (!value.startsWith("https://") || !(await tryOpenExternalUrl(value)))
            setError(gt("Could not open the Gateway console."));
        }}
      />
      <Notice text={error} />
    </View>
  );
}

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
      {can && (directory.state === "unconfigured" || editing) ? (
        <>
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
          <OpenConsole env={env} directory={directory} />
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
      <Notice text={command.error} />
      {bind &&
        directory.agents.map((agent) => (
          <ListActionRow
            key={agent.id}
            label={openClawProjectName(agent)}
            icon="robot"
            onPress={() => go({ view: "agent", bindingId: bind, agentId: agent.id })}
          />
        ))}
    </>
  );
}

function OpenClawToolsPane({
  env,
  target,
  mainKey,
  directory,
  panel,
  select,
  onClose,
  topInset,
  sessionKey,
  onOpenSession,
  titleRowHeight,
}: {
  env: EnvironmentId;
  target: AgentRef;
  mainKey: string;
  directory: Directory;
  panel: OpenClawToolsPanel;
  select: (section: OpenClawToolsPanel) => void;
  onClose: () => void;
  topInset: number;
  sessionKey: string;
  onOpenSession: (key: string, title: string, agentId?: string) => void;
  titleRowHeight: number | undefined;
}) {
  const gt = useGT();
  const section = panel === "tools" ? "usage" : panel;
  const bottomInset = useContentBottomInset();
  return (
    <View
      className="flex-1 bg-screen"
      style={{ paddingTop: topInset }}
      onAccessibilityEscape={onClose}
    >
      {titleRowHeight !== undefined && (
        <View
          className="flex-row items-center gap-2 border-b border-border pl-3 pr-1"
          style={{ minHeight: titleRowHeight }}
        >
          <AppText
            accessibilityRole="header"
            numberOfLines={1}
            className="flex-1 font-t3-semibold text-foreground"
          >
            {gt("OpenClaw tools")}
          </AppText>
          <RowPressable
            accessibilityRole="button"
            accessibilityLabel={gt("Close")}
            onPress={onClose}
            className="size-[44px] android:size-[48px] items-center justify-center rounded-lg"
          >
            <SymbolView name="xmark" size={17} tintColorClassName="accent-foreground" />
          </RowPressable>
        </View>
      )}
      <OpenClawToolLinks selected={section} onSelect={select} />
      {section === "usage" || section === "plugins" || section === "automations" ? (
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
              mainKey={mainKey}
              selected={sessionKey}
              compact
              scopes={directory.scopes}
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
  );
}

export function OpenClawWorkspaceScreen({ route }: StaticScreenProps<WorkspaceParams>) {
  const gt = useGT(),
    nav = useNavigation(),
    p = route.params;
  const routeKey = useRoute().key;
  // A retained native tab can still render its old route while another tab owns the sidebar.
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const routeActive = useNavigationState((state) => state.routes[state.index]?.key === routeKey);
  const env = EnvironmentId.make(p.environmentId);
  const { fileInspector } = useWorkspacePaneState();
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const supported = offersBots(config) && config?.openClawBots === true;
  const q = useEnvironmentQuery(
    supported ? serverEnvironment.openClawDirectory({ environmentId: env, input: {} }) : null,
  );
  const directory = q.data;
  const agent = p.view === "gateway" ? null : directory?.agents.find((a) => a.id === p.agentId);
  const bound = p.view !== "gateway" && p.bindingId === directory?.bindingId;
  const names = useGatewayLabels();
  let notice: string | null = null;
  if (!supported) notice = gt("Connect to an environment that supports OpenClaw.");
  else if (!directory) notice = q.error ?? gt("Connecting…");
  else if (p.view !== "gateway") {
    if (!bound) notice = gt("This Gateway is no longer connected.");
    else if (directory.state !== "ready")
      notice = [names[directory.state], directory.detail].filter(Boolean).join(" · ");
    else if (!agent) notice = gt("This agent is no longer available.");
  }
  const mainKey = agent && openClawMainSessionKey(agent);
  const chat = p.view !== "gateway";
  const [drafts, setDrafts] = useState<ReadonlyMap<string, OpenClawMessageDraft>>(() => new Map());
  const go = useOpenClawNavigation(env);
  const sessionKey = p.view === "chat" ? p.sessionKey : mainKey;
  const draftKey = chat ? JSON.stringify([env, p.bindingId, p.agentId, sessionKey]) : "";
  const projectName = agent ? openClawProjectName(agent) : "OpenClaw";
  const chatTitle =
    p.view === "chat" ? p.title || (p.sessionKey === mainKey ? "main" : gt("Chat")) : "main";
  const panel =
    chat && isOpenClawToolsPanel(p.panel)
      ? p.panel
      : p.view === "sessions"
        ? "sessions"
        : chat && !p.panel && fileInspector.supported
          ? "usage"
          : null;
  const selectPanel = useCallback(
    (panel: OpenClawToolsPanel | undefined) => {
      const root = rootStackState(nav);
      if (!root?.routes.some((entry) => entry.key === routeKey)) return;
      Keyboard.dismiss();
      nav.dispatch({
        ...CommonActions.setParams({
          panel: panel ?? "chats",
          ...(p.view === "sessions" && !panel ? { view: "agent" } : {}),
        }),
        source: routeKey,
        target: root.key,
      });
    },
    [nav, p.view, routeKey],
  );
  const close = () => selectPanel(undefined);
  const toolsAvailable = chat && !!mainKey && !!directory && notice === null;
  const showTools = toolsAvailable && tabActive && routeActive && panel !== null;
  const overlay = showTools && !fileInspector.supported;
  const metrics = useNativeLayoutMetrics();
  const sideRail = metrics?.verticalBarEdge === "left" || metrics?.verticalBarEdge === "right";
  const sharedHeader = Platform.OS === "ios" && overlay && !sideRail;
  const barOverlap = useBarOverlap();
  const paneTop = sideRail ? metrics.safeArea.top : barOverlap;
  // The Duo rail leaves the top of the drawer free. A docked title shares the chat bar's height.
  const titleRowHeight = sharedHeader
    ? undefined
    : Math.max(44, sideRail && !overlay ? barOverlap - paneTop : 0);
  const labels = useOpenClawToolLabels();
  const toolTitle = panel && panel !== "tools" ? labels[panel] : gt("OpenClaw tools");
  const paneOwnsTitle = overlay && sideRail;
  const pageTitle = chat ? chatTitle : gt("OpenClaw Gateway");
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !overlay) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (Keyboard.isVisible()) Keyboard.dismiss();
        else selectPanel(undefined);
        return true;
      });
      return () => sub.remove();
    }, [overlay, selectPanel]),
  );
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={sharedHeader ? toolTitle : paneOwnsTitle ? "" : pageTitle}
        subtitle={chat && !sharedHeader && !paneOwnsTitle ? projectName : undefined}
        actions={
          chat
            ? [
                ...(!overlay
                  ? [
                      {
                        icon: "bubble.left.and.bubble.right" as const,
                        accessibilityLabel: gt("Sessions"),
                        selected: panel === "sessions",
                        disabled: !toolsAvailable,
                        onPress: () => selectPanel(panel === "sessions" ? undefined : "sessions"),
                      },
                    ]
                  : []),
                {
                  icon: sharedHeader ? "xmark" : "sidebar.right",
                  accessibilityLabel: sharedHeader ? gt("Close") : gt("OpenClaw tools"),
                  selected: !!panel,
                  disabled: !toolsAvailable,
                  onPress: () => selectPanel(panel ? undefined : "tools"),
                },
              ]
            : []
        }
        onBack={overlay ? close : () => nav.goBack()}
        guardBack={overlay}
      />
      {chat && sessionKey ? (
        <View className="flex-1 flex-row">
          <View
            className="min-w-0 flex-1"
            accessibilityElementsHidden={overlay}
            importantForAccessibility={overlay ? "no-hide-descendants" : "auto"}
          >
            <OpenClawChatView
              key={JSON.stringify([p.bindingId, p.agentId, sessionKey])}
              env={env}
              target={{ bindingId: p.bindingId, agentId: p.agentId, sessionKey }}
              draft={drafts.get(draftKey) ?? null}
              changeDraft={(draft, expected) =>
                setDrafts((previous) => {
                  if (expected && previous.get(draftKey)?.requestId !== expected) return previous;
                  const next = new Map(previous);
                  if (draft) next.set(draftKey, draft);
                  else next.delete(draftKey);
                  return next;
                })
              }
              scopes={directory?.scopes ?? []}
              available={notice === null}
              connectionNotice={notice}
            />
          </View>
          {showTools && mainKey && directory && (
            <View
              className={overlay ? "absolute inset-0 flex-row justify-end" : "shrink-0 flex-row"}
              accessibilityViewIsModal={overlay}
              onAccessibilityEscape={close}
            >
              {overlay && (
                <Pressable
                  accessible={false}
                  importantForAccessibility="no"
                  className="absolute inset-0 bg-black/30"
                  onPress={close}
                />
              )}
              <View
                key="tools"
                className={
                  overlay
                    ? "h-full w-[88%] max-w-96 border-l border-border bg-screen"
                    : "border-l border-border bg-screen"
                }
                style={overlay ? undefined : { width: fileInspector.width ?? undefined }}
              >
                <OpenClawToolsPane
                  env={env}
                  target={{ bindingId: p.bindingId, agentId: p.agentId }}
                  mainKey={mainKey}
                  sessionKey={sessionKey}
                  onOpenSession={(key, title, selectedAgentId) =>
                    go({
                      view: "chat",
                      agentId: selectedAgentId ?? p.agentId,
                      bindingId: p.bindingId,
                      sessionKey: key,
                      title,
                      ...(overlay ? {} : { panel: "sessions" }),
                    })
                  }
                  directory={directory}
                  panel={panel}
                  topInset={paneTop}
                  titleRowHeight={titleRowHeight}
                  select={selectPanel}
                  onClose={close}
                />
              </View>
            </View>
          )}
        </View>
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
          ) : null}
        </ScreenScrollView>
      )}
    </View>
  );
}

import {
  isOpenClawToolsPanel,
  openClawMainSessionKey,
  openClawProjectName,
  type OpenClawToolsPanel,
} from "@t3tools/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import {
  CommonActions,
  type StaticScreenProps,
  useNavigation,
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
import { use, useState } from "react";
import { Keyboard, Platform, View } from "react-native";
import { AppBar } from "../../../components/ui/AppBar";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { InspectorPanes } from "../../layout/inspector-host";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { rootStackState } from "../../../lib/root-stack-reset";
import { useWorkspacePaneState } from "../../layout/adaptive-workspace-context";
import {
  WorkspaceInspectorSheet,
  InspectorSheetContext,
} from "../../layout/workspace-inspector-sheet";
import { OpenClawToolLinks, useOpenClawToolLabels } from "./OpenClawToolLinks";
import { loopbackUrlForDevice } from "../../browser/browserTabs";
import { OpenClawChatView } from "./OpenClawChat";
import { OpenClawSkillsView, OpenClawFileView } from "./OpenClawFiles";
import { OpenClawProjectRow, OpenClawSessionList } from "./OpenClawSessions";
import { OpenClawJobsView } from "./OpenClawJobs";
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
  const nav = useNavigation();
  const { data, error } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const canConfigure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const active = useNavigationState((state) => {
    const route = state.routes[state.index];
    if (
      route?.name !== "OpenClawWorkspace" ||
      !route.params ||
      !("agentId" in route.params) ||
      !("environmentId" in route.params) ||
      !("bindingId" in route.params)
    )
      return null;
    return route.params.environmentId === env && route.params.bindingId === data?.bindingId
      ? {
          routeKey: route.key,
          agentId: route.params.agentId,
          panel:
            "panel" in route.params && isOpenClawToolsPanel(route.params.panel)
              ? route.params.panel
              : undefined,
          currentSession:
            "sessionKey" in route.params && typeof route.params.sessionKey === "string"
              ? route.params.sessionKey
              : "view" in route.params && route.params.view === "agent"
                ? undefined
                : null,
        }
      : null;
  });
  if (!data) return compact ? null : <Notice text={error} />;
  const term = query.trim().toLowerCase();
  const agents = data.agents.filter(
    (a) => !term || [a.id, a.name, "openclaw"].some((v) => v.toLowerCase().includes(term)),
  );
  const bindingId = data.bindingId;
  const showGateway = !compact && !term && (canConfigure || bindingId !== null);
  if (!showGateway && !agents.length) return null;
  return (
    <View className="gap-0.5">
      {showGateway && (
        <ListActionRow
          label={data.state === "unconfigured" ? gt("Connect OpenClaw") : gt("OpenClaw Gateway")}
          description={data.state === "unconfigured" ? undefined : names[data.state]}
          icon="server.rack"
          onPress={() => go({ view: "gateway" })}
        />
      )}
      {bindingId &&
        (compact ? agents.slice(0, 5) : agents).map((agent) => (
          <OpenClawProjectRow
            key={JSON.stringify([bindingId, agent.id])}
            env={env}
            bindingId={bindingId}
            agent={agent}
            scopes={data.scopes}
            compact={compact}
            drawer={drawer}
            environmentLabel={environmentLabel}
            active={active?.agentId === agent.id}
            currentSession={active?.panel ? null : active?.currentSession}
            selectedTool={
              active?.agentId === agent.id && active.panel !== "tools" ? active.panel : undefined
            }
            onSelectTool={(panel) => {
              Keyboard.dismiss();
              if (active?.agentId === agent.id)
                nav.dispatch({ ...CommonActions.setParams({ panel }), source: active.routeKey });
              else go({ view: "agent", bindingId, agentId: agent.id, panel });
            }}
          />
        ))}
    </View>
  );
}

function OpenConsole({ env, directory }: { env: EnvironmentId; directory: Directory }) {
  const gt = useGT();
  const nav = useNavigation();
  const closeSheet = use(InspectorSheetContext);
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
            const open = () =>
              nav.navigate("ThreadLocalPreview", { environmentId: env, url: local });
            if (closeSheet) closeSheet(open);
            else open();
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
}: {
  env: EnvironmentId;
  target: AgentRef;
  mainKey: string;
  directory: Directory;
  panel: OpenClawToolsPanel;
  select: (section: OpenClawToolsPanel) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const labels = useOpenClawToolLabels();
  const go = useOpenClawNavigation(env);
  const closeSheet = use(InspectorSheetContext);
  const leave = (open: () => void) => {
    if (closeSheet) closeSheet(open);
    else {
      onClose();
      open();
    }
  };
  return (
    <View className="flex-1 bg-screen">
      <AppBar title={panel === "tools" ? gt("OpenClaw tools") : labels[panel]} />
      <ScreenScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-3 px-4 py-3"
      >
        {panel !== "tools" && (
          <Button
            icon="chevron.left"
            tone="text"
            label={gt("OpenClaw tools")}
            onPress={() => select("tools")}
          />
        )}
        {panel === "tools" ? (
          <>
            <OpenClawToolLinks onSelect={select} />
            <ListActionRow
              label={gt("OpenClaw connection")}
              icon="server.rack"
              onPress={() => leave(() => go({ view: "gateway" }))}
            />
            <OpenConsole env={env} directory={directory} />
          </>
        ) : panel === "sessions" ? (
          <OpenClawSessionList
            env={env}
            target={target}
            mainKey={mainKey}
            scopes={directory.scopes}
            onOpen={(sessionKey, title) =>
              leave(() => go({ ...target, view: "chat", sessionKey, title }))
            }
          />
        ) : panel === "automations" ? (
          <OpenClawJobsView env={env} target={target} scopes={directory.scopes} />
        ) : panel === "skills" ? (
          <OpenClawSkillsView env={env} target={target} scopes={directory.scopes} />
        ) : (
          <OpenClawFileView
            env={env}
            target={target}
            file={{ kind: "memory" }}
            scopes={directory.scopes}
          />
        )}
      </ScreenScrollView>
    </View>
  );
}

export function OpenClawWorkspaceScreen({ route }: StaticScreenProps<WorkspaceParams>) {
  const gt = useGT(),
    nav = useNavigation(),
    p = route.params;
  const routeKey = useRoute().key;
  // Native tab slots keep old screens mounted. Only the foreground route can present its sheet.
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
  const sessionKey = p.view === "chat" ? p.sessionKey : mainKey;
  const projectName = agent ? openClawProjectName(agent) : "OpenClaw";
  const chatTitle =
    p.view === "chat" ? p.title || (p.sessionKey === mainKey ? "main" : gt("Chat")) : "main";
  const panel =
    chat && isOpenClawToolsPanel(p.panel) ? p.panel : p.view === "sessions" ? "sessions" : null;
  const selectPanel = (panel: OpenClawToolsPanel | undefined) => {
    const root = rootStackState(nav);
    if (!root?.routes.some((entry) => entry.key === routeKey)) return;
    Keyboard.dismiss();
    nav.dispatch({
      ...CommonActions.setParams({
        panel,
        ...(p.view === "sessions" && !panel ? { view: "agent" } : {}),
      }),
      source: routeKey,
      target: root.key,
    });
  };
  const close = () => selectPanel(undefined);
  const tools =
    chat && mainKey && directory && notice === null
      ? {
          active: "tools",
          resetKeys: [env, p.bindingId, p.agentId],
          panes: [
            {
              key: "tools",
              render: () => (
                <OpenClawToolsPane
                  env={env}
                  target={{ bindingId: p.bindingId, agentId: p.agentId }}
                  mainKey={mainKey}
                  directory={directory}
                  panel={panel ?? "tools"}
                  select={selectPanel}
                  onClose={close}
                />
              ),
            },
          ],
        }
      : undefined;
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={chat ? chatTitle : gt("OpenClaw Gateway")}
        subtitle={chat ? projectName : undefined}
        actions={
          chat
            ? [
                {
                  icon: "sidebar.right",
                  accessibilityLabel: gt("OpenClaw tools"),
                  selected: !!panel,
                  disabled: !tools,
                  onPress: () => selectPanel(panel ? undefined : "tools"),
                },
              ]
            : []
        }
        onBack={() => nav.goBack()}
      />
      {chat && sessionKey ? (
        <View className="flex-1 flex-row">
          <View className="min-w-0 flex-1">
            <OpenClawChatView
              key={JSON.stringify([p.bindingId, p.agentId, sessionKey])}
              env={env}
              target={{ bindingId: p.bindingId, agentId: p.agentId, sessionKey }}
              scopes={directory?.scopes ?? []}
              available={notice === null}
              connectionNotice={notice}
            />
          </View>
          {fileInspector.supported && fileInspector.width && panel && tools ? (
            <View
              className="border-l border-border bg-screen"
              style={{ width: fileInspector.width }}
            >
              <InspectorPanes content={tools} onClose={close} />
            </View>
          ) : null}
          <WorkspaceInspectorSheet
            open={tabActive && routeActive && !!panel && !!tools && !fileInspector.supported}
            onClose={close}
            content={tools}
          />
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

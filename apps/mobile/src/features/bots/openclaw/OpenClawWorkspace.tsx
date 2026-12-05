import { useAtomValue } from "@effect/atom-react";
import {
  type StaticScreenProps,
  useNavigation,
  useNavigationState,
} from "@react-navigation/native";
import {
  EnvironmentId,
  offersBots,
  openClawAllows,
  type OpenClawConfigure,
  type OpenClawDirectory,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";
import { AppBar } from "../../../components/ui/AppBar";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { RowPressable } from "../../../components/ui/RowPressable";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { loopbackUrlForDevice } from "../../browser/browserTabs";
import { OpenClawChatView } from "./OpenClawChat";
import { OpenClawSkillsView, OpenClawFileView } from "./OpenClawFiles";
import { OpenClawJobsView } from "./OpenClawJobs";
import {
  Field,
  Loading,
  Notice,
  Pages,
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
    if (
      route?.name !== "OpenClawWorkspace" ||
      !route.params ||
      !("agentId" in route.params) ||
      !("environmentId" in route.params) ||
      !("bindingId" in route.params)
    )
      return null;
    return route.params.environmentId === env && route.params.bindingId === data?.bindingId
      ? route.params.agentId
      : null;
  });
  if (!data) return compact ? null : <Notice text={error} />;
  const term = query.trim().toLowerCase();
  const agents = data.agents.filter(
    (a) => !term || [a.id, a.name, "openclaw"].some((v) => v.toLowerCase().includes(term)),
  );
  const bindingId = data.bindingId;
  const showGateway = !compact && !term && (canConfigure || bindingId !== null);
  if (compact && bindingId)
    return (
      <View className="gap-0.5">
        {agents.slice(0, 5).map((agent) => (
          <RowPressable
            key={agent.id}
            accessibilityRole="button"
            accessibilityState={{ selected: active === agent.id }}
            className={
              "min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2 py-1.5" +
              (active === agent.id ? " bg-thread-selected" : "")
            }
            interactionClassName={drawer ? "bg-thread-hover" : "bg-row-hover"}
            onPress={() => go({ view: "agent", bindingId, agentId: agent.id })}
          >
            <SymbolView
              name="robot"
              size={14}
              tintColorClassName={
                drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted"
              }
            />
            <AppText
              numberOfLines={1}
              className={drawer ? "shrink text-sm text-drawer-foreground" : "shrink text-sm"}
            >
              {agent.name}
            </AppText>
            <AppText
              numberOfLines={1}
              className={
                drawer
                  ? "flex-1 text-xs text-drawer-foreground-muted"
                  : "flex-1 text-xs text-foreground-muted"
              }
            >
              {environmentLabel
                ? gt("OpenClaw · {environment}", { environment: environmentLabel })
                : "OpenClaw"}
            </AppText>
          </RowPressable>
        ))}
      </View>
    );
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
      {agents.map(
        (agent) =>
          bindingId && (
            <ListActionRow
              key={agent.id}
              label={agent.name}
              description={
                environmentLabel
                  ? gt("OpenClaw · {environment}", { environment: environmentLabel })
                  : "OpenClaw"
              }
              icon="robot"
              onPress={() => go({ view: "agent", bindingId, agentId: agent.id })}
            />
          ),
      )}
    </View>
  );
}

function OpenConsole({ env, directory }: { env: EnvironmentId; directory: Directory }) {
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
          if (local) nav.navigate("ThreadLocalPreview", { environmentId: env, url: local });
          else if (!value.startsWith("https://") || !(await tryOpenExternalUrl(value)))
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
            label={agent.name}
            icon="robot"
            onPress={() => go({ view: "agent", bindingId: bind, agentId: agent.id })}
          />
        ))}
    </>
  );
}

function Sessions({
  env,
  target,
  scopes,
}: {
  env: EnvironmentId;
  target: AgentRef;
  scopes: readonly string[];
}) {
  const gt = useGT(),
    go = useOpenClawNavigation(env);
  const [offset, setOffset] = useState(0),
    [requestId, setRequestId] = useState(uuidv4);
  const q = useEnvironmentQuery(
    serverEnvironment.openClawSessions({
      environmentId: env,
      input: { ...target, offset, limit: 30 },
    }),
  );
  const command = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const canCreate =
    useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env)) &&
    openClawAllows(scopes, "chat");
  return (
    <>
      {canCreate && (
        <Button
          label={gt("New chat")}
          icon="plus"
          tone="primary"
          loading={command.busy}
          onPress={() =>
            void command.run(
              {
                ...target,
                kind: "create",
                requestId,
              },
              (r) => {
                setRequestId(uuidv4());
                go({ ...target, view: "chat", sessionKey: r.sessionKey });
              },
            )
          }
        />
      )}
      <Notice text={command.error} />
      {!q.data ? (
        <Loading error={q.error} retry={q.refresh} />
      ) : (
        <>
          {q.data.sessions.map((s) => (
            <ListActionRow
              key={s.key}
              label={s.title || gt("New conversation")}
              icon="text.bubble"
              description={[
                s.active ? gt("Running") : null,
                s.updatedAt ? new Date(s.updatedAt).toLocaleString() : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              onPress={() =>
                go({
                  ...target,
                  view: "chat",
                  sessionKey: s.key,
                  title: s.title || gt("New conversation"),
                })
              }
            />
          ))}
          {!q.data.sessions.length && <Notice text={gt("No conversations yet.")} />}
          <Pages offset={offset} size={30} hasMore={q.data.hasMore} change={setOffset} />
        </>
      )}
    </>
  );
}

function AgentWorkspace({
  env,
  target,
  directory,
}: {
  env: EnvironmentId;
  target: AgentRef;
  directory: Directory;
}) {
  const gt = useGT();
  const [tab, setTab] = useState<"chats" | "jobs" | "memory" | "skills">("chats");
  const tabs = {
    chats: gt("Chats"),
    jobs: gt("Scheduled tasks"),
    memory: gt("Memory"),
    skills: gt("Skills"),
  };
  return (
    <>
      <View className="flex-row flex-wrap gap-1">
        {(["chats", "jobs", "memory", "skills"] as const).map((t) => (
          <Button
            key={t}
            tone={tab === t ? "primary" : "text"}
            label={tabs[t]}
            onPress={() => setTab(t)}
          />
        ))}
      </View>
      {tab === "chats" ? (
        <Sessions env={env} target={target} scopes={directory.scopes} />
      ) : tab === "jobs" ? (
        <OpenClawJobsView env={env} target={target} scopes={directory.scopes} />
      ) : tab === "skills" ? (
        <OpenClawSkillsView env={env} target={target} scopes={directory.scopes} />
      ) : (
        <OpenClawFileView
          env={env}
          target={target}
          file={{ kind: "memory" }}
          scopes={directory.scopes}
        />
      )}
      <OpenConsole env={env} directory={directory} />
    </>
  );
}

export function OpenClawWorkspaceScreen({ route }: StaticScreenProps<WorkspaceParams>) {
  const gt = useGT(),
    nav = useNavigation(),
    p = route.params;
  const env = EnvironmentId.make(p.environmentId);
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
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={
          p.view === "chat"
            ? p.title || agent?.name || gt("Chat")
            : agent?.name || gt("OpenClaw Gateway")
        }
        subtitle={p.view === "gateway" ? undefined : "OpenClaw"}
        onBack={() => nav.goBack()}
      />
      {p.view === "chat" ? (
        <OpenClawChatView
          key={JSON.stringify([p.bindingId, p.agentId, p.sessionKey])}
          env={env}
          target={{ bindingId: p.bindingId, agentId: p.agentId, sessionKey: p.sessionKey }}
          scopes={directory?.scopes ?? []}
          available={notice === null}
          connectionNotice={notice}
        />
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
          ) : (
            <AgentWorkspace
              key={JSON.stringify([p.bindingId, p.agentId])}
              env={env}
              target={{ bindingId: p.bindingId, agentId: p.agentId }}
              directory={directory}
            />
          )}
        </ScreenScrollView>
      )}
    </View>
  );
}

import { offersBots, AuthFilesystemReadScope } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import {
  botMemoryCapacity,
  archivedBotFact,
  type BotMemoryManage,
  type BotProfile,
  type BotWorkState,
  type BotWorkCursor,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  type RuntimeMode,
} from "@t3tools/contracts";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { botWorkReason } from "@t3tools/client-runtime/botWork";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { GrokBotImport } from "./GrokBotImport";
import { BotChats } from "./BotChats";
import { BotConnectors } from "./BotConnectors";
import { Pressable, View } from "react-native";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { GitHubReview } from "./BotGitHub";
import { BotRemoval } from "./BotRemoval";
import { Menu } from "../../components/ui/Menu";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { BotMarkdownFile } from "./BotMarkdownFile";
import { BotFiles } from "./BotFiles";
import { useEnvironmentScope } from "../../state/session";
import { BotAutomations } from "./BotAutomations";
import { BotWeeklyUsage } from "./BotWeeklyUsage";
import { uuidv4 } from "../../lib/uuid";
import { useProjects, useServerConfigs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

type Params = {
  environmentId: string;
  botId?: string;
  itemId?: string;
  fromChat?: boolean;
  view?:
    | "import"
    | "create"
    | "settings"
    | "memory"
    | "automation"
    | "files"
    | "items"
    | "connectors";
};
const states: BotWorkState[] = [
  "needs_you",
  "running",
  "queued",
  "waiting",
  "stopping",
  "done",
  "cancelled",
];
function useNames() {
  const gt = useGT();
  return {
    needs_you: gt("Needs you"),
    running: gt("Running"),
    queued: gt("Queued"),
    waiting: gt("Waiting"),
    done: gt("Completed"),
    cancelled: gt("Cancelled"),
    stopping: gt("Stopping"),
  };
}
function error(r: AtomCommandResult<unknown, unknown>) {
  return r._tag === "Failure" ? String(squashAtomCommandFailure(r)) : "";
}
function Row({ title, note, onPress }: { title: string; note?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-12 justify-center border-b border-border py-2"
      onPress={onPress}
    >
      <Text className="text-base font-t3-medium text-foreground">{title}</Text>
      {note ? <Text className="text-sm text-foreground-muted">{note}</Text> : null}
    </Pressable>
  );
}
function Notice({ text }: { text: string | null | undefined }) {
  return text ? (
    <Text accessibilityLiveRegion="polite" className="text-sm text-foreground-muted">
      {text}
    </Text>
  ) : null;
}
function Frame({ children }: { children: ReactNode }) {
  return (
    <ScreenScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-3 px-4 py-4"
    >
      {children}
    </ScreenScrollView>
  );
}
function useGo() {
  const nav = useNavigation();
  return (p: Params) => nav.dispatch(StackActions.push("BotWorkspace", p));
}
export function BotsScreen() {
  const gt = useGT(),
    configs = useServerConfigs(),
    { environments } = useEnvironments();
  const options = environments.filter((e) => offersBots(configs.get(e.environmentId)));
  const [selected, setSelected] = useState<EnvironmentId | null>(null);
  const env = selected ?? options[0]?.environmentId;
  return (
    <Frame>
      {options.length > 1 && (
        <View className="flex-row flex-wrap gap-2">
          {options.map((e) => (
            <Button
              key={e.environmentId}
              size="compact"
              tone={env === e.environmentId ? "primary" : "secondary"}
              label={e.label}
              onPress={() => setSelected(e.environmentId)}
            />
          ))}
        </View>
      )}
      {env && options.some((e) => e.environmentId === env) ? (
        <Directory key={env} env={env} />
      ) : (
        <Notice text={gt("Connect to an environment that supports bots.")} />
      )}
    </Frame>
  );
}
function Directory({ env }: { env: EnvironmentId }) {
  const gt = useGT(),
    go = useGo();
  const [query, setQuery] = useState(""),
    [offset, setOffset] = useState(0),
    [archived, setArchived] = useState(false);
  const q = useEnvironmentQuery(
    serverEnvironment.botsDirectory({
      environmentId: env,
      input: { query, offset, archived, limit: 30 },
    }),
  );
  const grokImport = useAtomValue(serverEnvironment.configValueAtom(env))?.botGrokImport;
  const can = useAtomValue(serverEnvironment.botsSave.permissionAtom(env));
  return (
    <>
      <BotWeeklyUsage environmentId={env} />
      <Input
        accessibilityLabel={gt("Search bots")}
        placeholder={gt("Search bots")}
        value={query}
        onChangeText={(v) => {
          setQuery(v);
          setOffset(0);
        }}
        className="rounded-lg border border-border p-3 text-foreground"
      />
      <View className="flex-row flex-wrap gap-2">
        {can && grokImport && (
          <Button
            label={gt("Import from Grok Bot")}
            onPress={() => go({ environmentId: env, view: "import" })}
          />
        )}
        {can && (
          <Button
            label={gt("New bot")}
            tone="primary"
            onPress={() => go({ environmentId: env, view: "create" })}
          />
        )}
        <Button
          label={archived ? gt("Active bots") : gt("Archived bots")}
          onPress={() => {
            setArchived(!archived);
            setOffset(0);
          }}
        />
      </View>
      <Notice text={q.error} />
      {q.data?.bots.map((b) => (
        <Row
          key={b.id}
          title={b.name}
          note={b.needsYou ? gt("Needs you") + " · " + b.needsYou : undefined}
          onPress={() => go({ environmentId: env, botId: b.id })}
        />
      ))}
      {q.data?.total === 0 && <Notice text={gt("No bots found.")} />}
      {offset > 0 && <Button label={gt("Previous")} onPress={() => setOffset(offset - 30)} />}
      {offset + 30 < (q.data?.total ?? 0) && (
        <Button label={gt("Next")} onPress={() => setOffset(offset + 30)} />
      )}
    </>
  );
}
export function BotWorkspaceScreen({ route }: { route: StaticScreenProps<Params>["route"] }) {
  const gt = useGT(),
    nav = useNavigation(),
    p = route.params,
    env = EnvironmentId.make(p.environmentId);
  const supportsImport = useAtomValue(serverEnvironment.configValueAtom(env))?.botGrokImport;
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={
          p.view === "create"
            ? gt("New bot")
            : p.view === "import"
              ? gt("Import from Grok Bot")
              : gt("Bots")
        }
        onBack={() => nav.goBack()}
      />
      <Frame>
        {p.view === "import" ? (
          <GrokBotImport
            env={env}
            onImported={(botId) =>
              nav.dispatch(StackActions.replace("BotWorkspace", { environmentId: env, botId }))
            }
          />
        ) : p.view === "create" ? (
          <>
            {supportsImport && (
              <Button
                label={gt("Import from Grok Bot")}
                onPress={() =>
                  nav.dispatch(
                    StackActions.push("BotWorkspace", { environmentId: env, view: "import" }),
                  )
                }
              />
            )}
            <Editor env={env} />
          </>
        ) : p.botId && p.itemId ? (
          <Item env={env} botId={p.botId} itemId={p.itemId} />
        ) : p.botId ? (
          <Workspace env={env} id={p.botId} view={p.view} fromChat={p.fromChat} />
        ) : (
          <Directory env={env} />
        )}
      </Frame>
    </View>
  );
}
function Editor({ env, bot }: { env: EnvironmentId; bot?: BotProfile }) {
  const gt = useGT(),
    nav = useNavigation(),
    projects = useProjects().filter((p) => p.environmentId === env && !p.isScratch);
  const [name, setName] = useState(bot?.name ?? ""),
    [purpose, setPurpose] = useState(bot?.purpose ?? ""),
    [allowed, setAllowed] = useState<readonly ProjectId[]>(bot?.projectIds ?? []);
  const [skillText, setSkillText] = useState(bot?.skills.join("\n") ?? "");
  const [maxActive, setMaxActive] = useState(String(bot?.maxActive ?? 1));
  const [id] = useState(() => bot?.id ?? uuidv4()),
    [rev] = useState(bot?.revision ?? 0),
    [mode, setMode] = useState<RuntimeMode>(bot?.runtimeMode ?? "approval-required");
  const [provider, setProvider] = useState<string>(bot?.modelSelection?.instanceId ?? ""),
    [model, setModel] = useState(bot?.modelSelection?.model ?? "");
  const [life, setLife] = useState<BotProfile["lifecycle"]>(bot?.lifecycle ?? "active"),
    [pin, setPin] = useState(bot?.pinned ?? false);
  const can = useAtomValue(serverEnvironment.botsSave.permissionAtom(env)),
    save = useAtomCommand(serverEnvironment.botsSave);
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const modes: { v: RuntimeMode; name: string }[] = [
    { v: "approval-required", name: gt("Ask for approval") },
    { v: "auto-accept-edits", name: gt("Accept edits") },
    { v: "auto", name: gt("Auto") },
    { v: "full-access", name: gt("Full access") },
  ];
  return (
    <>
      <Input
        accessibilityLabel={gt("Name")}
        placeholder={gt("Name")}
        className="rounded-lg border border-border p-3 text-foreground"
        value={name}
        onChangeText={setName}
        maxLength={100}
      />
      <Input
        accessibilityLabel={gt("Responsibilities")}
        placeholder={gt("Responsibilities")}
        multiline
        className="rounded-lg border border-border p-3 text-foreground"
        value={purpose}
        onChangeText={setPurpose}
      />
      <BotMarkdownFile filename="SOUL.md" value={purpose} disabled={!can} onImport={setPurpose} />
      <Text>{gt("Required skills")}</Text>
      <Input
        accessibilityLabel={gt("Required skills")}
        placeholder={gt("Skill names, one per line")}
        multiline
        value={skillText}
        onChangeText={setSkillText}
        className="rounded-lg border border-border p-3 text-foreground"
      />
      <Text>{gt("Concurrent tasks")}</Text>
      <Input
        accessibilityLabel={gt("Concurrent tasks")}
        keyboardType="number-pad"
        value={maxActive}
        onChangeText={setMaxActive}
        className="rounded-lg border border-border p-3 text-foreground"
      />
      <Text>{gt("Projects")}</Text>
      <View className="flex-row flex-wrap gap-2">
        {projects.map((p) => (
          <Button
            key={p.id}
            label={p.title}
            tone={allowed.includes(p.id) ? "primary" : "secondary"}
            onPress={() =>
              setAllowed(
                allowed.includes(p.id) ? allowed.filter((i) => i !== p.id) : [...allowed, p.id],
              )
            }
          />
        ))}
      </View>
      <Input
        placeholder={gt("Provider instance (project default)")}
        value={provider}
        onChangeText={setProvider}
        className="rounded-lg border border-border p-3 text-foreground"
      />
      <Input
        placeholder={gt("Model (project default)")}
        value={model}
        onChangeText={setModel}
        className="rounded-lg border border-border p-3 text-foreground"
      />
      <Text>{gt("Permission ceiling")}</Text>
      <View className="flex-row flex-wrap gap-2">
        {modes.map((m) => (
          <Button
            key={m.v}
            label={m.name}
            size="compact"
            tone={m.v === mode ? "primary" : "secondary"}
            onPress={() => setMode(m.v)}
          />
        ))}
      </View>
      <Button label={pin ? gt("Unpin bot") : gt("Pin bot")} onPress={() => setPin(!pin)} />
      {bot && (
        <View className="flex-row flex-wrap gap-2">
          {(["active", "paused", "archived"] as const).map((v, i) => (
            <Button
              key={v}
              label={[gt("Active"), gt("Paused"), gt("Archived")][i]!}
              tone={v === life ? "primary" : "secondary"}
              onPress={() => setLife(v)}
            />
          ))}
        </View>
      )}
      <Notice text={err} />
      <Button
        label={bot ? gt("Save") : gt("Create bot")}
        disabled={
          !can ||
          busy ||
          !name.trim() ||
          !Number.isInteger(Number(maxActive)) ||
          Number(maxActive) < 1 ||
          Number(maxActive) > 32 ||
          Boolean(provider.trim()) !== Boolean(model.trim())
        }
        tone="primary"
        onPress={async () => {
          setBusy(true);
          const r = await save({
            environmentId: env,
            input: {
              botId: id,
              expectedRevision: rev,
              name: name.trim(),
              purpose,
              projectIds: allowed,
              skills: skillText
                .split(/[,\n]/)
                .map((s) => s.trim())
                .filter(Boolean),
              maxActive: Number(maxActive),
              lifecycle: life,
              pinned: pin,
              modelSelection:
                provider.trim() && model.trim()
                  ? { instanceId: ProviderInstanceId.make(provider.trim()), model: model.trim() }
                  : null,
              runtimeMode: mode,
            },
          });
          setBusy(false);
          setErr(error(r));
          if (r._tag === "Success") {
            if (bot) nav.goBack();
            else
              nav.dispatch(StackActions.replace("BotWorkspace", { environmentId: env, botId: id }));
          }
        }}
      />
      {bot?.lifecycle === "archived" && (
        <BotRemoval
          env={env}
          bot={bot}
          done={() => nav.dispatch(StackActions.replace("BotWorkspace", { environmentId: env }))}
        />
      )}
    </>
  );
}
function Workspace({
  env,
  id,
  view,
  fromChat,
}: {
  env: EnvironmentId;
  id: string;
  view?: Params["view"];
  fromChat?: boolean;
}) {
  const gt = useGT(),
    go = useGo(),
    nav = useNavigation();
  const q = useEnvironmentQuery(
    serverEnvironment.botsProfile({ environmentId: env, input: { botId: id } }),
  );
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const canRead = useEnvironmentScope(env, AuthFilesystemReadScope);
  const hasWorkspace = config?.botWorkspaces === true && canRead;
  const home = useAtomCommand(serverEnvironment.botsHome),
    can = useAtomValue(serverEnvironment.botsHome.permissionAtom(env)),
    [err, setErr] = useState("");
  const b = q.data;
  const [opening, setOpening] = useState(false);
  const openChat = async () => {
    const r = await home({ environmentId: env, input: { botId: id } });
    setOpening(false);
    setErr(error(r));
    if (r._tag === "Success")
      nav.dispatch(
        StackActions.replace("Thread", { environmentId: env, threadId: r.value, botId: id }),
      );
  };
  const requestHomeOnMount = useEffectEvent(() =>
    home({ environmentId: env, input: { botId: id } }),
  );
  const autoOpen =
    config?.botChatWorkspaces === true && can && view === undefined && b?.lifecycle === "active";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the bot's empty chat once as the selected route resolves
  useEffect(() => {
    if (!autoOpen) return;
    let mounted = true;
    void requestHomeOnMount().then((r) => {
      if (!mounted) return;
      setErr(error(r));
      if (r._tag === "Success")
        nav.dispatch(
          StackActions.replace("Thread", { environmentId: env, threadId: r.value, botId: id }),
        );
    });
    return () => {
      mounted = false;
    };
  }, [autoOpen, nav, env, id]);

  if (!b) {
    if (hasWorkspace && view === "files") return <BotFiles env={env} bot={{ id, name: id }} />;
    return (
      <>
        <Notice text={q.error ?? gt("Loading…")} />
        {q.error && hasWorkspace && (
          <Button
            label={gt("Files")}
            onPress={() => go({ environmentId: env, botId: id, view: "files" })}
          />
        )}
      </>
    );
  }
  if (view === "settings") return <Editor env={env} bot={b} />;
  if (view === "files" && hasWorkspace) return <BotFiles env={env} bot={b} />;
  if (view === "automation") return <BotAutomations env={env} bot={b} />;
  if (view === "connectors") return <BotConnectors env={env} bot={b} />;
  if (view === "memory") return <Memory env={env} bot={b} />;
  return (
    <>
      <Text className="text-2xl font-t3-semibold text-foreground">{b.name}</Text>
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={gt("Home chat")}
          disabled={!can || opening || (autoOpen && !err)}
          onPress={() => {
            if (fromChat) {
              nav.goBack();
              return;
            }
            setOpening(true);
            void openChat();
          }}
        />
        <Button
          label={gt("Memory", { $context: "bot long-term memory" })}
          onPress={() => go({ environmentId: env, botId: id, view: "memory" })}
        />
        {hasWorkspace && (
          <Button
            label={gt("Files")}
            onPress={() => go({ environmentId: env, botId: id, view: "files" })}
          />
        )}
        {config?.botChatWorkspaces && (
          <Button
            label={
              b.connectorNeedsYou
                ? gt("Connectors") + " · " + b.connectorNeedsYou
                : gt("Connectors")
            }
            onPress={() => go({ environmentId: env, botId: id, view: "connectors" })}
          />
        )}
        <Button
          label={gt("Automations")}
          onPress={() => go({ environmentId: env, botId: id, view: "automation" })}
        />
        <Button
          label={gt("Settings")}
          onPress={() => go({ environmentId: env, botId: id, view: "settings" })}
        />
      </View>
      <Notice text={err} />
      {config?.botChatSessions && (
        <>
          <Text className="text-sm font-t3-semibold">{gt("Bot chats")}</Text>
          <BotChats env={env} botId={id} />
        </>
      )}
      <Items env={env} bot={b} />
    </>
  );
}
function Items({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    go = useGo(),
    names = useNames(),
    projects = useProjects().filter(
      (p) => p.environmentId === env && bot.projectIds.includes(p.id),
    );
  const [text, setText] = useState(""),
    [completion, setCompletion] = useState(""),
    [pid, setPid] = useState<ProjectId | null>(
      bot.projectIds.length === 1 ? bot.projectIds[0]! : null,
    ),
    [request, setRequest] = useState(uuidv4),
    [isolated, setIsolated] = useState(false),
    [cursors, setCursors] = useState<BotWorkCursor[]>([]),
    [needsYou, setNeedsYou] = useState(false),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const q = useEnvironmentQuery(
    serverEnvironment.botWorkList({
      environmentId: env,
      input: {
        botId: bot.id,
        cursor: cursors.at(-1),
        ...(needsYou ? { state: "needs_you" as const } : {}),
        limit: 30,
      },
    }),
  );
  const send = useAtomCommand(serverEnvironment.botWorkSubmit),
    can = useAtomValue(serverEnvironment.botWorkSubmit.permissionAtom(env));
  return (
    <>
      {can && bot.lifecycle === "active" && (
        <>
          <Input
            accessibilityLabel={gt("Assign work")}
            placeholder={gt("Assign work or paste a pull request link")}
            value={text}
            onChangeText={(v) => {
              setText(v);
              setRequest(uuidv4());
            }}
            multiline
            className="rounded-lg border border-border p-3 text-foreground"
          />
          <Input
            placeholder={gt("Completion condition (optional)")}
            value={completion}
            onChangeText={(v) => {
              setCompletion(v);
              setRequest(uuidv4());
            }}
            className="rounded-lg border border-border p-3 text-foreground"
          />
          <View className="flex-row flex-wrap gap-2">
            {projects.map((p) => (
              <Button
                key={p.id}
                label={p.title}
                size="compact"
                tone={pid === p.id ? "primary" : "secondary"}
                onPress={() => {
                  setPid(p.id);
                  setRequest(uuidv4());
                }}
              />
            ))}
          </View>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={isolated ? gt("New worktree") : gt("Project checkout")}
              onPress={() => {
                setIsolated(!isolated);
                setRequest(uuidv4());
              }}
            />
            <Button
              label={gt("Assign")}
              tone="primary"
              disabled={!text.trim() || !pid || busy}
              onPress={async () => {
                if (!pid) return;
                setBusy(true);
                const r = await send({
                  environmentId: env,
                  input: {
                    botId: bot.id,
                    projectId: pid,
                    requestId: request,
                    instruction: text,
                    completion,
                    isolated,
                    ...(bot.homeThreadId ? { sourceThreadId: bot.homeThreadId } : {}),
                  },
                });
                setBusy(false);
                setErr(error(r));
                if (r._tag === "Success") {
                  setText("");
                  setRequest(uuidv4());
                  go({ environmentId: env, botId: bot.id, itemId: r.value.id });
                }
              }}
            />
          </View>
        </>
      )}
      <Button
        label={gt("Needs you") + " · " + bot.needsYou}
        tone={needsYou ? "primary" : "secondary"}
        onPress={() => {
          setNeedsYou(!needsYou);
          setCursors([]);
        }}
      />
      <Notice text={err || q.error} />
      {states.map((s) => {
        const rows = q.data?.items.filter((i) => i.state === s);
        return rows?.length ? (
          <View key={s}>
            <Text className="text-xs text-foreground-muted">{names[s]}</Text>
            {rows.map((i) => (
              <Row
                key={i.id}
                title={i.title}
                note={projects.find((p) => p.id === i.projectId)?.title ?? i.projectId}
                onPress={() => go({ environmentId: env, botId: bot.id, itemId: i.id })}
              />
            ))}
          </View>
        ) : null;
      })}
      {cursors.length > 0 && (
        <Button
          label={gt("Previous")}
          onPress={() => setCursors((previous) => previous.slice(0, -1))}
        />
      )}
      {q.data?.nextCursor && (
        <Button label={gt("Next")} onPress={() => setCursors([...cursors, q.data!.nextCursor!])} />
      )}
    </>
  );
}
function Item({ env, botId, itemId }: { env: EnvironmentId; botId: string; itemId: string }) {
  const gt = useGT(),
    m = useMessages(),
    nav = useNavigation(),
    names = useNames(),
    q = useEnvironmentQuery(
      serverEnvironment.botWorkDetail({ environmentId: env, input: { botId, itemId } }),
    );
  const act = useAtomCommand(serverEnvironment.botWorkAct),
    can = useAtomValue(serverEnvironment.botWorkAct.permissionAtom(env)),
    [err, setErr] = useState("");
  const answer = useAtomCommand(serverEnvironment.botWorkAnswer),
    [reply, setReply] = useState(""),
    [key, setKey] = useState(uuidv4),
    [sending, setSending] = useState(false);
  const i = q.data;
  if (!i) return <Notice text={q.error ?? gt("Loading…")} />;
  const update = async (action: "cancel" | "retry" | "complete" | "reopen") =>
    setErr(
      error(
        await act({
          environmentId: env,
          input: { botId, itemId, expectedRevision: i.revision, action },
        }),
      ),
    );
  const send = async (followupId?: string, dismiss = false) => {
    if (sending) return;
    setSending(true);
    const r = await answer({
      environmentId: env,
      input: {
        botId,
        itemId,
        expectedRevision: i.revision,
        requestId: key,
        ...(followupId ? { followupId, dismiss } : { text: reply.trim() }),
      },
    });
    setSending(false);
    setErr(error(r));
    if (r._tag === "Success") {
      setReply("");
      setKey(uuidv4());
    }
  };
  return (
    <>
      <Text className="text-xl font-t3-semibold">{i.title}</Text>
      <Text>
        {names[i.state]} {botWorkReason(i.detail, m)}
      </Text>
      <Text selectable>{i.instruction}</Text>
      <Notice text={i.completion} />
      {i.result ? <Text selectable>{i.result}</Text> : null}
      {i.sourceThreadId && (
        <Button
          label={(i.sourceBotName ? i.sourceBotName + " · " : "") + gt("Source thread")}
          onPress={() =>
            nav.dispatch(
              StackActions.push("Thread", { environmentId: env, threadId: i.sourceThreadId }),
            )
          }
        />
      )}
      {i.threadId && (
        <Button
          label={gt("Open execution thread")}
          onPress={() =>
            nav.dispatch(StackActions.push("Thread", { environmentId: env, threadId: i.threadId }))
          }
        />
      )}
      <View className="flex-row flex-wrap gap-2">
        {can &&
          i.state !== "stopping" &&
          (i.state === "done" || i.state === "cancelled" ? (
            <Button label={gt("Reopen")} onPress={() => void update("reopen")} />
          ) : (
            <>
              {i.detail !== "thread_request" &&
                (i.state === "needs_you" || i.state === "waiting") && (
                  <>
                    <Button
                      label={gt("Mark complete")}
                      disabled={i.requiresPublication}
                      onPress={() => void update("complete")}
                    />
                    <Button
                      label={i.detail === "external_review" ? gt("Start review") : gt("Retry")}
                      onPress={() => void update("retry")}
                    />
                  </>
                )}
              <Button label={gt("Cancel")} tone="danger" onPress={() => void update("cancel")} />
            </>
          ))}
      </View>
      <Notice text={err} />
      {i.pending.map((p) => (
        <View key={p.id} className="gap-2">
          <Text>{gt("Pending follow-up")}</Text>
          <Text selectable>{p.text}</Text>
          {can && (
            <View className="flex-row gap-1">
              <Button
                label={gt("Run follow-up")}
                disabled={sending}
                onPress={() => void send(p.id)}
              />
              <Button
                label={gt("Dismiss")}
                disabled={sending}
                onPress={() => void send(p.id, true)}
              />
            </View>
          )}
        </View>
      ))}
      {can && i.threadId && i.state !== "stopping" && i.state !== "cancelled" && (
        <>
          <Input
            placeholder={gt("Ask a follow-up in this work item")}
            value={reply}
            onChangeText={(v) => {
              setReply(v);
              setKey(uuidv4());
            }}
          />
          <Button
            label={gt("Send follow-up")}
            disabled={!reply.trim() || sending}
            onPress={() => void send()}
          />
        </>
      )}
      {i.attempts.length > 1 && (
        <>
          <Text>{gt("Execution history")}</Text>
          {i.attempts.map((a) => (
            <Row
              key={a.threadId}
              title={a.createdAt}
              onPress={() =>
                nav.dispatch(
                  StackActions.push("Thread", { environmentId: env, threadId: a.threadId }),
                )
              }
            />
          ))}
        </>
      )}
      <GitHubReview env={env} botId={botId} itemId={itemId} />
    </>
  );
}
function Memory({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    projects = useProjects().filter(
      (p) => p.environmentId === env && bot.projectIds.includes(p.id),
    ),
    [scope, setScope] = useState<ProjectId | null>(null);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const canRead = useEnvironmentScope(env, AuthFilesystemReadScope);
  const [document, setDocument] = useState<"identity" | "soul" | "memory">("memory");
  return (
    <>
      {config?.botChatWorkspaces && canRead && (
        <View className="flex-row flex-wrap gap-2">
          <Button
            label={gt("Identity")}
            tone={document === "identity" ? "primary" : "secondary"}
            onPress={() => setDocument("identity")}
          />
          <Button
            label={gt("Responsibilities")}
            tone={document === "soul" ? "primary" : "secondary"}
            onPress={() => setDocument("soul")}
          />
          <Button
            label={gt("Memory", { $context: "bot long-term memory" })}
            tone={document === "memory" ? "primary" : "secondary"}
            onPress={() => setDocument("memory")}
          />
        </View>
      )}
      {document !== "memory" ? (
        <BotFiles
          key={document}
          env={env}
          bot={bot}
          initialFile={document === "identity" ? "IDENTITY.md" : "SOUL.md"}
        />
      ) : (
        <>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={gt("Shared memory")}
              tone={scope === null ? "primary" : "secondary"}
              onPress={() => setScope(null)}
            />
            {projects.map((p) => (
              <Button
                key={p.id}
                label={p.title}
                tone={scope === p.id ? "primary" : "secondary"}
                onPress={() => setScope(p.id)}
              />
            ))}
          </View>
          <MemoryDocuments
            key={scope ?? ""}
            env={env}
            botId={bot.id}
            projectId={scope}
            enabled={!!config?.botAutomaticMemory}
          />
        </>
      )}
    </>
  );
}
type MemoryProps = { env: EnvironmentId; botId: string; projectId: ProjectId | null };
function MemoryDocuments({ enabled, ...props }: MemoryProps & { enabled: boolean }) {
  return enabled ? (
    <AutomaticMemory {...props} />
  ) : (
    <MemoryEditor {...props} document="MEMORY.md" automatic={false} />
  );
}
function AutomaticMemory({ env, botId, projectId }: MemoryProps) {
  const gt = useGT();
  const [document, setDocument] = useState("MEMORY.md"),
    [err, setErr] = useState("");
  const ref = { botId, projectId };
  const status = useEnvironmentQuery(
    serverEnvironment.botMemoryStatus({ environmentId: env, input: ref }),
  );
  const manage = useAtomCommand(serverEnvironment.botMemoryManage);
  const can = useAtomValue(serverEnvironment.botMemoryManage.permissionAtom(env));
  const execute = async (input: typeof BotMemoryManage.Type) =>
    setErr(error(await manage({ environmentId: env, input })));
  const docs = Array.from(
    new Set(["MEMORY.md", ...(status.data?.documents ?? []), "memory/archive.md"]),
  );
  const busy = status.data?.runs.some((run) => run.state === "running");
  const rows = [
    { kind: "review" as const, name: gt("Automatic review"), action: gt("Review now") },
    { kind: "tidy" as const, name: gt("Automatic tidy-up"), action: gt("Tidy up now") },
  ];
  return (
    <>
      <Menu
        accessibilityLabel={gt("Memory document")}
        actions={docs.map((name) => ({
          id: name,
          title: name,
          state: name === document ? "on" : "off",
        }))}
        onPressAction={({ nativeEvent }) => setDocument(nativeEvent.event)}
      >
        <View className="min-h-12 justify-center rounded-lg border border-border px-3">
          <Text>{document}</Text>
        </View>
      </Menu>
      <MemoryEditor
        key={document}
        env={env}
        botId={botId}
        projectId={projectId}
        document={document}
        automatic
      />
      {rows.map((row) => (
        <View
          key={row.kind}
          className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border py-2"
        >
          <Text>{row.name}</Text>
          <ThemedSwitch
            accessibilityLabel={row.name}
            value={status.data?.[row.kind] ?? false}
            disabled={!can || !status.data}
            onValueChange={(enabled) => void execute({ botId, setting: row.kind, enabled })}
          />
          <Button
            label={row.action}
            disabled={!can || busy || !status.data}
            onPress={() => void execute({ ...ref, run: row.kind })}
          />
        </View>
      ))}
      {status.data?.runs.map((run) => (
        <View key={run.id} className="border-t border-border py-2">
          <Text>
            {run.kind === "review" ? gt("Memory review") : gt("Memory tidy-up")} ·{" "}
            {run.state === "complete"
              ? gt("Completed")
              : run.state === "running"
                ? gt("Running")
                : run.state === "interrupted"
                  ? gt("Interrupted")
                  : gt("Failed")}
          </Text>
          <Text className="text-sm text-foreground-muted">
            {new Date(run.startedAt).toLocaleString()} · {run.model} ·{" "}
            {gt("{count} applied", { count: run.applied })}
            {run.skipped ? " · " + gt("{count} skipped", { count: run.skipped }) : ""}
          </Text>
          {run.detail ? <Text selectable>{run.detail}</Text> : null}
        </View>
      ))}
      <Notice text={err || status.error} />
    </>
  );
}
function MemoryEditor({
  env,
  botId,
  projectId,
  document,
  automatic,
}: MemoryProps & { document: string; automatic: boolean }) {
  const gt = useGT();
  const ref = { botId, projectId, ...(automatic ? { document, includeHistoryText: false } : {}) };
  const q = useEnvironmentQuery(
    serverEnvironment.botMemoryRead({ environmentId: env, input: ref }),
  );
  const can = useAtomValue(serverEnvironment.botMemorySave.permissionAtom(env)),
    save = useAtomCommand(serverEnvironment.botMemorySave);
  const [draft, setDraft] = useState<{ revision: number; text: string } | null>(null),
    [err, setErr] = useState("");
  const entries = q.data?.entries ?? [],
    current = entries[0],
    rev = draft?.revision ?? current?.revision ?? 0;
  const body = draft?.text ?? current?.text ?? "";
  const historical =
    document === "memory/archive.md" ||
    document.startsWith("memory/journal/") ||
    document.startsWith("memory/archive/");
  const usage = gt("{used} / {capacity} characters", {
    used: Array.from(body).length,
    capacity: botMemoryCapacity(document, projectId),
  });
  const [visibleRows, setVisibleRows] = useState(20);
  const [restoredLine, setRestoredLine] = useState<number | null>(null);
  const archived =
    (document === "memory/archive.md" || document.startsWith("memory/archive/")) && body
      ? body
          .split(/\r?\n/)
          .map((line, index) => ({ line, index, fact: archivedBotFact(line) }))
          .filter((row) => row.line.trim())
          .reverse()
      : [];
  const write = async (
    change: { text: string } | { restoreRevision: number } | { restoreLine: number },
  ) => {
    const result = await save({
      environmentId: env,
      input: { ...ref, expectedRevision: rev, ...change },
    });
    setErr(error(result));
    if (result._tag === "Success") {
      setDraft(null);
      if ("restoreLine" in change) setRestoredLine(change.restoreLine);
    }
  };
  return (
    <>
      {archived.length ? (
        <View className="gap-2">
          {archived.slice(0, visibleRows).map(({ line, index, fact }) => (
            <View key={index} className="gap-1 border-b border-border py-2">
              {fact && <Text className="text-xs text-foreground-muted">{fact.document}</Text>}
              <Text selectable>{fact?.text ?? line}</Text>
              {fact && (
                <Button
                  disabled={!can || restoredLine === index}
                  label={restoredLine === index ? gt("Restored") : gt("Restore fact")}
                  onPress={() => void write({ restoreLine: index })}
                />
              )}
            </View>
          ))}
          {visibleRows < archived.length && (
            <Button label={gt("Show more")} onPress={() => setVisibleRows(visibleRows + 20)} />
          )}
        </View>
      ) : historical ? (
        <Text selectable>{body || gt("No entries yet.")}</Text>
      ) : (
        <>
          <Input
            accessibilityLabel={gt("Bot memory")}
            value={body}
            editable={can && !!q.data}
            onChangeText={(text) => setDraft({ revision: rev, text })}
            multiline
            className="min-h-24 rounded-lg border border-border p-3 text-foreground"
          />
          {automatic && <Text className="text-xs text-foreground-muted">{usage}</Text>}
          <BotMarkdownFile
            filename={document.split("/").at(-1)!}
            value={body}
            disabled={!can || !q.data}
            onImport={(text) => setDraft({ revision: rev, text })}
          />
          <Button
            label={gt("Save")}
            disabled={!can || !draft}
            onPress={() => void write({ text: body })}
          />
          {draft && (
            <Button
              label={gt("Reload current version")}
              onPress={() => {
                setDraft(null);
                setErr("");
              }}
            />
          )}
        </>
      )}
      {entries.length > 1 && (
        <Text className="text-sm font-t3-medium">{gt("Version history")}</Text>
      )}
      {entries.slice(1).map((d) => (
        <Button
          key={d.revision}
          label={
            gt("Restore version") +
            " " +
            d.revision +
            " · " +
            new Date(d.updatedAt).toLocaleString()
          }
          disabled={!can || !!draft}
          onPress={() => void write(automatic ? { restoreRevision: d.revision } : { text: d.text })}
        />
      ))}
      <Notice text={err || q.error} />
    </>
  );
}

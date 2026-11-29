import { useAtomValue } from "@effect/atom-react";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  offersBots,
  AuthFilesystemReadScope,
  type BotWorkCursor,
  type BotProfile,
  type BotWorkState,
  type EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  type RuntimeMode,
  type ThreadId,
} from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { botWorkReason } from "@t3tools/client-runtime/botWork";
import { ArrowLeftIcon, BotIcon, PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ThreadRouteView } from "../ThreadRouteView";
import { BotConnectors } from "./BotConnectors";
import { useStableCallback } from "../../hooks/useStableCallback";
import { randomUUID } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { GitHubReview } from "./BotGitHub";
import { BotRemoval } from "./BotRemoval";
import { BotMarkdownFile } from "./BotMarkdownFile";
import { BotAutomations } from "./BotAutomations";
import { BotFiles } from "./BotFiles";
import { useEnvironmentScope } from "../../state/session";
import { BotSelect } from "./BotSelect";
import { useBotEnvironmentIds } from "./BotSidebar";

type View =
  | "create"
  | "settings"
  | "memory"
  | "automation"
  | "files"
  | "items"
  | "connectors"
  | "chat";
type Search = { env?: string; bot?: string; item?: string; view?: View };
const stateOrder: BotWorkState[] = [
  "needs_you",
  "running",
  "queued",
  "waiting",
  "stopping",
  "done",
  "cancelled",
];
function useStateNames() {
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
function failure(result: AtomCommandResult<unknown, unknown>) {
  return result._tag === "Failure" ? String(squashAtomCommandFailure(result)) : "";
}
function Notice({ message }: { message: string | null | undefined }) {
  return message ? (
    <p role="status" className="text-sm text-muted-foreground">
      {message}
    </p>
  ) : null;
}
function useOpenBot(env: EnvironmentId) {
  const navigate = useNavigate();
  return (s: Search = {}) => void navigate({ to: "/bots", search: { ...s, env } });
}

export function BotsPage() {
  const gt = useGT();
  const search = useSearch({ from: "/_chat/bots" });
  const ids = useBotEnvironmentIds();
  const { environments } = useEnvironments();
  const navigate = useNavigate();
  const known = environments.filter((e) => offersBots(e.serverConfig));
  const env =
    search.env === undefined
      ? (ids[0] ?? known[0]?.environmentId)
      : known.find((e) => e.environmentId === search.env)?.environmentId;
  const offline = env !== undefined && !ids.includes(env);
  const content =
    env === undefined ? (
      <Notice message={gt("Connect to an environment that supports bots.")} />
    ) : search.view === "create" ? (
      <BotEditor key={env} env={env} />
    ) : search.bot ? (
      <BotWorkplace key={env + search.bot} env={env} id={search.bot} search={search} />
    ) : (
      <BotDirectory key={env} env={env} />
    );
  if (env && search.bot && search.view !== "create" && !offline) {
    return <SidebarInset className="h-dvh min-h-0 overflow-hidden">{content}</SidebarInset>;
  }
  return (
    <SidebarInset>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-5 sm:p-8">
          <header className="flex items-center justify-between gap-3">
            <Link to="/bots" className="flex items-center gap-2 font-semibold">
              <BotIcon className="size-4" />
              {gt("Bots")}
            </Link>
            {offline && (
              <span role="status" className="text-sm text-muted-foreground">
                {gt("Offline")}
              </span>
            )}
            {env && known.length > 1 && (
              <BotSelect
                label={gt("Environment")}
                value={env}
                options={known.map((e) => ({ value: e.environmentId, label: e.label }))}
                onChange={(value) => void navigate({ to: "/bots", search: { env: value } })}
              />
            )}
          </header>
          <fieldset disabled={offline} className="flex min-w-0 flex-col gap-5">
            {content}
          </fieldset>
        </div>
      </div>
    </SidebarInset>
  );
}
function BotDirectory({ env }: { env: EnvironmentId }) {
  const gt = useGT(),
    open = useOpenBot(env);
  const [q, setQ] = useState(""),
    [offset, setOffset] = useState(0),
    [archived, setArchived] = useState(false);
  const data = useEnvironmentQuery(
    serverEnvironment.botsDirectory({
      environmentId: env,
      input: { query: q, offset, archived, limit: 30 },
    }),
  );
  const save = useAtomValue(serverEnvironment.botsSave.permissionAtom(env));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-36 flex-1">
          <Input
            aria-label={gt("Search bots")}
            placeholder={gt("Search bots")}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
          />
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setArchived(!archived);
            setOffset(0);
          }}
        >
          {archived ? gt("Active bots") : gt("Archived bots")}
        </Button>
        {save && (
          <Button onClick={() => open({ view: "create" })}>
            <PlusIcon />
            {gt("New bot")}
          </Button>
        )}
      </div>
      <Notice message={data.error} />
      <div className="divide-y divide-border">
        {data.data?.bots.map((b) => (
          <Link
            key={b.id}
            to="/bots"
            search={{ env, bot: b.id }}
            className="flex items-center gap-3 py-3 hover:text-primary"
          >
            <BotIcon className="size-4" />
            <span className="flex-1">{b.name}</span>
            {b.lifecycle === "paused" && (
              <span className="text-xs text-muted-foreground">{gt("Paused")}</span>
            )}
            {b.needsYou > 0 && (
              <span className="text-xs">
                {gt("Needs you")} · {b.needsYou}
              </span>
            )}
          </Link>
        ))}
      </div>
      {data.data?.total === 0 && <Notice message={gt("No bots found.")} />}
      <div className="flex gap-2">
        {offset > 0 && (
          <Button variant="ghost" onClick={() => setOffset(offset - 30)}>
            {gt("Previous")}
          </Button>
        )}
        {offset + 30 < (data.data?.total ?? 0) && (
          <Button variant="ghost" onClick={() => setOffset(offset + 30)}>
            {gt("Next")}
          </Button>
        )}
      </div>
    </>
  );
}
function BotEditor({ env, profile }: { env: EnvironmentId; profile?: BotProfile }) {
  const gt = useGT(),
    open = useOpenBot(env);
  const projects = useProjects().filter((p) => p.environmentId === env);
  const catalog = useAtomValue(serverEnvironment.providersValueAtom(env)) ?? [];
  const [skillText, setSkillText] = useState(profile?.skills.join("\n") ?? "");
  const [maxActive, setMaxActive] = useState(profile?.maxActive ?? 1);
  const [id] = useState(() => profile?.id ?? randomUUID()),
    [rev] = useState(profile?.revision ?? 0);
  const [name, setName] = useState(profile?.name ?? ""),
    [purpose, setPurpose] = useState(profile?.purpose ?? "");
  const [allowed, setAllowed] = useState<readonly ProjectId[]>(profile?.projectIds ?? []),
    [mode, setMode] = useState<RuntimeMode>(profile?.runtimeMode ?? "approval-required");
  const [provider, setProvider] = useState<string>(profile?.modelSelection?.instanceId ?? ""),
    [model, setModel] = useState(profile?.modelSelection?.model ?? "");
  const [life, setLife] = useState<BotProfile["lifecycle"]>(profile?.lifecycle ?? "active"),
    [pin, setPin] = useState(profile?.pinned ?? false);
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const save = useAtomCommand(serverEnvironment.botsSave);
  const can = useAtomValue(serverEnvironment.botsSave.permissionAtom(env));
  return (
    <>
      <form
        className="flex max-w-2xl flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !can) return;
          setBusy(true);
          const result = await save({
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
              maxActive,
              lifecycle: life,
              pinned: pin,
              runtimeMode: mode,
              modelSelection:
                provider.trim() && model.trim()
                  ? { instanceId: ProviderInstanceId.make(provider.trim()), model: model.trim() }
                  : null,
            },
          });
          setBusy(false);
          setErr(failure(result));
          if (result._tag === "Success") open({ bot: result.value.id });
        }}
      >
        <h1 className="text-xl font-semibold">{profile ? gt("Bot settings") : gt("New bot")}</h1>
        <label>
          {gt("Name")}
          <Input value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {gt("Responsibilities")}
          <Textarea
            value={purpose}
            maxLength={12288}
            onChange={(e) => setPurpose(e.target.value)}
          />
        </label>
        <BotMarkdownFile filename="SOUL.md" value={purpose} disabled={!can} onImport={setPurpose} />
        <label>
          {gt("Required skills")}
          <Textarea
            placeholder={gt("Skill names, one per line")}
            value={skillText}
            onChange={(e) => setSkillText(e.target.value)}
          />
        </label>
        <label>
          {gt("Concurrent tasks")}
          <Input
            type="number"
            min={1}
            max={32}
            required
            value={maxActive}
            onChange={(e) => setMaxActive(Number(e.target.value))}
          />
        </label>
        <datalist id="bot-provider-options">
          {catalog.map((p) => (
            <option key={p.instanceId} value={p.instanceId}>
              {p.displayName ?? p.instanceId}
            </option>
          ))}
        </datalist>
        <datalist id="bot-model-options">
          {catalog
            .find((p) => p.instanceId === provider)
            ?.models.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
        </datalist>
        <fieldset>
          <legend className="mb-2">{gt("Projects")}</legend>
          <div className="flex flex-wrap gap-2">
            {projects.map((p) => (
              <Button
                type="button"
                key={p.id}
                variant={allowed.includes(p.id) ? "default" : "outline"}
                aria-pressed={allowed.includes(p.id)}
                onClick={() =>
                  setAllowed(
                    allowed.includes(p.id) ? allowed.filter((x) => x !== p.id) : [...allowed, p.id],
                  )
                }
              >
                {p.title}
              </Button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label>
            {gt("Provider instance")}
            <Input
              list="bot-provider-options"
              value={provider}
              required={!!model.trim()}
              placeholder={gt("Project default")}
              onChange={(e) => setProvider(e.target.value)}
            />
          </label>
          <label>
            {gt("Model")}
            <Input
              list="bot-model-options"
              value={model}
              required={!!provider.trim()}
              placeholder={gt("Project default")}
              onChange={(e) => setModel(e.target.value)}
            />
          </label>
        </div>
        <label>
          {gt("Permission ceiling")}
          <BotSelect
            label={gt("Permission ceiling")}
            value={mode}
            onChange={(v) => setMode(v as RuntimeMode)}
            options={[
              { value: "approval-required", label: gt("Ask for approval") },
              { value: "auto-accept-edits", label: gt("Accept edits") },
              { value: "auto", label: gt("Auto") },
              { value: "full-access", label: gt("Full access") },
            ]}
          />
        </label>
        {profile && (
          <label>
            {gt("Status")}
            <BotSelect
              label={gt("Status")}
              value={life}
              onChange={(v) => setLife(v as BotProfile["lifecycle"])}
              options={[
                { value: "active", label: gt("Active") },
                { value: "paused", label: gt("Paused") },
                { value: "archived", label: gt("Archived") },
              ]}
            />
          </label>
        )}
        <div>
          <Button type="button" variant="outline" aria-pressed={pin} onClick={() => setPin(!pin)}>
            {pin ? gt("Unpin bot") : gt("Pin bot")}
          </Button>
        </div>
        <Notice message={err} />
        <div className="flex gap-2">
          <Button type="submit" disabled={!can || busy || !name.trim()}>
            {profile ? gt("Save") : gt("Create bot")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => open(profile ? { bot: id } : {})}>
            {gt("Cancel")}
          </Button>
        </div>
      </form>
      {profile?.lifecycle === "archived" && (
        <BotRemoval env={env} bot={profile} done={() => open({})} />
      )}
    </>
  );
}
function BotWorkplace({ env, id, search }: { env: EnvironmentId; id: string; search: Search }) {
  const gt = useGT(),
    open = useOpenBot(env),
    navigate = useNavigate();
  const q = useEnvironmentQuery(
    serverEnvironment.botsProfile({ environmentId: env, input: { botId: id } }),
  );
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const readFiles = useEnvironmentScope(env, AuthFilesystemReadScope);
  const hasWorkspace = config?.botWorkspaces === true && readFiles;
  const chatWorkspace = config?.botChatWorkspaces === true;
  const can = useAtomValue(serverEnvironment.botsHome.permissionAtom(env));
  const home = useStableCallback(useAtomCommand(serverEnvironment.botsHome));
  const [threadId, setThreadId] = useState<ThreadId | null>(null);
  const [err, setErr] = useState("");
  const b = q.data;
  const ready =
    chatWorkspace &&
    can &&
    !!b &&
    b.lifecycle === "active" &&
    !search.item &&
    (search.view === undefined || search.view === "chat");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the durable empty chat only when the user enters it; never sends a message
  useEffect(() => {
    if (!ready || threadId) return;
    let current = true;
    void home({ environmentId: env, input: { botId: id } }).then((r) => {
      if (!current) return;
      if (r._tag === "Success") setThreadId(r.value);
      else setErr(failure(r));
    });
    return () => {
      current = false;
    };
  }, [ready, threadId, env, id, home]);
  if (!b)
    return (
      <div className="p-5">
        <Notice message={q.error ?? gt("Loading…")} />
      </div>
    );
  const selectedThread = threadId ?? (ready ? null : b.homeThreadId);
  const panel = search.item ? "items" : search.view;
  const showPanel = panel !== "chat";
  const explicitPanel = showPanel && (panel !== undefined || !!search.item);
  const controls = [
    {
      view: "items" as const,
      label: b.needsYou ? gt("Work items") + " · " + b.needsYou : gt("Work items"),
    },
    { view: "memory" as const, label: gt("Memory", { $context: "bot long-term memory" }) },
    ...(hasWorkspace ? [{ view: "files" as const, label: gt("Files") }] : []),
    {
      view: "connectors" as const,
      label: b.connectorNeedsYou
        ? gt("Connectors") + " · " + b.connectorNeedsYou
        : gt("Connectors"),
    },
    { view: "automation" as const, label: gt("Automations") },
    { view: "settings" as const, label: gt("Settings") },
  ];
  const body = search.item ? (
    <BotItem env={env} botId={id} itemId={search.item} />
  ) : panel === "settings" ? (
    <BotEditor env={env} profile={b} />
  ) : panel === "files" && hasWorkspace ? (
    <BotFiles key={id} env={env} bot={b} />
  ) : panel === "memory" ? (
    <BotMemory key={id} env={env} bot={b} />
  ) : panel === "automation" ? (
    <BotAutomations env={env} bot={b} />
  ) : panel === "connectors" ? (
    <BotConnectors env={env} bot={b} />
  ) : (
    <BotItems env={env} bot={b} />
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
        <Link to="/bots" aria-label={gt("Bots")} className="p-1.5">
          <BotIcon className="size-4" />
        </Link>
        <h1 className="mr-auto truncate text-sm font-semibold">{b.name}</h1>
        <Button
          size="sm"
          variant={!explicitPanel ? "secondary" : "ghost"}
          onClick={() => open({ bot: id, view: "chat" })}
        >
          {gt("Home chat")}
        </Button>
        {controls.map(({ view, label }) => (
          <Button
            key={view}
            size="sm"
            variant={panel === view ? "secondary" : "ghost"}
            onClick={() => open({ bot: id, view })}
          >
            {label}
          </Button>
        ))}
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className={
            explicitPanel
              ? "hidden min-h-0 min-w-0 flex-1 xl:flex xl:flex-col"
              : "flex min-h-0 min-w-0 flex-1 flex-col"
          }
        >
          {selectedThread ? (
            <ThreadRouteView
              target={{
                kind: "server",
                threadRef: { environmentId: env, threadId: selectedThread },
              }}
              inWorkspace
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4">
              <Notice message={err || (ready ? gt("Loading…") : undefined)} />
              {err && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    setErr("");
                    const result = await home({ environmentId: env, input: { botId: id } });
                    if (result._tag === "Success") setThreadId(result.value);
                    else setErr(failure(result));
                  }}
                >
                  {gt("Retry")}
                </Button>
              )}
              {!chatWorkspace && (
                <Button
                  disabled={!can}
                  onClick={async () => {
                    const r = await home({ environmentId: env, input: { botId: id } });
                    if (r._tag === "Success")
                      void navigate({
                        to: "/$environmentId/$threadId",
                        params: { environmentId: env, threadId: r.value },
                      });
                    else setErr(failure(r));
                  }}
                >
                  {gt("Home chat")}
                </Button>
              )}
            </div>
          )}
        </div>
        {showPanel && (
          <aside
            className={
              (explicitPanel ? "flex w-full xl:w-[25rem]" : "hidden xl:flex xl:w-[25rem]") +
              " min-h-0 shrink-0 flex-col overflow-y-auto border-l p-4"
            }
          >
            <div className="flex min-w-0 flex-col gap-4">{body}</div>
          </aside>
        )}
      </div>
    </div>
  );
}
function BotItems({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    open = useOpenBot(env),
    states = useStateNames();
  const projects = useProjects().filter(
    (p) => p.environmentId === env && bot.projectIds.includes(p.id),
  );
  const [pid, setPid] = useState(bot.projectIds.length === 1 ? bot.projectIds[0]! : ""),
    [text, setText] = useState(""),
    [completion, setCompletion] = useState(""),
    [isolated, setIsolated] = useState(false),
    [error, setError] = useState(""),
    [cursors, setCursors] = useState<BotWorkCursor[]>([]),
    [needsYou, setNeedsYou] = useState(false),
    [busy, setBusy] = useState(false);
  const [request, setRequest] = useState(() => randomUUID());
  const can = useAtomValue(serverEnvironment.botWorkSubmit.permissionAtom(env)),
    send = useAtomCommand(serverEnvironment.botWorkSubmit);
  const list = useEnvironmentQuery(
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
  return (
    <>
      <h2 className="text-base font-semibold">{gt("Work items")}</h2>
      {can && bot.lifecycle === "active" && projects.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-sm">{gt("Assign work")}</summary>
          <form
            className="mt-3 grid gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy || !pid) return;
              setBusy(true);
              const r = await send({
                environmentId: env,
                input: {
                  botId: bot.id,
                  projectId: ProjectId.make(pid),
                  requestId: request,
                  instruction: text,
                  completion,
                  isolated,
                  ...(bot.homeThreadId ? { sourceThreadId: bot.homeThreadId } : {}),
                },
              });
              setBusy(false);
              setError(failure(r));
              if (r._tag === "Success") {
                setRequest(randomUUID());
                setText("");
                open({ bot: bot.id, item: r.value.id });
              }
            }}
          >
            <Textarea
              aria-label={gt("Assign work")}
              placeholder={gt("Assign work or paste a pull request link")}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setRequest(randomUUID());
              }}
            />
            <Input
              aria-label={gt("Completion condition")}
              placeholder={gt("Completion condition (optional)")}
              value={completion}
              onChange={(e) => {
                setCompletion(e.target.value);
                setRequest(randomUUID());
              }}
            />
            <div className="flex flex-wrap gap-2">
              <BotSelect
                label={gt("Project")}
                value={pid}
                options={projects.map((p) => ({ value: p.id, label: p.title }))}
                onChange={(v) => {
                  setPid(v);
                  setRequest(randomUUID());
                }}
              />
              <Button
                type="button"
                variant="outline"
                aria-pressed={isolated}
                onClick={() => {
                  setIsolated(!isolated);
                  setRequest(randomUUID());
                }}
              >
                {isolated ? gt("New worktree") : gt("Project checkout")}
              </Button>
              <Button type="submit" disabled={!text.trim() || !pid || busy}>
                {gt("Assign")}
              </Button>
            </div>
          </form>
        </details>
      )}
      <Button
        variant={needsYou ? "default" : "outline"}
        aria-pressed={needsYou}
        onClick={() => {
          setNeedsYou(!needsYou);
          setCursors([]);
        }}
      >
        {gt("Needs you")} · {bot.needsYou}
      </Button>
      <Notice message={error || list.error} />
      {stateOrder.map((s) => {
        const items = list.data?.items.filter((i) => i.state === s);
        return items?.length ? (
          <section key={s}>
            <h2 className="mb-1 text-xs font-semibold text-muted-foreground">
              {states[s]} · {items.length}
            </h2>
            {items.map((i) => (
              <Link
                key={i.id}
                to="/bots"
                search={{ env, bot: bot.id, item: i.id }}
                className="flex gap-3 border-b py-2.5 text-sm"
              >
                <span className="text-muted-foreground">
                  {projects.find((p) => p.id === i.projectId)?.title ?? i.projectId}
                </span>
                {i.title}
              </Link>
            ))}
          </section>
        ) : null;
      })}
      {list.data?.total === 0 && <Notice message={gt("No work items yet.")} />}
      <div className="flex gap-2">
        {cursors.length > 0 && (
          <Button variant="ghost" onClick={() => setCursors((previous) => previous.slice(0, -1))}>
            {gt("Previous")}
          </Button>
        )}
        {list.data?.nextCursor && (
          <Button variant="ghost" onClick={() => setCursors([...cursors, list.data!.nextCursor!])}>
            {gt("Next")}
          </Button>
        )}
      </div>
    </>
  );
}
function BotItem({ env, botId, itemId }: { env: EnvironmentId; botId: string; itemId: string }) {
  const gt = useGT(),
    m = useMessages(),
    open = useOpenBot(env),
    states = useStateNames();
  const q = useEnvironmentQuery(
    serverEnvironment.botWorkDetail({ environmentId: env, input: { botId, itemId } }),
  );
  const can = useAtomValue(serverEnvironment.botWorkAct.permissionAtom(env)),
    act = useAtomCommand(serverEnvironment.botWorkAct),
    [err, setErr] = useState("");
  const answer = useAtomCommand(serverEnvironment.botWorkAnswer);
  const [reply, setReply] = useState(""),
    [key, setKey] = useState(randomUUID),
    [sending, setSending] = useState(false);
  const i = q.data;
  if (!i) return <Notice message={q.error ?? gt("Loading…")} />;
  const update = async (action: "retry" | "cancel" | "complete" | "reopen") =>
    setErr(
      failure(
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
    setErr(failure(r));
    if (r._tag === "Success") {
      setReply("");
      setKey(randomUUID());
    }
  };
  return (
    <>
      <div>
        <Button variant="ghost" onClick={() => open({ bot: botId, view: "items" })}>
          <ArrowLeftIcon />
          {gt("Work items")}
        </Button>
      </div>
      <h1 className="text-xl font-semibold">{i.title}</h1>
      <p className="text-muted-foreground">
        {states[i.state]} {botWorkReason(i.detail, m)}
      </p>
      <p className="whitespace-pre-wrap">{i.instruction}</p>
      {i.completion && (
        <section>
          <h2>{gt("Completion condition")}</h2>
          <p>{i.completion}</p>
        </section>
      )}
      {i.result && (
        <section>
          <h2>{gt("Result")}</h2>
          <p className="whitespace-pre-wrap">{i.result}</p>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {i.sourceThreadId && (
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: env, threadId: i.sourceThreadId }}
            className="text-sm underline"
          >
            {i.sourceBotName ? i.sourceBotName + " · " : ""}
            {gt("Source thread")}
          </Link>
        )}
        {i.threadId && (
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: env, threadId: i.threadId }}
            className="text-sm underline"
          >
            {gt("Open execution thread")}
          </Link>
        )}
        {can &&
          i.state !== "stopping" &&
          (i.state === "done" || i.state === "cancelled" ? (
            <Button variant="outline" onClick={() => void update("reopen")}>
              {gt("Reopen")}
            </Button>
          ) : (
            <>
              {i.detail !== "thread_request" &&
                (i.state === "needs_you" || i.state === "waiting") && (
                  <>
                    <Button
                      disabled={i.requiresPublication}
                      onClick={() => void update("complete")}
                    >
                      {gt("Mark complete")}
                    </Button>
                    <Button variant="outline" onClick={() => void update("retry")}>
                      {i.detail === "external_review" ? gt("Start review") : gt("Retry")}
                    </Button>
                  </>
                )}
              <Button variant="outline" onClick={() => void update("cancel")}>
                {gt("Cancel")}
              </Button>
            </>
          ))}
      </div>
      <Notice message={err} />
      {i.pending.map((p) => (
        <section key={p.id} className="grid gap-2 border-t py-3">
          <h2>{gt("Pending follow-up")}</h2>
          <p className="whitespace-pre-wrap">{p.text}</p>
          {can && (
            <div className="flex gap-2">
              <Button disabled={sending} onClick={() => void send(p.id)}>
                {gt("Run follow-up")}
              </Button>
              <Button variant="ghost" disabled={sending} onClick={() => void send(p.id, true)}>
                {gt("Dismiss")}
              </Button>
            </div>
          )}
        </section>
      ))}
      {can && i.threadId && i.state !== "cancelled" && i.state !== "stopping" && (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (reply.trim()) void send();
          }}
        >
          <Textarea
            aria-label={gt("Follow-up")}
            placeholder={gt("Ask a follow-up in this work item")}
            value={reply}
            onChange={(e) => {
              setReply(e.target.value);
              setKey(randomUUID());
            }}
          />
          <div>
            <Button type="submit" disabled={!reply.trim() || sending}>
              {gt("Send follow-up")}
            </Button>
          </div>
        </form>
      )}
      {i.attempts.length > 1 && (
        <details>
          <summary>{gt("Execution history")}</summary>
          <ul>
            {i.attempts.map((a) => (
              <li key={a.threadId}>
                <Link
                  className="underline"
                  to="/$environmentId/$threadId"
                  params={{ environmentId: env, threadId: a.threadId }}
                >
                  {a.createdAt}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      <GitHubReview env={env} botId={botId} itemId={itemId} />
    </>
  );
}
function BotMemory({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    projects = useProjects().filter(
      (p) => p.environmentId === env && bot.projectIds.includes(p.id),
    ),
    [scope, setScope] = useState("");
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const canRead = useEnvironmentScope(env, AuthFilesystemReadScope);
  const [document, setDocument] = useState<"identity" | "soul" | "memory">("memory");
  return (
    <>
      {config?.botChatWorkspaces && canRead && (
        <nav className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant={document === "identity" ? "secondary" : "ghost"}
            onClick={() => setDocument("identity")}
          >
            {gt("Identity")}
          </Button>
          <Button
            size="sm"
            variant={document === "soul" ? "secondary" : "ghost"}
            onClick={() => setDocument("soul")}
          >
            {gt("Responsibilities")}
          </Button>
          <Button
            size="sm"
            variant={document === "memory" ? "secondary" : "ghost"}
            onClick={() => setDocument("memory")}
          >
            {gt("Memory", { $context: "bot long-term memory" })}
          </Button>
        </nav>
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
          <BotSelect
            label={gt("Memory scope")}
            value={scope}
            options={[
              { value: "", label: gt("Shared memory") },
              ...projects.map((p) => ({ value: p.id, label: p.title })),
            ]}
            onChange={setScope}
          />
          <MemoryScope
            key={scope}
            env={env}
            botId={bot.id}
            projectId={scope ? ProjectId.make(scope) : null}
          />
        </>
      )}
    </>
  );
}
function MemoryScope({
  env,
  botId,
  projectId,
}: {
  env: EnvironmentId;
  botId: string;
  projectId: ProjectId | null;
}) {
  const gt = useGT(),
    q = useEnvironmentQuery(
      serverEnvironment.botMemoryRead({ environmentId: env, input: { botId, projectId } }),
    );
  const can = useAtomValue(serverEnvironment.botMemorySave.permissionAtom(env)),
    save = useAtomCommand(serverEnvironment.botMemorySave);
  const [draft, setDraft] = useState<{ rev: number; text: string } | null>(null),
    [err, setErr] = useState("");
  const entries = q.data?.entries ?? [],
    current = entries[0];
  const rev = draft?.rev ?? current?.revision ?? 0;
  const proposals = useEnvironmentQuery(
    serverEnvironment.botProposals({ environmentId: env, input: { botId, projectId } }),
  );
  const decide = useAtomCommand(serverEnvironment.botDecideMemory);
  const resolveProposal = async (proposalId: string, decision: "accept" | "dismiss") => {
    const result = await decide({
      environmentId: env,
      input: { botId, projectId, proposalId, decision },
    });
    setErr(failure(result));
  };
  return (
    <>
      <Textarea
        aria-label={gt("Bot memory")}
        value={draft?.text ?? current?.text ?? ""}
        disabled={!can || !q.data}
        maxLength={12288}
        onChange={(e) => setDraft({ rev, text: e.target.value })}
      />
      <BotMarkdownFile
        filename={projectId ? "PROJECT-MEMORY.md" : "MEMORY.md"}
        value={draft?.text ?? current?.text ?? ""}
        disabled={!can || !q.data}
        onImport={(text) => setDraft({ rev, text })}
      />
      <div className="flex gap-2">
        <Button
          disabled={!can || !draft}
          onClick={async () => {
            if (!draft) return;
            const r = await save({
              environmentId: env,
              input: { botId, projectId, expectedRevision: rev, text: draft.text },
            });
            setErr(failure(r));
            if (r._tag === "Success") setDraft(null);
          }}
        >
          {gt("Save")}
        </Button>
        {draft && (
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(null);
              setErr("");
            }}
          >
            {gt("Reload current version")}
          </Button>
        )}
      </div>
      <Notice message={err || q.error} />
      {proposals.data?.proposals.map((p) => (
        <section key={p.id} className="space-y-2 border-t py-2">
          <h3 className="text-sm font-medium">{gt("Suggested memory change")}</h3>
          <p className="whitespace-pre-wrap text-sm">{p.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!can || !!draft || p.baseRevision !== (current?.revision ?? 0)}
              onClick={() => void resolveProposal(p.id, "accept")}
            >
              {gt("Accept")}
            </Button>
            <Button
              variant="outline"
              disabled={!can}
              onClick={() => setDraft({ rev: current?.revision ?? 0, text: p.text })}
            >
              {gt("Edit suggestion")}
            </Button>
            <Button
              variant="ghost"
              disabled={!can}
              onClick={() => void resolveProposal(p.id, "dismiss")}
            >
              {gt("Dismiss")}
            </Button>
          </div>
        </section>
      ))}
      {entries.slice(1).map((d) => (
        <div key={d.revision} className="flex items-center gap-2">
          <span>{d.updatedAt}</span>
          <Button
            variant="outline"
            disabled={!can}
            onClick={() => setDraft({ rev: current?.revision ?? 0, text: d.text })}
          >
            {gt("Restore version")} {d.revision}
          </Button>
        </div>
      ))}
    </>
  );
}

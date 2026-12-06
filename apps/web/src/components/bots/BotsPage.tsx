import { useAtomValue } from "@effect/atom-react";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  offersBots,
  AuthFilesystemReadScope,
  type BotWorkCursor,
  botMemoryCapacity,
  archivedBotFact,
  type BotMemoryManage,
  type BotProfile,
  type BotWorkState,
  type EnvironmentId,
  ProjectId,
  type ModelSelection,
  type BotAppearance,
  type RuntimeMode,
  type ThreadId,
} from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { botWorkReason } from "@t3tools/client-runtime/botWork";
import { ArrowLeftIcon, BotIcon, PlusIcon, PanelRightOpenIcon, DownloadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ThreadRouteView } from "../ThreadRouteView";
import { GrokBotImport } from "./GrokBotImport";
import { BotDetails, type BotDetailView } from "./BotDetails";
import { BotPanelHeader } from "./orca/BotPanelHeader";
import type { ChatWorkspaceHeader } from "../chat/ChatHeader";
import { BotNewChat } from "./BotChats";
import { RightPanelResizeHandle } from "../preview/RightPanelResizeHandle";
import { useResizableWidth } from "../../hooks/useResizableWidth";
import type { CSSProperties } from "react";
import { OpenClawDirectoryRows, OpenClawSetupButton } from "./openclaw/OpenClawDirectory";
import { OpenClawWorkspace } from "./openclaw/OpenClawWorkspace";
import { useClawDirectory } from "./openclaw/shared";
import {
  CollaborationCreateDialog,
  CollaborationDirectorySection,
  CollaborationNewRoomButton,
} from "./collaboration/CollaborationDirectorySection";
import { CollaborationRoomWorkspace } from "./collaboration/CollaborationRoomView";
import { useCollaborationDirectory } from "./collaboration/shared";
import { filterCollaborationRooms } from "@t3tools/client-runtime/collaboration";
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
import { Switch } from "../ui/switch";
import { BotMarkdownFile } from "./BotMarkdownFile";
import { BotAutomations } from "./BotAutomations";
import { BotFiles } from "./BotFiles";
import { useEnvironmentScope } from "../../state/session";
import { BotSelect } from "./BotSelect";
import { useBotEnvironmentIds, usePreferredBotHost } from "./botEnvironments";
import { NewBotDialog } from "./orca/NewBotDialog";
import { BotAvatarTile } from "./orca/BotAvatarTile";
import { BotPicturePicker } from "./orca/BotPicturePicker";
import { BotAgentField } from "./BotAgentField";
import { BotProjectsField } from "./BotProjectsField";
import { newBotAppearance } from "@t3tools/client-runtime/botCreation";

type View =
  | "import"
  | "overview"
  | "create"
  | "new-room"
  | "settings"
  | "memory"
  | "automation"
  | "files"
  | "items"
  | "connectors"
  | "chat";
type Search = {
  env?: string;
  bot?: string;
  room?: string;
  project?: ProjectId;
  item?: string;
  session?: ThreadId;
  view?: View;
};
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
  const preferred = usePreferredBotHost(ids);
  const env =
    search.env === undefined
      ? (preferred ?? known[0]?.environmentId)
      : known.find((e) => e.environmentId === search.env)?.environmentId;
  const offline = env !== undefined && !ids.includes(env);
  const roomSupported =
    known.find((e) => e.environmentId === env)?.serverConfig?.openClawCollaboration === true;
  const content =
    env === undefined ? (
      <Notice message={gt("Connect to an environment that supports bots.")} />
    ) : (search.room || search.view === "new-room") && !roomSupported ? (
      <Notice message={gt("OpenClaw bot collaboration is not enabled on this environment.")} />
    ) : search.room ? (
      <CollaborationRoomWorkspace
        key={JSON.stringify([env, search.room])}
        env={env}
        roomId={search.room}
      />
    ) : search.claw && search.agent ? (
      <OpenClawWorkspace
        key={JSON.stringify([env, search.claw, search.agent])}
        env={env}
        agent={{ bindingId: search.claw, agentId: search.agent }}
        conversation={search.conversation}
        panel={search.panel}
      />
    ) : search.view === "import" ? (
      <GrokBotImport
        env={env}
        onImported={(bot) => void navigate({ to: "/bots", search: { env, bot } })}
      />
    ) : search.view === "new-room" ? (
      <>
        <BotDirectory key={env} env={env} />
        <CollaborationCreateDialog
          env={env}
          initialProjectId={search.project}
          onClose={() => void navigate({ to: "/bots", search: { env }, replace: true })}
        />
      </>
    ) : search.view === "create" ? (
      <>
        <BotDirectory key={env} env={env} />
        <NewBotDialog
          initialHost={env}
          onClose={() => void navigate({ to: "/bots", search: { env }, replace: true })}
        />
      </>
    ) : search.bot ? (
      <BotWorkplace key={env + search.bot} env={env} id={search.bot} search={search} />
    ) : (
      <BotDirectory key={env} env={env} />
    );
  if (
    env &&
    ((search.bot && !offline) || search.room || (search.claw && search.agent)) &&
    search.view !== "create" &&
    search.view !== "new-room"
  ) {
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
  const [creating, setCreating] = useState(false);
  const createButton = useRef<HTMLButtonElement>(null);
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
  const claw = useClawDirectory(env);
  const collaboration = useCollaborationDirectory(env);
  const matchingRooms = filterCollaborationRooms(collaboration.data?.rooms ?? [], {
    query: q,
    archived,
  });
  const grokImport = useAtomValue(serverEnvironment.configValueAtom(env))?.botGrokImport;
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
        <OpenClawSetupButton env={env} />
        <CollaborationNewRoomButton env={env} />
        {grokImport && save && (
          <Button variant="outline" onClick={() => open({ view: "import" })}>
            <DownloadIcon />
            {gt("Import from Grok Bot")}
          </Button>
        )}
        {save && (
          <Button ref={createButton} onClick={() => setCreating(true)}>
            <PlusIcon />
            {gt("New bot")}
          </Button>
        )}
      </div>
      {creating && (
        <NewBotDialog
          initialHost={env}
          onClose={() => setCreating(false)}
          onCreated={() => setCreating(false)}
          returnFocus={createButton}
        />
      )}
      {offset === 0 && <CollaborationDirectorySection env={env} query={q} archived={archived} />}
      <Notice message={data.error} />
      <div className="divide-y divide-border">
        {data.data?.bots.map((b) => (
          <Link
            key={b.id}
            to="/bots"
            search={{ env, bot: b.id }}
            className="flex items-center gap-3 py-3 hover:text-primary"
          >
            <BotAvatarTile name={b.name} appearance={b.appearance} className="size-8 rounded-lg" />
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
        {!archived && offset === 0 && claw.data && (
          <OpenClawDirectoryRows env={env} directory={claw.data} query={q} />
        )}
      </div>
      {data.data?.total === 0 &&
        matchingRooms.length === 0 &&
        (archived ||
          !claw.data?.agents.some((a) =>
            ("OpenClaw " + a.name + " " + a.id).toLowerCase().includes(q.trim().toLowerCase()),
          )) && <Notice message={gt("No bots found.")} />}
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
function BotEditor({ env, profile }: { env: EnvironmentId; profile: BotProfile }) {
  const appearanceEnabled = useAtomValue(serverEnvironment.configValueAtom(env))?.botAppearance;
  const [appearance, setAppearance] = useState<BotAppearance | undefined>(profile.appearance);
  const gt = useGT(),
    open = useOpenBot(env);
  const [skillText, setSkillText] = useState(profile.skills.join("\n"));
  const id = profile.id;
  const [rev] = useState(profile.revision);
  const [name, setName] = useState(profile.name),
    [purpose, setPurpose] = useState(profile.purpose);
  const [allowed, setAllowed] = useState<readonly ProjectId[]>(profile.projectIds),
    [mode, setMode] = useState<RuntimeMode>(profile.runtimeMode);
  const [modelSelection, setModelSelection] = useState<ModelSelection | null>(
    profile.modelSelection,
  );
  const [life, setLife] = useState<BotProfile["lifecycle"]>(profile.lifecycle),
    [pin, setPin] = useState(profile.pinned);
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
              ...(appearanceEnabled && appearance ? { appearance } : {}),
              lifecycle: life,
              pinned: pin,
              runtimeMode: mode,
              modelSelection,
            },
          });
          setBusy(false);
          setErr(failure(result));
          if (result._tag === "Success") open({ bot: result.value.id });
        }}
      >
        <h1 className="text-xl font-semibold">{gt("Bot settings")}</h1>
        {appearanceEnabled &&
          (appearance ? (
            <div>
              <BotPicturePicker name={name} appearance={appearance} onChange={setAppearance} />
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => setAppearance(newBotAppearance(profile.id))}
            >
              {gt("Change bot picture")}
            </Button>
          ))}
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
        <BotAgentField
          env={env}
          projectId={allowed.length === 1 ? allowed[0]! : null}
          value={modelSelection}
          onChange={setModelSelection}
          mode={mode}
          onModeChange={setMode}
        />
        <div>
          <BotProjectsField env={env} selected={allowed} onChange={setAllowed} />
        </div>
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
        <div>
          <Button type="button" variant="outline" aria-pressed={pin} onClick={() => setPin(!pin)}>
            {pin ? gt("Unpin bot") : gt("Pin bot")}
          </Button>
        </div>
        <Notice message={err} />
        <div className="flex gap-2">
          <Button type="submit" disabled={!can || busy || !name.trim()}>
            {gt("Save")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => open({ bot: id })}>
            {gt("Cancel")}
          </Button>
        </div>
      </form>
      {profile.lifecycle === "archived" && (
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
  const resize = useResizableWidth({
    storageKey: "t3.botDetails.width",
    defaultWidth: 336,
    minWidth: 272,
    maxWidth: 560,
    edge: "left",
  });
  const { environments } = useEnvironments();
  const session = search.session;
  const ready = chatWorkspace && can && !!b && b.lifecycle === "active" && !session;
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
  const panel: BotDetailView = search.item
    ? "items"
    : search.view === "chat" ||
        search.view === "create" ||
        search.view === "new-room" ||
        search.view === "import" ||
        !search.view
      ? "overview"
      : search.view;
  const showPanel = search.view !== "chat",
    explicitPanel = showPanel && (search.view !== undefined || !!search.item);
  const openPanel = (view: BotDetailView | "chat", item?: string, target = session) =>
    open({ bot: id, view, ...(target ? { session: target } : {}), ...(item ? { item } : {}) });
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
  ) : panel === "items" ? (
    <BotItems env={env} bot={b} />
  ) : (
    <BotDetails
      env={env}
      bot={b}
      files={hasWorkspace}
      connectors={chatWorkspace}
      onOpen={openPanel}
      onWork={(item, target) => openPanel("items", item, target ?? session)}
    />
  );
  const selectedThread = b.homeThreadId ?? threadId;
  const header: ChatWorkspaceHeader = {
    parent: (
      <Link
        to="/bots"
        className="flex items-center gap-1.5 truncate rounded text-xs text-muted-foreground hover:text-foreground"
        aria-label={gt("Bots")}
      >
        <BotIcon className="size-3.5" />
        {gt("Bots")}
      </Link>
    ),
    actions: (
      <div className="flex shrink-0 items-center gap-1">
        {config?.botChatSessions && b.lifecycle === "active" && <BotNewChat env={env} botId={id} />}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={gt("Bot details")}
          title={gt("Bot details")}
          className={showPanel ? "lg:hidden" : undefined}
          onClick={() => openPanel("overview")}
        >
          <PanelRightOpenIcon />
        </Button>
      </div>
    ),
  };
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div
        className={
          explicitPanel ? "hidden min-w-0 flex-1 flex-col lg:flex" : "flex min-w-0 flex-1 flex-col"
        }
      >
        {session && config?.botChatSessions ? (
          <BotSelectedChat
            key={env + id + session}
            env={env}
            botId={id}
            thread={session}
            header={header}
          />
        ) : selectedThread ? (
          <ThreadRouteView
            key={selectedThread}
            target={{ kind: "server", threadRef: { environmentId: env, threadId: selectedThread } }}
            inWorkspace
            workspaceHeader={header}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4">
            <div className="flex items-center gap-3">
              {header.parent}
              {header.actions}
            </div>
            <Notice message={err || (ready ? gt("Loading…") : undefined)} />
            {(err || !chatWorkspace) && (
              <Button
                variant="outline"
                disabled={!can}
                onClick={async () => {
                  const result = await home({ environmentId: env, input: { botId: id } });
                  setErr(failure(result));
                  if (result._tag === "Success") {
                    if (chatWorkspace) setThreadId(result.value);
                    else
                      void navigate({
                        to: "/$environmentId/$threadId",
                        params: { environmentId: env, threadId: result.value },
                      });
                  }
                }}
              >
                {err ? gt("Retry") : gt("Home chat")}
              </Button>
            )}
          </div>
        )}
      </div>
      {showPanel && (
        <aside
          aria-label={gt("Bot details")}
          className={
            (explicitPanel ? "flex" : "hidden lg:flex") +
            " relative min-h-0 w-full min-w-0 shrink-0 flex-col border-l bg-sidebar/40 lg:w-[min(var(--resizable-width),48%)]"
          }
          style={{ "--resizable-width": resize.width + "px" } as CSSProperties}
        >
          <RightPanelResizeHandle
            handlers={resize.handlers}
            label={gt("Resize bot details")}
            className="hidden lg:block"
            tabIndex={0}
            aria-valuenow={resize.width}
            aria-valuemin={272}
            aria-valuemax={560}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                resize.setWidth(resize.width + (e.key === "ArrowLeft" ? 16 : -16));
              }
            }}
          />
          <div className="@container flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto py-3 pr-2 pl-3.5">
            <BotPanelHeader
              bot={b}
              host={environments.find((e) => e.environmentId === env)?.label ?? ""}
              onSettings={() => openPanel("settings")}
              onClose={() => openPanel("chat")}
            />
            {panel !== "overview" && (
              <div>
                <Button variant="ghost" size="sm" onClick={() => openPanel("overview")}>
                  <ArrowLeftIcon />
                  {gt("Bot details")}
                </Button>
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-3.5">{body}</div>
          </div>
        </aside>
      )}
    </div>
  );
}
function BotSelectedChat({
  env,
  botId,
  thread,
  header,
}: {
  env: EnvironmentId;
  botId: string;
  thread: ThreadId;
  header: ChatWorkspaceHeader;
}) {
  const gt = useGT();
  const q = useEnvironmentQuery(
    serverEnvironment.botChats({
      environmentId: env,
      input: { botId, threadId: thread, limit: 1 },
    }),
  );
  if (!q.data?.chats.length)
    return (
      <div className="m-auto grid gap-2 p-4">
        {header.parent}
        {header.actions}
        <Notice message={q.error || (q.data ? gt("This chat is unavailable.") : gt("Loading…"))} />
      </div>
    );
  return (
    <ThreadRouteView
      target={{ kind: "server", threadRef: { environmentId: env, threadId: thread } }}
      inWorkspace
      workspaceHeader={header}
    />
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
  const sessions = useAtomValue(serverEnvironment.configValueAtom(env))?.botChatSessions;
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
                search={{
                  env,
                  bot: bot.id,
                  item: i.id,
                  ...(sessions && i.threadId ? { session: i.threadId } : {}),
                }}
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
  const sessions = useAtomValue(serverEnvironment.configValueAtom(env))?.botChatSessions;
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
            {...(sessions
              ? { to: "/bots" as const, search: { env, bot: botId, session: i.threadId } }
              : {
                  to: "/$environmentId/$threadId" as const,
                  params: { environmentId: env, threadId: i.threadId },
                })}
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
                  {...(sessions
                    ? { to: "/bots" as const, search: { env, bot: botId, session: a.threadId } }
                    : {
                        to: "/$environmentId/$threadId" as const,
                        params: { environmentId: env, threadId: a.threadId },
                      })}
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
            value={scope ? "project:" + scope : "shared"}
            options={[
              { value: "shared", label: gt("Shared memory") },
              ...projects.map((p) => ({ value: "project:" + p.id, label: p.title })),
            ]}
            onChange={(value) => setScope(value === "shared" ? "" : value.slice(8))}
          />
          <MemoryDocuments
            key={scope}
            env={env}
            botId={bot.id}
            projectId={scope ? ProjectId.make(scope) : null}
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
    setErr(failure(await manage({ environmentId: env, input })));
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
      <BotSelect
        label={gt("Memory document")}
        value={document}
        options={docs.map((name) => ({ value: name, label: name }))}
        onChange={setDocument}
      />
      <MemoryEditor
        key={document}
        env={env}
        botId={botId}
        projectId={projectId}
        document={document}
        automatic
      />
      <section className="grid gap-3 border-t pt-4">
        {rows.map((row) => (
          <div key={row.kind} className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={status.data?.[row.kind] ?? false}
                disabled={!can || !status.data}
                onCheckedChange={(enabled) => void execute({ botId, setting: row.kind, enabled })}
              />
              {row.name}
            </label>
            <Button
              size="sm"
              variant="outline"
              disabled={!can || busy || !status.data}
              onClick={() => void execute({ ...ref, run: row.kind })}
            >
              {row.action}
            </Button>
          </div>
        ))}
        {status.data?.runs.map((run) => (
          <div key={run.id} className="border-t pt-2 text-sm">
            <span>{run.kind === "review" ? gt("Memory review") : gt("Memory tidy-up")}</span>
            {" · "}
            <span>
              {run.state === "complete"
                ? gt("Completed")
                : run.state === "running"
                  ? gt("Running")
                  : run.state === "interrupted"
                    ? gt("Interrupted")
                    : gt("Failed")}
            </span>
            <p className="text-muted-foreground">
              {new Date(run.startedAt).toLocaleString()} · {run.model} ·{" "}
              {gt("{count} applied", { count: run.applied })}
              {run.skipped ? " · " + gt("{count} skipped", { count: run.skipped }) : ""}
            </p>
            {run.detail && <p>{run.detail}</p>}
          </div>
        ))}
      </section>
      <Notice message={err || status.error} />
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
    setErr(failure(result));
    if (result._tag === "Success") {
      setDraft(null);
      if ("restoreLine" in change) setRestoredLine(change.restoreLine);
    }
  };
  return (
    <>
      {archived.length ? (
        <div className="grid gap-2">
          {archived.slice(0, visibleRows).map(({ line, index, fact }) => (
            <div
              key={index}
              className="flex items-center justify-between gap-3 border-b py-2 text-sm"
            >
              <div className="min-w-0 break-words">
                {fact && <div className="text-xs text-muted-foreground">{fact.document}</div>}
                {fact?.text ?? line}
              </div>
              {fact && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!can || restoredLine === index}
                  onClick={() => void write({ restoreLine: index })}
                >
                  {restoredLine === index ? gt("Restored") : gt("Restore fact")}
                </Button>
              )}
            </div>
          ))}
          {visibleRows < archived.length && (
            <Button variant="ghost" onClick={() => setVisibleRows(visibleRows + 20)}>
              {gt("Show more")}
            </Button>
          )}
        </div>
      ) : historical ? (
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-sm">
          {body || gt("No entries yet.")}
        </pre>
      ) : (
        <>
          <Textarea
            aria-label={gt("Bot memory")}
            value={body}
            disabled={!can || !q.data}
            maxLength={document === "MEMORY.md" ? 12288 : 131072}
            onChange={(e) => setDraft({ revision: rev, text: e.target.value })}
          />
          {automatic && <p className="text-xs text-muted-foreground">{usage}</p>}
          <BotMarkdownFile
            filename={document.split("/").at(-1)!}
            value={body}
            disabled={!can || !q.data}
            onImport={(text) => setDraft({ revision: rev, text })}
          />
          <div className="flex gap-2">
            <Button disabled={!can || !draft} onClick={() => void write({ text: body })}>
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
        </>
      )}
      {entries.length > 1 && (
        <details>
          <summary className="cursor-pointer text-sm">{gt("Version history")}</summary>
          {entries.slice(1).map((d) => (
            <div key={d.revision} className="flex items-center justify-between gap-2 py-1 text-sm">
              <time dateTime={d.updatedAt}>{new Date(d.updatedAt).toLocaleString()}</time>
              <Button
                variant="outline"
                size="sm"
                disabled={!can || !!draft}
                onClick={() =>
                  void write(automatic ? { restoreRevision: d.revision } : { text: d.text })
                }
              >
                {gt("Restore version")} {d.revision}
              </Button>
            </div>
          ))}
        </details>
      )}
      <Notice message={err || q.error} />
    </>
  );
}

import {
  BotRequestError,
  CommandId,
  MessageId,
  ProjectId,
  ThreadId,
  isRuntimeModeAbove,
  isBotExecutionThread,
  type BotSubmitInput,
  type BotChatCreate,
  type BotScheduleInput,
  type BotWorkState,
  type ModelSelection,
  type RuntimeMode,
} from "@renaissancemind/contracts";
import { randomUuidV4 } from "@renaissancemind/provider-core/server/randomUuid";
import { subagentResultForRun } from "@renaissancemind/provider-core/server/subagentProjection";
import { parseGitRemoteRepository } from "@renaissancemind/shared/git";
import * as Git from "../vcs/GitVcsDriver.ts";
import { resolveProjectSettings } from "@renaissancemind/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@renaissancemind/shared/usageLimits";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";

import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as AttachmentClaims from "../orchestration-v2/AttachmentClaims.ts";
import * as ThreadMessageIntake from "../orchestration-v2/ThreadMessageIntake.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as Projects from "../project/ProjectService.ts";
import * as Folders from "../project/ManagedProjectFolders.ts";
import * as Providers from "../provider/ProviderRegistry.ts";
import * as Settings from "../serverSettings.ts";
import * as Schedules from "../scheduledTasks/ScheduledTaskService.ts";
import * as Store from "./BotStore.ts";
import * as BotAttachments from "./BotAttachments.ts";
import * as BotGitHub from "./BotGitHub.ts";
import * as Removal from "./BotRemoval.ts";
import * as BotImport from "./BotImport.ts";
import * as MemorySearch from "./BotMemorySearch.ts";
import * as MemoryMaintenance from "./BotMemoryMaintenance.ts";
import * as Feedback from "./BotFeedback.ts";
import * as BotConnectedApps from "./BotConnectedApps.ts";

interface Job {
  id: string;
  bot_id: string;
  project_id: ProjectId;
  current_thread: ThreadId;
  state: BotWorkState;
  title: string;
  instruction: string;
  completion: string;
  isolated: number;
  phase: string;
  snapshot: string;
  attachments: string;
}
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const fault = (reason: BotRequestError["reason"]) => new BotRequestError({ reason });
const isBotError = Schema.is(BotRequestError);
const decodeContext = Schema.decodeEffect(Store.botContextJson);
const decodeAttachments = Schema.decodeEffect(Store.attachmentsJson);
export const toBotError = (e: unknown) => (isBotError(e) ? e : fault("unavailable"));
const make = Effect.gen(function* () {
  const store = yield* Store.BotStore;
  const importGrok = yield* BotImport.make;
  const searchMemory = yield* MemorySearch.make;
  const feedback = yield* Feedback.make;
  yield* feedback.importSuggestions();
  const apps = yield* BotConnectedApps.make;
  const known = yield* store.sql<{ id: string }>`SELECT id FROM bots`;
  yield* Effect.forEach(
    known,
    ({ id }) =>
      store.workspace
        .ensure(id)
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not prepare bot workspace", { id, cause }),
          ),
        ),
    { discard: true },
  ).pipe(Effect.forkScoped);
  const prepareFiles = yield* BotAttachments.make;
  const removal = yield* Removal.make;
  yield* removal
    .recover()
    .pipe(Effect.catchCause((cause) => Effect.logError("Could not resume bot removal", cause)));
  const gitHub = yield* BotGitHub.BotGitHub;
  const sql = store.sql;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projects = yield* Projects.ProjectService;
  const git = yield* Git.GitVcsDriver;
  const providers = yield* Providers.ProviderRegistry;
  const settings = yield* Settings.ServerSettingsService;
  const folders = yield* Folders.ManagedProjectFolders;
  const dispatchLock = yield* Semaphore.make(1);
  const homes = yield* KeyedLock.make<string>();

  const selection = Effect.fn("BotService.selection")(function* (
    projectId: ProjectId,
    override: ModelSelection | null,
    cap: RuntimeMode,
  ) {
    const project = yield* projects.getById(projectId);
    if (Option.isNone(project)) return yield* fault("project");
    const defaults = resolveProjectSettings(
      yield* settings.getSettings,
      projectId,
      project.value,
    ).settings;
    const modelSelection =
      override ??
      resolveNewThreadModelSelection({
        defaultSelection: defaults.defaultModelSelection,
        fallbackSelection: defaults.fallbackModelSelection,
        providers: yield* providers.getProviders,
        settings: defaults,
        projectId,
        now: DateTime.toEpochMillis(yield* DateTime.now),
      }).selection;
    if (!modelSelection) return yield* fault("model");
    if (
      !(yield* threads.isProviderInstanceEnabledForProject({
        projectId,
        instanceId: modelSelection.instanceId,
      }))
    )
      return yield* fault("model");
    return {
      modelSelection,
      runtimeMode: isRuntimeModeAbove(cap, defaults.defaultRuntimeMode)
        ? defaults.defaultRuntimeMode
        : cap,
    };
  });
  const jobColumns = sql.literal(
    "i.id,i.bot_id,i.project_id,i.current_thread,i.title,i.state,i.instruction,i.completion,i.isolated,a.phase,a.snapshot,i.attachments",
  );
  const jobs = sql.literal("bot_items i JOIN bot_attempts a ON a.thread_id=i.current_thread");
  const maintenance = yield* MemoryMaintenance.make(
    Effect.fn("BotService.memoryModel")(function* (bot, projectId) {
      const homeProject =
        !projectId && bot.homeThreadId
          ? (yield* threads.getThreadShell(bot.homeThreadId))?.projectId
          : null;
      const project = projectId ?? homeProject;
      if (project)
        return (yield* selection(project, bot.modelSelection, bot.runtimeMode)).modelSelection;
      const defaults = yield* settings.getSettings;
      const choice =
        bot.modelSelection ??
        resolveNewThreadModelSelection({
          defaultSelection: defaults.defaultModelSelection,
          fallbackSelection: defaults.fallbackModelSelection,
          providers: yield* providers.getProviders,
          settings: defaults,
          now: DateTime.toEpochMillis(yield* DateTime.now),
        }).selection;
      if (!choice) return yield* fault("model");
      return choice;
    }),
  );
  const acceptedAttempt = Effect.fn("BotService.acceptedAttempt")(function* (threadId: ThreadId) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`UPDATE bot_attempts SET phase='running' WHERE thread_id=${threadId} AND phase='launching'`;
        yield* sql`UPDATE bot_items SET state='running',updated_at=${yield* now},revision=revision+1 WHERE current_thread=${threadId} AND state='queued' AND EXISTS(SELECT 1 FROM bot_attempts WHERE thread_id=${threadId} AND phase='running')`;
      }),
    );
  });
  const awaitingChildren = new Set<ThreadId>();
  const finishStop = Effect.fn("BotService.finishStop")(function* (threadId: ThreadId) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`UPDATE bot_attempts SET phase='finished' WHERE thread_id=${threadId} AND phase='stopping'`;
        yield* sql`UPDATE bot_items SET state='cancelled',revision=revision+1,updated_at=${yield* now} WHERE current_thread=${threadId} AND state='stopping'`;
      }),
    );
    awaitingChildren.delete(threadId);
    yield* store.changed;
  });
  const refresh = Effect.fn("BotService.refresh")(function* (threadId: ThreadId) {
    const [job] =
      yield* sql<Job>`SELECT ${jobColumns} FROM ${jobs} WHERE i.current_thread=${threadId} AND a.phase IN ('running','stopping')`;
    if (!job) return;
    const shell = yield* threads.getThreadShell(threadId);
    if (!shell || shell.deletedAt !== null) {
      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`UPDATE bot_attempts SET phase='unstarted' WHERE thread_id=${threadId} AND phase='running'`;
          yield* sql`UPDATE bot_items SET state='needs_you',detail='thread_missing',revision=revision+1,updated_at=${yield* now} WHERE current_thread=${threadId} AND state IN ('queued','running','needs_you')`;
        }),
      );
      yield* store.changed;
      return;
    }
    const records = yield* threads.getThreadRecords(threadId, [
      "runs",
      "runtimeRequests",
      "subagents",
    ]);
    const run = records.runs.at(-1);
    if (!run) return;
    if (job.phase === "stopping") {
      if (["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(run.status))
        yield* finishStop(threadId);
      return;
    }
    const pending = records.runtimeRequests.some((r) => r.status === "pending");
    const child = records.subagents.some(
      (s) => s.status === "running" || s.status === "pending" || s.status === "waiting",
    );
    let state: BotWorkState = "running",
      detail = "",
      result = "",
      finish = false;
    if (pending) {
      state = "needs_you";
      detail = "thread_request";
    } else if (run.status === "completed" && !child) {
      const settled = yield* threads.waitForThread({
        threadId,
        projectId: job.project_id,
        runId: run.id,
        timeoutMs: 0,
        untilDelegatedWorkSettled: true,
      });
      if (settled.timedOut) {
        awaitingChildren.add(threadId);
        return;
      }
      awaitingChildren.delete(threadId);
      const output = yield* threads.getThreadRecords(threadId, [
        "messages",
        "turnItems",
        "providerTurns",
      ]);
      result = subagentResultForRun(output, settled.resultRun ?? run).text.slice(0, 32_000);
      const [report] = yield* sql<{
        state: "ready" | "waiting" | "ask";
        summary: string;
        reason: string;
      }>`SELECT state,summary,reason FROM bot_work_reports WHERE thread_id=${threadId} ORDER BY rowid DESC LIMIT 1`;
      if (report?.summary) result = report.summary;
      state =
        report?.state === "waiting"
          ? "waiting"
          : report?.state === "ask" || job.completion
            ? "needs_you"
            : "done";
      detail = report?.reason || (job.completion ? "completion_requested" : "");
      finish = true;
    } else if (["failed", "cancelled", "interrupted", "rolled_back"].includes(run.status)) {
      state = "needs_you";
      detail = run.status;
      finish = true;
    }
    const at = yield* now;
    const didChange = yield* sql.withTransaction(
      Effect.gen(function* () {
        const rows =
          yield* sql`UPDATE bot_items SET state=${state},detail=${detail},result=${result},updated_at=${at},revision=revision+1
        WHERE current_thread=${threadId} AND state IN ('running','needs_you') AND EXISTS (SELECT 1 FROM bot_attempts WHERE thread_id=${threadId} AND phase='running')
        AND (state<>${state} OR detail<>${detail} OR result<>${result}) RETURNING id`;
        if (finish && result && rows.length)
          yield* sql`UPDATE bot_github_reviews SET draft=${result},draft_revision=draft_revision+1 WHERE item_id=${job.id} AND draft='' AND closed=0 AND publish_state='draft'`;
        if (finish)
          yield* sql`UPDATE bot_attempts SET phase='finished' WHERE thread_id=${threadId} AND phase='running'`;
        return rows.length > 0 || finish;
      }),
    );
    if (didChange && state === "done") yield* store.flushJournal(job.id);
    if (didChange) yield* store.changed;
  });
  const accept = Effect.fn("BotService.accept")(function* (j: Job) {
    const b = yield* store.profile(j.bot_id);
    if (b.lifecycle !== "active" || !(yield* store.enabled)) return;
    if (!b.projectIds.includes(j.project_id)) return yield* fault("project");
    const snapshot = yield* decodeContext(j.snapshot);
    const mode = isRuntimeModeAbove(snapshot.runtimeMode, b.runtimeMode)
      ? b.runtimeMode
      : snapshot.runtimeMode;
    const config = yield* selection(j.project_id, snapshot.modelSelection, mode);
    if (snapshot.skills?.length) {
      const project = yield* projects.getById(j.project_id);
      if (Option.isNone(project)) return yield* fault("project");
      const cwd = project.value.workspaceRoot;
      const catalog = yield* providers.refreshWorkspaceSnapshot({
        instanceId: config.modelSelection.instanceId,
        cwd,
      });
      const provider = catalog.find((p) => p.instanceId === config.modelSelection.instanceId);
      const skills =
        provider?.workspaceSnapshots?.find((s) => s.cwd === cwd)?.skills ?? provider?.skills ?? [];
      if (snapshot.skills.some((name) => !skills.some((s) => s.enabled && s.name === name)))
        return yield* fault("skill");
    }
    const [pr] = yield* sql<{
      number: number;
      head_sha: string;
      base_sha: string;
      closed: number;
      repository: string | null;
      enabled: number | null;
    }>`SELECT r.number,r.head_sha,r.base_sha,r.closed,r.repository,CASE WHEN r.binding_id IS NULL THEN 1 ELSE b.enabled END AS enabled FROM bot_github_reviews r LEFT JOIN bot_github_bindings b ON r.binding_id=b.id WHERE r.item_id=${j.id}`;
    if (pr) {
      const project = yield* projects.getById(j.project_id);
      const remote = Option.isSome(project) && project.value.repositoryIdentity?.locator.remoteUrl;
      const parsed = remote ? parseGitRemoteRepository(remote) : null;
      if (
        !pr.enabled ||
        pr.closed ||
        Option.isNone(project) ||
        !parsed ||
        parsed.host !== "github.com" ||
        parsed.path !== pr.repository?.toLowerCase()
      )
        return yield* fault("project");
      const fetched = yield* git.fetchRefCommit({
        cwd: project.value.workspaceRoot,
        ref: "refs/pull/" + pr.number + "/head",
      });
      if (fetched.commitSha !== pr.head_sha) return yield* fault("state");
    }
    const attachments = yield* prepareFiles(j.id, yield* decodeAttachments(j.attachments));
    yield* ThreadMessageIntake.launchThread({
      commandId: CommandId.make(j.current_thread),
      threadId: j.current_thread,
      projectId: j.project_id,
      title: j.title,
      titleRenamed: true,
      ...config,
      interactionMode: "default",
      workspaceStrategy: pr
        ? { type: "worktree", baseRef: pr.head_sha, strictBase: true }
        : j.isolated
          ? { type: "worktree", baseRef: "HEAD" }
          : { type: "root" },
      initialMessage: {
        messageId: MessageId.make(j.current_thread),
        text: [j.instruction, j.completion].filter(Boolean).join("\n\n"),
        attachments,
      },
      createdBy: "user",
      creationSource: "server",
    }).pipe(Effect.provideService(ThreadLaunch.ThreadLaunchService, launches));
    yield* acceptedAttempt(j.current_thread);
    if (pr && pr.repository)
      yield* threads.dispatch({
        type: "thread.pull-request.link",
        commandId: CommandId.make("bot-pr:" + j.current_thread),
        threadId: j.current_thread,
        host: "github.com",
        repository: pr.repository,
        number: pr.number,
        url: "https://github.com/" + pr.repository + "/pull/" + pr.number,
        source: "manual",
      });
    yield* store.changed;
    yield* refresh(j.current_thread);
  });
  const start = Effect.fn("BotService.start")(function* (j: Job) {
    const claimed =
      yield* sql`UPDATE bot_attempts SET phase='launching' WHERE thread_id=${j.current_thread} AND phase IN ('queued','launching') RETURNING thread_id`;
    if (!claimed.length) return;
    yield* accept(j).pipe(
      Effect.catch((e) =>
        Effect.gen(function* () {
          if (yield* threads.hasReceipt(CommandId.make(j.current_thread))) {
            yield* acceptedAttempt(j.current_thread);
            yield* refresh(j.current_thread);
          } else {
            yield* sql.withTransaction(
              Effect.gen(function* () {
                yield* sql`UPDATE bot_attempts SET phase='unstarted' WHERE thread_id=${j.current_thread} AND phase='launching'`;
                yield* sql`UPDATE bot_items SET state='needs_you',detail=${isBotError(e) ? e.reason : "launch_failed"},revision=revision+1,updated_at=${yield* now}
            WHERE current_thread=${j.current_thread} AND state='queued'`;
              }),
            );
          }
          yield* store.changed;
        }),
      ),
    );
  });
  const drain = Effect.fn("BotService.drain")(function* () {
    yield* store.flushJournal();
    const stops = yield* sql<{
      thread_id: ThreadId;
      project_id: ProjectId;
    }>`SELECT a.thread_id,i.project_id FROM bot_attempts a JOIN bot_items i ON i.id=a.item_id WHERE a.phase='stopping'`;
    for (const s of stops) {
      if (yield* threads.hasReceipt(CommandId.make(s.thread_id))) {
        const stop = yield* threads.interruptThread({
          threadId: s.thread_id,
          projectId: s.project_id,
          commandId: CommandId.make("stop:" + s.thread_id),
        });
        if (stop.type === "interrupt_requested") {
          yield* refresh(s.thread_id);
          continue;
        }
      }
      yield* finishStop(s.thread_id);
    }
    if (!(yield* store.enabled)) return;
    const ready =
      yield* sql<Job>`SELECT ${jobColumns} FROM ${jobs} JOIN bots b ON b.id=i.bot_id WHERE i.state='queued' AND b.lifecycle='active'
      AND a.phase IN ('queued','launching') AND (SELECT count(*) FROM bot_items other JOIN bot_attempts active ON active.thread_id=other.current_thread WHERE other.bot_id=i.bot_id AND active.phase IN ('running','text_reviewing')) < b.max_active
      AND i.id=(SELECT first.id FROM bot_items first WHERE first.bot_id=i.bot_id AND first.state='queued' ORDER BY first.created_at,first.id LIMIT 1)`;
    yield* Effect.forEach(ready, start, { discard: true });
  });
  const deliverFollowups = Effect.fn("BotService.deliverFollowups")(function* () {
    if (!(yield* store.enabled)) return;
    const ready = yield* sql<{
      id: string;
      body: string;
      files: string;
      thread_id: ThreadId;
      project_id: ProjectId;
      bot_id: string;
      ceiling: RuntimeMode | null;
      item_id: string;
    }>`SELECT f.id,f.item_id,f.body,f.files,f.thread_id,i.project_id,i.bot_id,f.ceiling
      FROM bot_followups f JOIN bot_items i ON i.id=f.item_id AND i.current_thread=f.thread_id JOIN bot_attempts a ON a.thread_id=f.thread_id JOIN bots b ON b.id=i.bot_id
      WHERE f.phase IN ('queued','delivering') AND a.phase IN ('running','finished') AND b.lifecycle='active' AND i.state NOT IN ('stopping','cancelled')
      AND (a.phase='running' OR (SELECT count(*) FROM bot_attempts other JOIN bot_items work ON work.current_thread=other.thread_id WHERE work.bot_id=i.bot_id AND other.phase IN ('running','text_reviewing'))<b.max_active)
      ORDER BY f.created_at,f.id LIMIT 32`;
    for (const entry of ready) {
      const send = Effect.gen(function* () {
        const current = yield* store.profile(entry.bot_id);
        if (!current.projectIds.includes(entry.project_id)) return yield* fault("project");
        const shell = yield* threads.getThreadShell(entry.thread_id);
        if (
          !shell ||
          shell.deletedAt !== null ||
          isRuntimeModeAbove(shell.runtimeMode, current.runtimeMode) ||
          (entry.ceiling && isRuntimeModeAbove(shell.runtimeMode, entry.ceiling))
        )
          return yield* fault("state");
        const commandId = CommandId.make("bot-followup:" + entry.id);
        const claimed =
          yield* sql`UPDATE bot_followups SET phase='delivering' WHERE id=${entry.id} AND phase IN ('queued','delivering') AND EXISTS
          (SELECT 1 FROM bot_items i JOIN bots b ON b.id=i.bot_id WHERE i.current_thread=${entry.thread_id} AND b.lifecycle='active' AND i.state NOT IN ('cancelled','stopping')) RETURNING id`;
        if (!claimed.length) return;
        yield* ThreadMessageIntake.sendToThread({
          projectId: entry.project_id,
          threadId: entry.thread_id,
          commandId,
          messageId: MessageId.make("bot-followup:" + entry.id),
          text: entry.body,
          attachments: yield* prepareFiles(entry.item_id, yield* decodeAttachments(entry.files)),
          mode: "queue",
          createdBy: "user",
          creationSource: "server",
        }).pipe(Effect.provideService(ThreadManagement.ThreadManagementService, threads));
        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`UPDATE bot_followups SET phase='sent' WHERE id=${entry.id} AND phase='delivering'`;
            yield* sql`UPDATE bot_attempts SET phase='running' WHERE thread_id=${entry.thread_id} AND phase IN ('running','finished')`;
            yield* sql`UPDATE bot_items SET state='running',detail='',result='',revision=revision+1,updated_at=${yield* now} WHERE current_thread=${entry.thread_id} AND state NOT IN ('cancelled','stopping')`;
          }),
        );
        yield* refresh(entry.thread_id);
      });
      yield* send.pipe(
        Effect.catch(() =>
          sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`UPDATE bot_followups SET phase='held' WHERE id=${entry.id} AND phase IN ('queued','delivering')`;
              yield* sql`UPDATE bot_items SET state='needs_you',detail='followup_failed',revision=revision+1 WHERE current_thread=${entry.thread_id} AND state NOT IN ('cancelled','stopping')`;
            }),
          ),
        ),
      );
    }
    if (ready.length) yield* store.changed;
  });
  const openChat = Effect.fn("BotService.openChat")(
    function* ({ botId, requestId }: { botId: string; requestId?: string }) {
      const b = yield* store.profile(botId);
      yield* store.requireEnabled;
      const [chat] = requestId
        ? yield* sql<{
            thread_id: ThreadId;
          }>`SELECT thread_id FROM bot_chats WHERE bot_id=${botId} AND request_id=${requestId}`
        : [];
      const old = requestId ? (chat?.thread_id ?? null) : b.homeThreadId;
      const previous = old ? yield* threads.getThreadShell(old) : null;
      const workspace = yield* store.workspace.ensure(botId);
      if (
        old &&
        previous &&
        previous.deletedAt === null &&
        (requestId || previous.worktreePath === workspace.root || b.lifecycle !== "active")
      )
        return old;
      if (b.lifecycle !== "active") return yield* fault("paused");
      const { projectId } = yield* folders.ensureScratchProject;
      const config = yield* selection(projectId, b.modelSelection, b.runtimeMode);
      let threadId = old;
      if (requestId) {
        if (previous?.deletedAt) return yield* fault("not_found");
        if (!threadId) {
          threadId = ThreadId.make("bot-home:" + (yield* randomUuidV4));
          yield* sql`INSERT INTO bot_chats(thread_id,bot_id,request_id) VALUES(${threadId},${botId},${requestId})`;
        }
      } else if (
        !threadId ||
        (previous && previous.worktreePath !== workspace.root) ||
        previous?.deletedAt ||
        (yield* threads.hasReceipt(CommandId.make(threadId)))
      ) {
        const candidate = ThreadId.make("bot-home:" + (yield* randomUuidV4));
        yield* sql.withTransaction(
          Effect.gen(function* () {
            const rows =
              yield* sql`UPDATE bots SET home_thread_id=${candidate},last_used_at=${yield* now} WHERE id=${botId} AND home_thread_id IS ${old} AND lifecycle='active' RETURNING id`;
            if (rows.length && old && previous?.deletedAt === null)
              yield* sql`INSERT OR IGNORE INTO bot_previous_homes(thread_id,bot_id) VALUES(${old},${botId})`;
          }),
        );
        threadId = (yield* store.profile(botId)).homeThreadId;
      }
      if (!threadId) return yield* fault("paused");
      yield* launches.launch({
        commandId: CommandId.make(threadId),
        threadId,
        projectId,
        title: requestId ? "New chat" : b.name,
        titleRenamed: !requestId,
        ...config,
        interactionMode: "default",
        workspaceStrategy: { type: "existing_worktree", worktreePath: workspace.root },
        createdBy: "user",
        creationSource: "server",
      });
      yield* sql`UPDATE bots SET last_used_at=${yield* now} WHERE id=${botId}`;
      yield* store.changed;
      return threadId;
    },
    (effect, input) => homes.withLock(input.botId, effect),
  );
  const sessionMetadata = (type: string) =>
    type === "thread.metadata-updated" ||
    type === "thread.archived" ||
    type === "thread.unarchived";
  const watch = threads.streamDomainEvents.pipe(
    Stream.filter(
      (e) =>
        isBotExecutionThread(e.threadId) &&
        (sessionMetadata(e.type) ||
          e.type === "run.updated" ||
          e.type === "thread.deleted" ||
          (e.threadId.startsWith("bot-work:") &&
            ((e.type === "provider-thread.updated" && awaitingChildren.has(e.threadId)) ||
              e.type === "subagent.updated" ||
              e.type === "runtime-request.updated"))),
    ),
    Stream.runForEach((e) => {
      const update =
        e.threadId.startsWith("bot-home:") || sessionMetadata(e.type)
          ? store.changed
          : e.type === "thread.deleted"
            ? refresh(e.threadId).pipe(Effect.andThen(store.changed))
            : refresh(e.threadId);
      return update.pipe(
        Effect.catchCause((cause) => Effect.logError("Bot thread reconciliation failed", cause)),
      );
    }),
  );
  yield* Effect.forkScoped(watch);
  yield* Effect.forkScoped(
    settings.streamChanges.pipe(
      Stream.map((s) => s.botsEnabled),
      Stream.changes,
      Stream.runForEach(() => store.changed),
    ),
  );
  const recovering = yield* sql<{
    thread_id: ThreadId;
    phase: string;
  }>`SELECT thread_id,phase FROM bot_attempts WHERE phase IN ('launching','running')`;
  for (const attempt of recovering) {
    if (
      attempt.phase === "launching" &&
      (yield* threads.hasReceipt(CommandId.make(attempt.thread_id)))
    )
      yield* acceptedAttempt(attempt.thread_id);
    yield* refresh(attempt.thread_id);
  }
  yield* Effect.forkScoped(
    Effect.forever(
      Queue.take(store.wake).pipe(
        Effect.andThen(dispatchLock.withPermit(drain().pipe(Effect.andThen(deliverFollowups())))),
        Effect.catchCause((cause) => Effect.logError("Bot dispatch failed", cause)),
      ),
    ),
  );
  yield* Queue.offer(store.wake, undefined);
  const schedule = Effect.fn("BotService.schedule")(function* (
    input: typeof BotScheduleInput.Type,
  ) {
    const b = yield* store.profile(input.botId);
    if (b.lifecycle !== "active") return yield* fault("paused");
    if (!b.projectIds.includes(input.projectId)) return yield* fault("project");
    const config = yield* selection(input.projectId, b.modelSelection, b.runtimeMode);
    yield* store.requireEnabled;
    const scheduler = yield* Schedules.ScheduledTaskService;
    const result = yield* scheduler.upsert({
      commandId: CommandId.make("bot-schedule:" + input.botId + ":" + input.requestId),
      title: input.prompt.slice(0, 100),
      prompt: input.prompt,
      enabled: true,
      projectId: input.projectId,
      botId: input.botId,
      threadMode: "new_thread",
      schedule: { type: "fixed_time", timeOfDay: input.timeOfDay },
      workspaceStrategy: { type: "root" },
      ...config,
      interactionMode: "default",
    });
    return result.task.id;
  });
  const submit = Effect.fn("BotService.submit")(function* (
    input: BotSubmitInput,
    origin?: { external: boolean; ceiling: RuntimeMode; handoff?: boolean },
  ) {
    if (input.sourceThreadId !== undefined) {
      const source = yield* threads.getThreadShell(input.sourceThreadId);
      if (
        !source ||
        source.deletedAt !== null ||
        (source.projectId !== input.projectId &&
          (origin?.handoff
            ? !(yield* store.homeOwner(source.id))
            : (yield* store.homeOwner(source.id)) !== input.botId))
      )
        return yield* fault("project");
    }
    yield* AttachmentClaims.validateAttachmentLimits(input.attachments ?? []);
    const ref = BotGitHub.parseBotPullRequest(input.instruction);
    if (ref === "ambiguous") return yield* fault("project");
    const item =
      ref && !origin?.external
        ? yield* gitHub.manualSubmit(input, ref, origin)
        : yield* store.submit(input, origin);
    if (input.attachments?.length) yield* prepareFiles(item.id, input.attachments);
    return item;
  });
  return {
    ...store,
    ...feedback,
    maintenance,
    searchMemory,
    importGrok,
    apps,
    removalPlan: removal.removalPlan,
    remove: removal.remove,
    submit,
    handoff: (input: BotSubmitInput, ceiling: RuntimeMode) =>
      submit(input, { external: false, ceiling, handoff: true }),
    home: (botId: string) => openChat({ botId }),
    createChat: (input: typeof BotChatCreate.Type) => openChat(input),
    schedule,
  };
});
export class BotService extends Context.Service<BotService, Effect.Success<typeof make>>()(
  "bottega/bots/BotService",
) {}
export const layer = Layer.effect(BotService, make);

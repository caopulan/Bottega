import {
  CodexSettings,
  type ContextKind,
  type ContextExplorerInput,
  type ContextExplorerResult,
  type ContextTurn,
  type ThreadId,
  type RunId,
  OrchestrationV2GetThreadProjectionError,
  type OrchestrationV2TurnItem,
} from "@renaissancemind/contracts";
import { composerContextPartsForProvider } from "@renaissancemind/shared/composerContextReferences";
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as NodeSqliteClient from "@renaissancemind/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Cache from "effect/Cache";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Digest from "effect/crypto/Digest";
import * as ServerConfig from "../config.ts";
import * as Settings from "../serverSettings.ts";
import { resolveCodexHomeLayout } from "../provider/Drivers/CodexHomeLayout.ts";
import { readCodexContextTrace, type CodexTraceTarget } from "../provider/CodexContextTrace.ts";
import { resolveAntigravityInstanceDirectories } from "../provider/antigravityAuthSupport.ts";
import { readAntigravityContextTrace } from "../provider/acp/AntigravityContextTrace.ts";
import { ORCHESTRATION_V2_WORKSPACE_PREPARATION_INPUT } from "@renaissancemind/contracts";
import * as Threads from "./ThreadManagementService.ts";
import { contextSourceItemTypes } from "./contextSources.ts";
import {
  contextTimeline,
  traceEntry,
  type TraceBlock,
  type TurnTrace,
} from "./contextTraceData.ts";

export class ContextExplorer extends Context.Service<
  ContextExplorer,
  {
    readonly read: (
      input: ContextExplorerInput,
    ) => Effect.Effect<ContextExplorerResult, OrchestrationV2GetThreadProjectionError>;
  }
>()("bottega/orchestration-v2/ContextExplorer") {}

const savedValue = (value: unknown) =>
  typeof value === "string" ? value : value == null ? "" : JSON.stringify(value, null, 2);
function savedBlocks(item: OrchestrationV2TurnItem): TraceBlock[] {
  const row = (
    kind: TraceBlock["kind"],
    text: string | null,
    phase: TraceBlock["phase"],
    title = "",
  ): TraceBlock => ({
    key: item.id + "/" + kind,
    kind,
    source: "saved",
    ...(kind === "result" && (item.type === "dynamic_tool" || item.type === "command_execution")
      ? { callKey: item.id + "/call" }
      : {}),
    title,
    text,
    phase,
    step: 1,
  });
  switch (item.type) {
    case "user_message": {
      const { body, envelope, references } = composerContextPartsForProvider({
        text: item.text,
        records: item.context?.records ?? [],
      });
      return [
        row("user", body, "input"),
        ...(references ? [row("reference", envelope, "input")] : []),
        ...item.attachments.map((a, i) => ({
          ...row("attachment", null, "input", a.name),
          key: item.id + "/attachment/" + i,
        })),
      ];
    }
    case "assistant_message":
      return [row("assistant", item.text, "response", item.phase)];
    case "command_execution":
      return item.input === ORCHESTRATION_V2_WORKSPACE_PREPARATION_INPUT &&
        item.nativeItemRef === null &&
        item.providerTurnId === null
        ? []
        : [
            row("call", item.input, "response"),
            ...(item.output === undefined ? [] : [row("result", item.output, "input")]),
          ];
    case "dynamic_tool":
      return [
        row("call", savedValue(item.input), "response", item.toolName ?? ""),
        ...(item.output === undefined
          ? []
          : [row("result", savedValue(item.output), "input", item.toolName ?? "")]),
      ];
    case "reasoning":
      return [row("reasoning", null, "response")];
    case "compaction":
      return [row("compaction", item.summary ?? null, "event")];
    case "file_change":
      return [
        row(
          "result",
          item.diffStr ??
            [item.oldStr, item.newStr, savedValue(item.changes)].filter(Boolean).join("\n"),
          "input",
          item.fileName,
        ),
      ];
    case "file_search":
    case "web_search":
      return [
        row(
          "call",
          item.type === "file_search" ? (item.pattern ?? "") : (item.patterns?.join("\n") ?? ""),
          "response",
          item.type,
        ),
        ...(item.results ? [row("result", savedValue(item.results), "input")] : []),
      ];
    case "proposed_plan":
      return [row("assistant", item.markdown, "response")];
    case "todo_list":
      return [row("assistant", item.steps.map((s) => s.text).join("\n"), "response")];
    default:
      return [];
  }
}

class TraceKey extends Data.Class<{ threadId: ThreadId; runId: RunId; version: string }> {}
class NativeTraceReadError extends Schema.TaggedError<NativeTraceReadError>()(
  "NativeTraceReadError",
  { cause: Schema.Defect() },
) {}
const optionalNativeRead = <A>(read: () => Promise<A | null>) =>
  Effect.tryPromise({ try: read, catch: (cause) => new NativeTraceReadError({ cause }) }).pipe(
    Effect.catch((error) =>
      Effect.logDebug("Native context history unavailable", error).pipe(Effect.as(null)),
    ),
  );
const decodeCodexSettings = Schema.decodeUnknownOption(CodexSettings);

export const layer = Layer.effect(
  ContextExplorer,
  Effect.gen(function* () {
    const threads = yield* Threads.ThreadManagementService,
      sql = yield* SqlClient.SqlClient;
    const settings = yield* Settings.ServerSettingsService,
      env = yield* HostProcess.Environment;
    const path = yield* Path.Path,
      digest = yield* Digest.Digest,
      { stateDir } = yield* ServerConfig.ServerConfig;
    const knownCodexTurns = Effect.fn("ContextExplorer.knownCodexTurns")(function* (
      owner: ThreadId,
      providerThreadId: string,
      ordinal: number,
    ) {
      const prior = yield* sql<{ id: string }>`
              SELECT json_extract(t.payload_json,'$.nativeTurnRef.nativeId') AS id
              FROM orchestration_v2_projection_provider_turns t
              JOIN orchestration_v2_projection_run_attempts a ON a.attempt_id=t.run_attempt_id
              JOIN orchestration_v2_projection_runs r ON r.run_id=a.run_id
              WHERE t.thread_id=${owner} AND r.thread_id=t.thread_id AND r.ordinal<=${ordinal}
                AND r.provider_thread_id=${providerThreadId} AND r.status!='rolled_back'
                AND json_extract(r.payload_json,'$.activeAttemptId')=a.attempt_id
                AND t.node_id=a.root_node_id AND json_extract(t.payload_json,'$.promptDropped') IS NOT 1`.pipe(
        NodeSqliteClient.readOnly,
      );
      return new Set(prior.map((t) => t.id));
    });
    const loadTrace = Effect.fn("ContextExplorer.loadTurn")(function* (input: TraceKey) {
      const { runs, thread: appThread } = yield* threads.getThreadRecords(
        input.threadId,
        ["runs"],
        {
          runIds: [input.runId],
        },
      );
      const run = runs[0];
      const trace: TurnTrace = { blocks: [], reports: [], partial: false };
      if (!run || run.status === "rolled_back" || appThread.deletedAt !== null)
        return yield* new OrchestrationV2GetThreadProjectionError({
          threadId: input.threadId,
          message: "Turn unavailable",
        });
      const records = yield* threads.getThreadRecords(
        input.threadId,
        ["attempts", "providerTurns", "providerThreads"],
        {
          attemptIds: run.activeAttemptId ? [run.activeAttemptId] : [],
          providerTurnAttemptIds: run.activeAttemptId ? [run.activeAttemptId] : [],
          providerThreadIds: run.providerThreadId ? [run.providerThreadId] : [],
        },
      );
      const attempt = records.attempts[0],
        thread = records.providerThreads[0];
      const turn = records.providerTurns.find(
        (t) => t.nodeId === attempt?.rootNodeId && !t.promptDropped,
      );
      const sessionId = turn?.nativeThreadRef?.nativeId ?? attempt?.nativeThreadId;
      const nativeTurn = turn?.nativeTurnRef?.nativeId;
      if (thread?.driver === "codex" && sessionId && nativeTurn) {
        const instance = (yield* settings.getSettings).providerInstances[run.providerInstanceId];
        const config = Option.getOrUndefined(decodeCodexSettings(instance?.config ?? {}));
        if (config) {
          const override =
            instance?.environment?.find((e) => e.name === "CODEX_HOME")?.value ?? env.CODEX_HOME;
          const layout = yield* resolveCodexHomeLayout(
            !config.homePath.trim() && !config.shadowHomePath.trim() && typeof override === "string"
              ? { ...config, homePath: override }
              : config,
          ).pipe(Effect.provideService(Path.Path, path));
          const knownTurns = yield* knownCodexTurns(input.threadId, thread.id, run.ordinal);
          let parent: CodexTraceTarget | undefined;
          const source = appThread.forkedFrom;
          if (source?.type === "run") {
            const parentRun = (yield* threads.getThreadRecords(source.threadId, ["runs"], {
              runIds: [source.runId],
            })).runs[0];
            if (
              parentRun?.activeAttemptId &&
              parentRun.providerThreadId &&
              parentRun.providerInstanceId === run.providerInstanceId &&
              parentRun.status !== "rolled_back"
            ) {
              const original = yield* threads.getThreadRecords(
                source.threadId,
                ["attempts", "providerTurns"],
                {
                  attemptIds: [parentRun.activeAttemptId],
                  providerTurnAttemptIds: [parentRun.activeAttemptId],
                },
              );
              const rootTurn = original.providerTurns.find(
                (t) => t.nodeId === parentRun.rootNodeId && !t.promptDropped,
              );
              const id =
                original.attempts[0]?.nativeThreadId ?? rootTurn?.nativeThreadRef?.nativeId;
              if (id && rootTurn?.nativeTurnRef?.nativeId)
                parent = {
                  nativeId: id,
                  turnId: rootTurn.nativeTurnRef.nativeId,
                  knownTurns: yield* knownCodexTurns(
                    source.threadId,
                    parentRun.providerThreadId,
                    parentRun.ordinal,
                  ),
                };
            }
          }
          const native = yield* optionalNativeRead(() =>
            readCodexContextTrace({
              home: layout.sharedHomePath,
              nativeId: sessionId,
              turnId: nativeTurn,
              knownTurns,
              parent,
            }),
          );
          if (native) return { trace: native, basis: "native" as const };
        }
      }
      const { turnItems } = yield* threads.getThreadRecords(input.threadId, ["turnItems"], {
        turnItemRunId: run.id,
        turnItemTypes: contextSourceItemTypes,
      });
      const handoffIds = turnItems.flatMap((item) =>
        item.type === "handoff" ? [item.contextHandoffId] : [],
      );
      if (run.contextHandoffId) handoffIds.push(run.contextHandoffId);
      const handoffs = handoffIds.length
        ? (yield* threads.getThreadRecords(input.threadId, ["contextHandoffs"], {
            contextHandoffIds: handoffIds,
          })).contextHandoffs
        : [];
      const imports: TraceBlock[] = [];
      const deliveredIds = new Set<string>();
      for (const h of handoffs) {
        if (
          h.toProviderThreadId !== thread?.id ||
          h.targetRunId !== run.id ||
          !h.delivery ||
          h.delivery.status === "pending" ||
          h.delivery.nativeThreadId !== sessionId
        )
          continue;
        const selected = new Set(h.delivery.itemIds);
        for (const m of h.history?.messages ?? []) {
          if (!selected.has(m.itemId) || deliveredIds.has(m.itemId)) continue;
          deliveredIds.add(m.itemId);
          imports.push({
            key: "handoff:" + m.itemId,
            kind: "handoff",
            source: "delivered",
            title: m.kind,
            text: m.text,
            step: 1,
            phase: "input",
          });
        }
      }
      const prompt = turnItems.find(
        (i) => i.type === "user_message" && i.messageId === run.userMessageId,
      );
      let runtimeNote: TraceBlock | undefined;
      if (thread?.driver === "antigravity" && sessionId && prompt?.type === "user_message") {
        const dirs = yield* resolveAntigravityInstanceDirectories(
          stateDir,
          run.providerInstanceId,
        ).pipe(
          Effect.provideService(Path.Path, path),
          Effect.provideService(Digest.Digest, digest),
        );
        const snapshot = yield* optionalNativeRead(() =>
          readAntigravityContextTrace(dirs.profile, sessionId, prompt.text),
        );
        if (snapshot) {
          trace.submittedPrompt = snapshot.userRequest;
          trace.blocks.push(...snapshot.blocks.filter((b) => b.key !== "agy:runtime"));
          runtimeNote = snapshot.blocks.find((b) => b.key === "agy:runtime");
        }
      }
      for (const block of imports) trace.blocks.push(block);
      for (const item of turnItems) {
        if (item.providerThreadId !== null && item.providerThreadId !== run.providerThreadId)
          continue;
        if (item.providerTurnId !== null && turn && item.providerTurnId !== turn.id) continue;
        trace.blocks.push(...savedBlocks(item));
        if (runtimeNote && item.id === prompt?.id) trace.blocks.push(runtimeNote);
      }
      return { trace, basis: "saved" as const };
    });
    const cache = yield* Cache.make({ capacity: 3, timeToLive: "15 seconds", lookup: loadTrace });
    const timelines = yield* Cache.make({
      capacity: 96,
      timeToLive: "2 minutes",
      lookup: (key: TraceKey) =>
        Cache.get(cache, key).pipe(Effect.map(({ trace }) => contextTimeline(trace))),
    });
    const read = Effect.fn("ContextExplorer.read")(function* (input: ContextExplorerInput) {
      yield* threads.ensureLegacyTranscript(input.threadId);
      if (input.view === "turns") {
        const pageSize = input.timeline ? 6 : 40;
        const rows = yield* sql<ContextTurn & { attempt: string | null; status: string }>`
        SELECT r.run_id AS id,r.ordinal, r.status, json_extract(r.payload_json,'$.activeAttemptId') AS attempt,
          json_extract(r.payload_json,'$.startedAt') AS startedAt, json_extract(r.payload_json,'$.completedAt') AS completedAt, json_extract(r.payload_json,'$.modelSelection.instanceId') AS instanceId,
          json_extract(r.payload_json,'$.modelSelection.model') AS model,
          (SELECT json_extract(t.payload_json,'$.tokenUsage.usedTokens') FROM orchestration_v2_projection_provider_turns t
           WHERE t.thread_id=r.thread_id AND json_extract(t.payload_json,'$.promptDropped') IS NOT 1 AND t.run_attempt_id=json_extract(r.payload_json,'$.activeAttemptId')
             AND t.node_id=json_extract(r.payload_json,'$.rootNodeId') AND json_type(t.payload_json,'$.tokenUsage.usedTokens')='integer'
           ORDER BY t.ordinal DESC LIMIT 1) AS usedTokens
        FROM orchestration_v2_projection_runs r JOIN orchestration_v2_projection_threads owner ON owner.thread_id=r.thread_id AND owner.deleted_at IS NULL WHERE r.thread_id=${input.threadId}
         AND r.ordinal<${input.before ?? Number.MAX_SAFE_INTEGER} AND r.status!='rolled_back'
        ORDER BY r.ordinal DESC LIMIT ${pageSize + 1}`.pipe(NodeSqliteClient.readOnly);
        const turns = yield* Effect.forEach(
          rows.slice(0, pageSize),
          ({ attempt, status, ...turn }, index) =>
            input.timeline
              ? Cache.get(
                  timelines,
                  new TraceKey({
                    threadId: input.threadId,
                    runId: turn.id,
                    version: [
                      attempt,
                      status,
                      index === 0 && !input.before ? input.revision : turn.id,
                    ].join("\n"),
                  }),
                ).pipe(Effect.map((timeline) => ({ ...turn, timeline })))
              : Effect.succeed(turn),
        );
        return { view: "turns" as const, turns, earlier: rows[pageSize] ?? null };
      }
      const { runs, thread: owner } = yield* threads.getThreadRecords(input.threadId, ["runs"], {
        runIds: [input.runId],
      });
      const run = runs[0];
      if (owner.deletedAt !== null || !run || run.status === "rolled_back")
        return yield* new OrchestrationV2GetThreadProjectionError({
          threadId: input.threadId,
          message: "Turn unavailable",
        });
      const { trace, basis } = yield* Cache.get(
        cache,
        new TraceKey({
          threadId: input.threadId,
          runId: input.runId,
          version: [run.activeAttemptId, run.status, input.revision].join("\n"),
        }),
      );
      if (input.view === "body") {
        const value =
          (input.key === "submitted-prompt"
            ? trace.submittedPrompt
            : trace.blocks.find((b) => b.key === input.key)?.text) ?? "";
        const end = Math.min(value.length, input.offset + 8192);
        const limit =
          end < value.length && /[\uD800-\uDBFF]/.test(value.charAt(end - 1)) ? end - 1 : end;
        return {
          view: "body" as const,
          text: value.slice(input.offset, limit),
          nextOffset: limit < value.length ? limit : null,
        };
      }
      const reports = trace.reports.slice(-256);
      const step = input.step ?? reports.at(-1)?.step ?? 1;
      const mode = input.mode ?? "activity";
      const cut =
        mode === "input"
          ? trace.blocks.findLastIndex((b) => b.kind === "compaction" && b.step < step)
          : -1;
      const entries = trace.blocks
        .slice(Math.max(0, cut))
        .filter((b) =>
          mode === "input"
            ? b.carried || b.step < step || (b.step === step && b.phase === "input")
            : !b.carried &&
              (input.step === undefined || reports.length === 0 || b.step === step) &&
              (mode !== "response" || b.phase === "response"),
        );
      const groups = new Map<
        ContextKind | "skill",
        { kind: ContextKind; skill?: boolean; count: number; estimatedTokens: number | null }
      >();
      const selectable = input.added
        ? entries.filter(
            (b) =>
              !b.carried &&
              (input.added === "turn" || (b.phase === "input" ? b.step : b.step + 1) === step),
          )
        : entries;
      const rows = selectable.map(traceEntry);
      for (const row of rows) {
        const key = row.skill ? "skill" : row.kind;
        const group = groups.get(key) ?? {
          kind: row.kind,
          ...(row.skill ? { skill: true } : {}),
          count: 0,
          estimatedTokens: null,
        };
        group.count++;
        if (row.estimatedTokens !== null)
          group.estimatedTokens = (group.estimatedTokens ?? 0) + row.estimatedTokens;
        groups.set(key, group);
      }
      const search = input.search?.trim().toLowerCase();
      const fullText = search ? new Map(trace.blocks.map((b) => [b.key, b.text])) : null;
      const filtered = rows.filter(
        (row) =>
          (input.skill === undefined || Boolean(row.skill) === input.skill) &&
          (!input.kind || row.kind === input.kind) &&
          (!input.kinds || input.kinds.includes(row.kind)) &&
          (!search ||
            row.title.toLowerCase().includes(search) ||
            fullText?.get(row.key)?.toLowerCase().includes(search) ||
            (row.callKey && fullText?.get(row.callKey)?.toLowerCase().includes(search))),
      );
      if (input.sort === "size")
        filtered.sort((a, b) => (b.estimatedTokens ?? -1) - (a.estimatedTokens ?? -1));
      if (input.sort === "name") filtered.sort((a, b) => a.title.localeCompare(b.title));
      if (input.sort === "recent") filtered.reverse();
      const offset = input.offset ?? 0,
        page = filtered.slice(offset, offset + 50);
      const current = trace.blocks.filter((b) => !b.carried && b.step === step);
      const briefEntry = (b: TraceBlock | undefined) => (b ? traceEntry(b) : null);
      return {
        view: "events" as const,
        brief: {
          user: briefEntry(trace.blocks.find((b) => !b.carried && b.kind === "user")),
          input: briefEntry(current.findLast((b) => b.phase === "input" && b.kind !== "user")),
          response: briefEntry(
            current.findLast((b) => b.phase === "response" && b.kind !== "reasoning") ??
              current.findLast((b) => b.phase === "response"),
          ),
        },
        basis,
        hasSubmittedPrompt: trace.submittedPrompt !== undefined,
        selectedStep: step,
        composition: [...groups.values()].sort(
          (a, b) => (b.estimatedTokens ?? -1) - (a.estimatedTokens ?? -1),
        ),
        entries: page,
        reports,
        partial: trace.partial || trace.reports.length > 256,
        nextOffset: offset + page.length < filtered.length ? offset + page.length : null,
      };
    });
    return ContextExplorer.of({
      read: Effect.fn("ContextExplorer.query")((input) =>
        read(input).pipe(
          Effect.mapError(
            (cause) =>
              new OrchestrationV2GetThreadProjectionError({
                threadId: input.threadId,
                message: "Could not read the context history",
                cause,
              }),
          ),
        ),
      ),
    });
  }),
);

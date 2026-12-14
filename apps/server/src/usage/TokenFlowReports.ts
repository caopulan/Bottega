import {
  TOKEN_FLOW_PAGE_SIZE,
  TokenFlowError,
  type TokenFlowReport,
  type TokenFlowReportInput,
  type TokenFlowRow,
} from "@renaissancemind/contracts";
import * as NodeSqliteClient from "@renaissancemind/shared/nodeSqliteClient";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as TokenFlowCli from "./TokenFlowCli.ts";

const encodeIds = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));
const Numeric = Schema.Union([Schema.Finite, Schema.NumberFromString]);
const amounts = {
  total_tokens: Numeric,
  cached_input_tokens: Numeric,
  output_tokens: Numeric,
  total_cost_usd: Numeric,
  unpriced_buckets: Numeric,
};
const Summary = Schema.Struct({
  totals: Schema.Struct(amounts),
  models: Schema.Array(Schema.Struct({ agent: Schema.String, model: Schema.String, ...amounts })),
  devices: Schema.Array(Schema.Struct({ device_name: Schema.String, ...amounts })),
});
const Trend = Schema.Struct({
  days: Schema.Array(
    Schema.Struct({ date: Schema.String, total_tokens: Numeric, total_cost_usd: Numeric }),
  ),
});
const Sessions = Schema.Struct({
  agent: Schema.Literal("codex"),
  scannedAt: Schema.String,
  skippedLogs: Schema.Number,
  sessions: Schema.Array(
    Schema.Struct({
      sessionId: Schema.NullOr(Schema.String),
      projectPath: Schema.NullOr(Schema.String),
      parentSessionId: Schema.optionalKey(Schema.NullOr(Schema.String)),
      title: Schema.NullOr(Schema.String),
      models: Schema.Array(Schema.String),
      lastUsedAt: Schema.String,
      totalTokens: Schema.Number,
      cachedInputTokens: Schema.Number,
      outputTokens: Schema.Number,
      costUsd: Schema.NullOr(Numeric),
      unpricedTokens: Schema.Number,
    }),
  ),
});

type Figures = Pick<TokenFlowRow, "tokens" | "cached" | "output" | "cost" | "unpriced">;
function figures(row: (typeof Summary.Type)["totals"]): Figures {
  return {
    tokens: row.total_tokens,
    cached: row.cached_input_tokens,
    output: row.output_tokens,
    cost: row.unpriced_buckets > 0 && row.total_cost_usd === 0 ? null : row.total_cost_usd,
    unpriced: row.unpriced_buckets > 0,
  };
}
function sum(rows: readonly Figures[]): Figures {
  let tokens = 0,
    cached = 0,
    output = 0,
    micro = 0,
    unpriced = false,
    priced = false;
  for (const row of rows) {
    tokens += row.tokens;
    cached += row.cached;
    output += row.output;
    unpriced ||= row.unpriced;
    if (row.cost !== null) {
      priced = true;
      micro += Math.round(row.cost * 1e6);
    }
  }
  return { tokens, cached, output, cost: priced || !rows.length ? micro / 1e6 : null, unpriced };
}
const byUsage = (a: Figures, b: Figures) => b.tokens - a.tokens || (b.cost ?? 0) - (a.cost ?? 0);
type Snapshot = Omit<TokenFlowReport, "count" | "stale"> & { projects?: readonly TokenFlowRow[] };
type Cached = { at: number; value: Snapshot };

function page(snapshot: Snapshot, input: TokenFlowReportInput, stale: boolean): TokenFlowReport {
  const { projects, ...report } = snapshot;
  const filtered = input.view === "sessions" && input.project !== undefined;
  const rows = filtered
    ? report.rows.filter((row) => row.project === input.project)
    : input.view === "projects"
      ? (projects ?? [])
      : report.rows;
  return {
    ...report,
    ...(filtered ? sum(rows) : {}),
    count: rows.length,
    stale,
    rows: rows.slice(input.offset, input.offset + TOKEN_FLOW_PAGE_SIZE),
  };
}

export class TokenFlowReports extends Context.Service<
  TokenFlowReports,
  {
    readonly read: (input: TokenFlowReportInput) => Effect.Effect<TokenFlowReport, TokenFlowError>;
    readonly clear: Effect.Effect<void>;
    readonly expire: Effect.Effect<void>;
  }
>()("bottega/usage/TokenFlowReports") {}

const make = Effect.gen(function* () {
  const cli = yield* TokenFlowCli.TokenFlowCli;
  const sql = yield* SqlClient.SqlClient;
  const path = yield* Path.Path;
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dateFormat = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const cache = new Map<string, Cached>();
  const lock = yield* Semaphore.make(1);
  let account: string | undefined;
  let generation = 0;
  const clear = Effect.sync(() => {
    generation++;
    cache.clear();
    account = undefined;
  });

  const expire = Effect.sync(() => {
    for (const cached of cache.values()) cached.at = Number.NEGATIVE_INFINITY;
  });

  const sessions = Effect.fn("TokenFlowReports.sessions")(function* (from: string, to: string) {
    const data = yield* cli
      .invoke("session-usage", { from, to, timeZone })
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Sessions)));
    const ids = data.sessions.flatMap((row) =>
      [row.sessionId, row.parentSessionId].filter((id) => typeof id === "string"),
    );
    const links = yield* sql<{ native_id: string; title: string; project_id: string | null }>`
      SELECT json_extract(p.payload_json, '$.nativeThreadRef.nativeId') AS native_id,
             MIN(t.title) AS title, MIN(t.project_id) AS project_id
      FROM orchestration_v2_projection_provider_threads AS p
      JOIN orchestration_v2_projection_threads AS t ON t.thread_id = p.thread_id
      WHERE p.driver = 'codex' AND t.deleted_at IS NULL
        AND json_extract(p.payload_json, '$.nativeThreadRef.nativeId') IN (SELECT value FROM json_each(${yield* encodeIds(ids)}))
      GROUP BY native_id HAVING COUNT(DISTINCT t.thread_id) = 1
    `.pipe(NodeSqliteClient.readOnly);
    const projects = yield* sql<{ project_id: string; title: string; workspace_root: string }>`
      SELECT project_id,title,workspace_root FROM projection_projects WHERE deleted_at IS NULL
    `.pipe(NodeSqliteClient.readOnly);
    const linked = new Map(links.map((row) => [row.native_id, row]));
    const byId = new Map(projects.map((row) => [row.project_id, row]));
    const byRoot = new Map(projects.map((row) => [path.normalize(row.workspace_root), row]));
    const groups = new Map<
      string,
      { name: string | null; detail: string | null; rows: TokenFlowRow[] }
    >();
    const rows: TokenFlowRow[] = [];
    for (const item of data.sessions) {
      const thread = item.sessionId ? linked.get(item.sessionId) : undefined;
      const cwd =
        item.projectPath && path.isAbsolute(item.projectPath)
          ? path.normalize(item.projectPath)
          : null;
      let project = thread?.project_id ? byId.get(thread.project_id) : undefined;
      // A native thread binding survives worktree moves. Otherwise use the closest workspace ancestor.
      for (let dir = thread ? null : cwd; dir && !project;) {
        project = byRoot.get(dir);
        const parent = path.dirname(dir);
        dir = parent === dir ? null : parent;
      }
      // A child can run in a disposable directory outside any workspace.
      if (!thread && !project && item.parentSessionId) {
        const parent = linked.get(item.parentSessionId);
        if (parent?.project_id) project = byId.get(parent.project_id);
      }
      const key = project ? "id:" + project.project_id : "path:" + (cwd ?? "");
      const group = groups.get(key) ?? {
        name: project?.title ?? (cwd ? path.basename(cwd) || cwd : null),
        detail: project?.workspace_root ?? cwd,
        rows: [],
      };
      const row: TokenFlowRow = {
        project: key,
        name: thread?.title || item.title || item.sessionId,
        detail: [group.name, ...item.models].filter(Boolean).join(" · ").slice(0, 512),
        ...(item.sessionId ? { sessionId: item.sessionId } : {}),
        lastUsedAt: item.lastUsedAt,
        tokens: item.totalTokens,
        cached: item.cachedInputTokens,
        output: item.outputTokens,
        cost: item.costUsd,
        unpriced: item.unpricedTokens > 0,
      };
      group.rows.push(row);
      groups.set(key, group);
      rows.push(row);
    }
    return {
      ...sum(rows),
      rows: rows.sort(byUsage),
      projects: Array.from(groups, ([project, group]) => ({
        ...sum(group.rows),
        project,
        name: group.name,
        detail: group.detail,
        sessionCount: group.rows.length,
      })).sort(byUsage),
      trend: [],
      devices: [],
      timeZone,
      updatedAt: data.scannedAt,
      skippedLogs: data.skippedLogs,
    };
  });

  const overview = Effect.fn("TokenFlowReports.overview")(function* (
    state: TokenFlowCli.State,
    cloud: boolean,
    from: string,
    to: string,
    now: number,
  ) {
    const server = TokenFlowCli.tokenFlowServer(state);
    const bearer = state.config?.apiToken || state.config?.deviceToken;
    const read = (endpoint: string) => {
      const url =
        "/api/usage/" +
        endpoint +
        "?" +
        new URLSearchParams({ from, to, time_zone: timeZone }).toString();
      if (!cloud) return cli.invoke("dashboard", { path: url });
      return server && bearer
        ? cli.request(server, url, { bearer })
        : Effect.fail(new TokenFlowError({ stage: "account" }));
    };
    const [data, trend] = yield* Effect.all(
      [
        read("summary").pipe(Effect.flatMap(Schema.decodeUnknownEffect(Summary))),
        read("heatmap").pipe(Effect.flatMap(Schema.decodeUnknownEffect(Trend))),
      ],
      { concurrency: 2 },
    );
    return {
      ...figures(data.totals),
      timeZone,
      skippedLogs: 0,
      updatedAt:
        (!cloud && state.summary?.scannedAt) || DateTime.formatIso(DateTime.makeUnsafe(now)),
      rows: data.models
        .map((row) => ({ name: row.model, detail: row.agent, ...figures(row) }))
        .sort(byUsage),
      devices: data.devices
        .map((row) => ({ name: row.device_name, detail: null, ...figures(row) }))
        .sort(byUsage)
        .slice(0, TOKEN_FLOW_PAGE_SIZE),
      trend: trend.days.map((day) => ({
        date: day.date,
        tokens: day.total_tokens,
        cost: day.total_cost_usd,
      })),
    };
  });

  const read = Effect.fn("TokenFlowReports.read")(function* (input: TokenFlowReportInput) {
    const before = generation;
    const state = yield* cli.state;
    if (before !== generation) return yield* new TokenFlowError({ stage: "report" });
    const identity = [
      state.config?.serverUrl,
      state.config?.apiToken || state.config?.deviceToken,
    ].join("\0");
    if (account !== identity) {
      yield* clear;
      account = identity;
    }
    const now = yield* Clock.currentTimeMillis;
    const to = dateFormat.format(now);
    const from = DateTime.formatIsoDate(
      DateTime.subtract(DateTime.makeUnsafe(to), { days: input.days - 1 }),
    );
    const detail = input.view === "projects" || input.view === "sessions";
    const cloud = input.view === "cloud";
    const key = [detail ? "codex" : input.view, from, to].join(":");
    const previous = cache.get(key);
    const revision = generation;
    if (previous && now - previous.at < 60_000) return page(previous.value, input, false);
    const result = detail
      ? yield* Effect.result(sessions(from, to))
      : yield* Effect.result(overview(state, cloud, from, to, now));
    if (revision !== generation) return yield* new TokenFlowError({ stage: "report" });
    if (result._tag === "Failure") {
      if (
        cloud &&
        TokenFlowCli.isTokenFlowError(result.failure) &&
        result.failure.stage === "account"
      ) {
        yield* clear;
        return yield* result.failure;
      }
      if (previous) return page(previous.value, input, true);
      return yield* new TokenFlowError({ stage: cloud ? "account" : "report" });
    }
    cache.delete(key);
    if (cache.size >= 6) cache.delete(cache.keys().next().value ?? "");
    cache.set(key, { at: now, value: result.success });
    return page(result.success, input, false);
  }, lock.withPermits(1));
  return TokenFlowReports.of({ read, clear, expire });
});
export const layer = Layer.effect(TokenFlowReports, make);

import {
  repositoryGroupingKeyOf,
  TOKEN_FLOW_PAGE_SIZE,
  TokenFlowError,
  type TokenFlowAccountDevice,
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
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
import * as TokenFlowCli from "./TokenFlowCli.ts";

const encodeIds = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));
const Numeric = Schema.Union([Schema.Finite, Schema.NumberFromString]);
const amounts = {
  total_tokens: Numeric,
  input_tokens: Schema.optionalKey(Numeric),
  cache_creation_tokens: Schema.optionalKey(Numeric),
  reasoning_output_tokens: Schema.optionalKey(Numeric),
  cached_input_tokens: Numeric,
  output_tokens: Numeric,
  total_cost_usd: Numeric,
  unpriced_buckets: Numeric,
};
const Summary = Schema.Struct({
  totals: Schema.Struct(amounts),
  models: Schema.Array(Schema.Struct({ agent: Schema.String, model: Schema.String, ...amounts })),
  bots: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        agent: Schema.String,
        bot: Schema.String,
        bot_name: Schema.optionalKey(Schema.NullOr(Schema.String)),
        models: Schema.optionalKey(Schema.Array(Schema.String)),
        ...amounts,
      }),
    ),
  ),
  devices: Schema.Array(
    Schema.Struct({
      device_id: Schema.optionalKey(Schema.String),
      device_name: Schema.String,
      last_sync_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
      ...amounts,
    }),
  ),
});
const AccountMe = Schema.Struct({
  authenticated: Schema.Literal(true),
  user: Schema.Struct({ id: Schema.NonEmptyString }),
});
const AccountDevices = Schema.Struct({
  devices: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      name: Schema.String,
      last_sync_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});
const Trend = Schema.Struct({
  days: Schema.Array(
    Schema.Struct({ date: Schema.String, total_tokens: Numeric, total_cost_usd: Numeric }),
  ),
});
const Hourly = Schema.Struct({
  hours: Schema.Array(
    Schema.Struct({ hour: Schema.String, total_tokens: Numeric, total_cost_usd: Numeric }),
  ),
});
const Sessions = Schema.Struct({
  agent: Schema.optionalKey(Schema.String),
  scannedAt: Schema.String,
  skippedLogs: Schema.Number,
  sessions: Schema.Array(
    Schema.Struct({
      agent: Schema.optionalKey(Schema.String),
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

const BotSessions = Schema.Struct({
  scannedAt: Schema.String,
  skippedLogs: Schema.Number,
  bots: Schema.Array(
    Schema.Struct({
      agent: Schema.Literals(["openclaw", "hermes"]),
      bot: Schema.String,
      botName: Schema.NullOr(Schema.String),
      sessionCount: Schema.Number,
      models: Schema.Array(Schema.String),
      lastUsedAt: Schema.String,
      totalTokens: Schema.Number,
      cachedInputTokens: Schema.Number,
      outputTokens: Schema.Number,
      costUsd: Schema.NullOr(Numeric),
      unpricedTokens: Schema.Number,
    }),
  ),
  sessions: Schema.Array(
    Schema.Struct({
      agent: Schema.Literals(["openclaw", "hermes"]),
      bot: Schema.String,
      botName: Schema.NullOr(Schema.String),
      sessionId: Schema.NullOr(Schema.String),
      sessionKey: Schema.optionalKey(Schema.NullOr(Schema.String)),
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

function botAgentLabel(agent: string) {
  if (agent === "openclaw") return "OpenClaw";
  if (agent === "hermes") return "Hermes";
  return agent;
}

const CODING_AGENT_LABELS: Record<string, string> = {
  amp: "Amp",
  antigravity: "Antigravity",
  claude: "Claude",
  cline: "Cline",
  codebuff: "Codebuff",
  codex: "Codex",
  copilot: "Copilot",
  cursor: "Cursor",
  droid: "Droid",
  dsh: "DSH",
  fx: "fx",
  gemini: "Gemini",
  goose: "Goose",
  grok: "Grok",
  kilo: "Kilo",
  kimi: "Kimi",
  kiro: "Kiro",
  muse: "Muse",
  opencode: "OpenCode",
  pi: "Pi",
  qwen: "Qwen",
  zcode: "ZCode",
};

function codingAgentLabel(agent: string | null | undefined) {
  if (!agent) return null;
  return CODING_AGENT_LABELS[agent] ?? agent;
}

function botDetailLabel(
  agent: string,
  bot: string,
  botName: string | null | undefined,
  models: readonly string[] = [],
) {
  return [botAgentLabel(agent), botName && botName !== bot ? bot : null, ...models]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 512);
}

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

// The dashboard includes cache reads in Codex/Gemini input. Some CLI versions report cache writes separately.
function totalInput(row: (typeof Summary.Type)["models"][number]) {
  const input = row.input_tokens;
  if (input === undefined) return Math.max(0, row.total_tokens - row.output_tokens);
  const cached = row.cached_input_tokens;
  const includesReads = (row.agent === "codex" || row.agent === "gemini") && cached <= input;
  const base = input + (includesReads ? 0 : cached);
  const writes = row.cache_creation_tokens ?? 0;
  if (row.total_tokens === base + row.output_tokens) return base;
  if (row.total_tokens === base + writes + row.output_tokens) return base + writes;
  return base + (row.agent === "claude" ? 0 : writes);
}

function dimensions(data: typeof Summary.Type) {
  const reasoning = data.totals.reasoning_output_tokens ?? 0;
  if (!data.models.length) {
    return {
      input: Math.max(0, data.totals.total_tokens - data.totals.output_tokens),
      output: data.totals.output_tokens,
      reasoning,
    };
  }
  let input = 0;
  let output = 0;
  for (const model of data.models) {
    const prompt = totalInput(model);
    input += prompt;
    // Reasoning can be a subset of output (Codex) or a separate billable dimension (Gemini).
    const separate = Math.max(0, model.total_tokens - prompt - model.output_tokens);
    output += model.output_tokens + Math.min(separate, model.reasoning_output_tokens ?? 0);
  }
  return { input, output, reasoning };
}

function shares<T extends (typeof Summary.Type)["totals"]>(
  rows: ReadonlyArray<T>,
  label: (row: T) => string,
) {
  const ranked = Array.from(Map.groupBy(rows, label), ([name, items]) => ({
    name,
    tokens: items.reduce((n, row) => n + row.total_tokens, 0),
    cost: items.reduce((n, row) => n + Math.round(row.total_cost_usd * 1e6), 0),
    unpriced: items.reduce((n, row) => n + row.unpriced_buckets, 0),
  })).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens);
  // Keep the chart independent of the current table page, including the long tail in the total.
  const rest = ranked.length > 8 ? ranked.splice(7) : [];
  const slices = rest.length
    ? [
        ...ranked,
        {
          name: null,
          tokens: rest.reduce((n, row) => n + row.tokens, 0),
          cost: rest.reduce((n, row) => n + row.cost, 0),
          unpriced: rest.reduce((n, row) => n + row.unpriced, 0),
        },
      ]
    : ranked;
  return slices.map((row) => ({ ...row, cost: row.cost / 1e6 }));
}

function hourlyMetric(hours: typeof Hourly.Type.hours, metric: "total_tokens" | "total_cost_usd") {
  const active = new Set<string>();
  const days = Array.from({ length: 24 }, () => new Set<string>());
  const byWeekday = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const slot of hours) {
    const value = slot[metric];
    if (value <= 0) continue;
    // CLI buckets are UTC. Use the reporting environment's local day even on a remote client.
    const instant = DateTime.make(slot.hour + ":00:00Z");
    if (Option.isNone(instant)) continue;
    const date = DateTime.toDateUtc(instant.value);
    const row = byWeekday[date.getDay()];
    const hour = date.getHours();
    const hourDays = days[hour];
    if (!row || !hourDays) continue;
    const day = date.toDateString();
    active.add(day);
    hourDays.add(day);
    row[hour] = (row[hour] ?? 0) + value;
  }
  return { activeDays: active.size, daysByHour: days.map((set) => set.size), byWeekday };
}
type Snapshot = Omit<TokenFlowReport, "count" | "stale"> & {
  projects?: readonly TokenFlowRow[];
  localBots?: readonly TokenFlowRow[];
};
type Cached = { at: number; value: Snapshot };

function page(snapshot: Snapshot, input: TokenFlowReportInput, stale: boolean): TokenFlowReport {
  const { projects, localBots, ...report } = snapshot;
  const filteredCodex = input.view === "sessions" && input.project !== undefined;
  const filteredBot = input.view === "botSessions" && input.bot !== undefined;
  const rows = filteredCodex
    ? report.rows.filter((row) => row.project === input.project)
    : filteredBot
      ? report.rows.filter((row) => row.bot === input.bot)
      : input.view === "projects"
        ? (projects ?? [])
        : input.view === "bots"
          ? (localBots ?? [])
          : report.rows;
  const size = input.limit ?? TOKEN_FLOW_PAGE_SIZE;
  return {
    ...report,
    ...(filteredCodex || filteredBot ? sum(rows) : {}),
    count: rows.length,
    stale,
    rows: rows.slice(input.offset, input.offset + size),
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
  const repositoryIdentities = yield* Effect.serviceOption(
    RepositoryIdentityResolver.RepositoryIdentityResolver,
  );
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
  let accountMeta:
    | {
        at: number;
        accountId: string | null;
        accountDevices: readonly TokenFlowAccountDevice[] | null;
      }
    | undefined;
  let generation = 0;
  const clear = Effect.sync(() => {
    generation++;
    cache.clear();
    account = undefined;
    accountMeta = undefined;
  });

  const expire = Effect.sync(() => {
    for (const cached of cache.values()) cached.at = Number.NEGATIVE_INFINITY;
    if (accountMeta) accountMeta.at = Number.NEGATIVE_INFINITY;
  });

  const sessions = Effect.fn("TokenFlowReports.sessions")(function* (from: string, to: string) {
    const data = yield* cli
      .invoke("session-usage", { from, to, timeZone, allAgents: true })
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Sessions)));
    const ids = data.sessions.flatMap((row) =>
      [row.sessionId, row.parentSessionId].filter((id) => typeof id === "string"),
    );
    const links = yield* sql<{
      native_id: string;
      driver: string | null;
      title: string;
      project_id: string | null;
    }>`
      SELECT json_extract(p.payload_json, '$.nativeThreadRef.nativeId') AS native_id,
             MIN(p.driver) AS driver, MIN(t.title) AS title, MIN(t.project_id) AS project_id
      FROM orchestration_v2_projection_provider_threads AS p
      JOIN orchestration_v2_projection_threads AS t ON t.thread_id = p.thread_id
      WHERE t.deleted_at IS NULL
        AND json_extract(p.payload_json, '$.nativeThreadRef.nativeId') IN (SELECT value FROM json_each(${yield* encodeIds(ids)}))
      GROUP BY native_id HAVING COUNT(DISTINCT t.thread_id) = 1
    `.pipe(NodeSqliteClient.readOnly);
    const projects = yield* sql<{ project_id: string; title: string; workspace_root: string }>`
      SELECT project_id,title,workspace_root FROM projection_projects WHERE deleted_at IS NULL
    `.pipe(NodeSqliteClient.readOnly);
    const linked = new Map(links.map((row) => [row.native_id, row]));
    const byId = new Map(projects.map((row) => [row.project_id, row]));
    const byRoot = new Map(projects.map((row) => [path.normalize(row.workspace_root), row]));
    const showAgentLabel =
      data.agent !== undefined && data.agent !== "codex"
        ? true
        : data.sessions.some((row) => row.agent !== undefined);
    const groups = new Map<
      string,
      {
        projectId?: string;
        workspaceDir: string | null;
        name: string | null;
        detail: string | null;
        rows: TokenFlowRow[];
      }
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
      const workspaceDir = project ? path.normalize(project.workspace_root) : cwd;
      const group = groups.get(key) ?? {
        ...(project ? { projectId: project.project_id } : {}),
        workspaceDir,
        name: project?.title ?? (cwd ? path.basename(cwd) || cwd : null),
        detail: project?.workspace_root ?? cwd,
        rows: [],
      };
      const effectiveAgent = item.agent ?? thread?.driver ?? undefined;
      const agentTag = showAgentLabel ? codingAgentLabel(effectiveAgent) : null;
      const row: TokenFlowRow = {
        ...(effectiveAgent ? { agent: effectiveAgent } : {}),
        project: key,
        name: thread?.title || item.title || item.sessionId,
        detail: [group.name, agentTag, ...item.models].filter(Boolean).join(" · ").slice(0, 512),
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
    const repositoryByKey = new Map<string, string>();
    if (Option.isSome(repositoryIdentities)) {
      const resolver = repositoryIdentities.value;
      const resolved = yield* Effect.forEach(
        Array.from(groups, ([key, group]) => [key, group.workspaceDir] as const).filter(
          (entry): entry is readonly [string, string] => entry[1] !== null,
        ),
        ([key, dir]) =>
          resolver
            .resolve(dir)
            .pipe(
              Effect.map(
                (identity) => [key, identity ? repositoryGroupingKeyOf(identity) : null] as const,
              ),
            ),
        { concurrency: 4 },
      );
      for (const [key, repoKey] of resolved) {
        if (repoKey) repositoryByKey.set(key, repoKey);
      }
    }
    return {
      ...sum(rows),
      rows: rows.sort(byUsage),
      projects: Array.from(groups, ([project, group]) => {
        const repositoryKey = repositoryByKey.get(project);
        return {
          ...sum(group.rows),
          project,
          ...(group.projectId ? { projectId: group.projectId } : {}),
          ...(repositoryKey ? { repositoryKey } : {}),
          name: group.name,
          detail: group.detail,
          sessionCount: group.rows.length,
        };
      }).sort(byUsage),
      trend: [],
      devices: [],
      timeZone,
      updatedAt: data.scannedAt,
      skippedLogs: data.skippedLogs,
    };
  });

  const botSessions = Effect.fn("TokenFlowReports.botSessions")(function* (
    from: string,
    to: string,
    now: number,
  ) {
    const raw = yield* cli
      .invoke("bot-usage", { from, to, timeZone })
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(BotSessions)), Effect.result);
    if (raw._tag === "Failure") {
      return {
        tokens: 0,
        cached: 0,
        output: 0,
        cost: 0,
        unpriced: false,
        rows: [],
        localBots: [],
        trend: [],
        devices: [],
        timeZone,
        updatedAt: DateTime.formatIso(DateTime.makeUnsafe(now)),
        skippedLogs: 0,
      } satisfies Snapshot;
    }
    const data = raw.success;
    const rows: TokenFlowRow[] = data.sessions
      .map((item) => {
        const qualifiedBot = `${item.agent}:${item.bot}`;
        const botLabel = item.botName || item.bot;
        return {
          bot: qualifiedBot,
          agent: item.agent,
          name: item.title || item.sessionKey || item.sessionId,
          detail: [botAgentLabel(item.agent), botLabel, ...item.models]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 512),
          ...(item.sessionId ? { sessionId: item.sessionId } : {}),
          lastUsedAt: item.lastUsedAt,
          tokens: item.totalTokens,
          cached: item.cachedInputTokens,
          output: item.outputTokens,
          cost: item.costUsd,
          unpriced: item.unpricedTokens > 0,
        };
      })
      .sort(byUsage);
    const localBots: TokenFlowRow[] = data.bots
      .map((item) => ({
        bot: `${item.agent}:${item.bot}`,
        agent: item.agent,
        name: item.botName || item.bot,
        detail: botDetailLabel(item.agent, item.bot, item.botName, item.models),
        sessionCount: item.sessionCount,
        lastUsedAt: item.lastUsedAt,
        tokens: item.totalTokens,
        cached: item.cachedInputTokens,
        output: item.outputTokens,
        cost: item.costUsd,
        unpriced: item.unpricedTokens > 0,
      }))
      .sort(byUsage);
    return {
      ...sum(rows),
      rows,
      localBots,
      trend: [],
      devices: [],
      timeZone,
      updatedAt: data.scannedAt,
      skippedLogs: data.skippedLogs,
    } satisfies Snapshot;
  });

  const overview = Effect.fn("TokenFlowReports.overview")(function* (
    state: TokenFlowCli.State,
    cloud: boolean,
    from: string,
    to: string,
    now: number,
    deviceId: string | undefined,
  ) {
    const server = TokenFlowCli.tokenFlowServer(state);
    const bearer = state.config?.apiToken || state.config?.deviceToken;
    const read = (endpoint: string, start = from) => {
      const url =
        "/api/usage/" +
        endpoint +
        "?" +
        new URLSearchParams({
          from: start,
          to,
          time_zone: timeZone,
          ...(deviceId ? { device_id: deviceId } : {}),
        }).toString();
      if (!cloud) return cli.invoke("dashboard", { path: url });
      return server && bearer
        ? cli.request(server, url, { bearer })
        : Effect.fail(new TokenFlowError({ stage: "account" }));
    };
    const readMeta = cloud && server && bearer && (!accountMeta || now - accountMeta.at >= 300_000);
    const year = DateTime.formatIsoDate(DateTime.subtract(DateTime.makeUnsafe(to), { days: 364 }));
    const [data, trend, rhythm, meResult, devicesResult] = yield* Effect.all(
      [
        read("summary").pipe(Effect.flatMap(Schema.decodeUnknownEffect(Summary))),
        read("heatmap", year).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Trend))),
        read("hourly").pipe(Effect.flatMap(Schema.decodeUnknownEffect(Hourly)), Effect.result),
        readMeta
          ? cli
              .request(server, "/api/me", { bearer })
              .pipe(Effect.flatMap(Schema.decodeUnknownEffect(AccountMe)), Effect.result)
          : Effect.undefined,
        readMeta
          ? cli
              .request(server, "/api/devices", { bearer })
              .pipe(Effect.flatMap(Schema.decodeUnknownEffect(AccountDevices)), Effect.result)
          : Effect.undefined,
      ],
      { concurrency: 5 },
    );
    // Older Token Flow servers may lack optional endpoints. Never swallow an account revocation.
    for (const optional of [rhythm, meResult, devicesResult]) {
      if (
        optional &&
        optional._tag === "Failure" &&
        TokenFlowCli.isTokenFlowError(optional.failure) &&
        optional.failure.stage === "account"
      ) {
        return yield* optional.failure;
      }
    }
    if (readMeta && server) {
      const accountId =
        meResult && meResult._tag === "Success" ? `${server}\0${meResult.success.user.id}` : null;
      const accountDevices =
        accountId !== null && devicesResult && devicesResult._tag === "Success"
          ? devicesResult.success.devices.map((device) => ({
              id: device.id,
              name: device.name,
              lastSyncAt: device.last_sync_at ?? null,
            }))
          : null;
      accountMeta = { at: now, accountId, accountDevices };
    }
    const knownDevices = new Map<string, TokenFlowAccountDevice>();
    if (cloud) {
      for (const device of accountMeta?.accountDevices ?? []) {
        knownDevices.set(device.id, device);
      }
      for (const row of data.devices) {
        if (row.device_id && !knownDevices.has(row.device_id)) {
          knownDevices.set(row.device_id, {
            id: row.device_id,
            name: row.device_name,
            lastSyncAt: row.last_sync_at ?? null,
          });
        }
      }
    }
    const hourly = rhythm._tag === "Success" ? rhythm.success : undefined;
    return {
      ...figures(data.totals),
      ...(cloud && accountMeta?.accountId ? { accountId: accountMeta.accountId } : {}),
      ...(cloud && (accountMeta?.accountDevices !== null || knownDevices.size > 0)
        ? { accountDevices: [...knownDevices.values()] }
        : {}),
      timeZone,
      skippedLogs: 0,
      updatedAt:
        (!cloud && state.summary?.scannedAt) || DateTime.formatIso(DateTime.makeUnsafe(now)),
      rows: data.models
        .map((row) => ({ name: row.model, detail: row.agent, ...figures(row) }))
        .sort(byUsage),
      devices: data.devices
        .map((row) => ({
          name: row.device_name,
          detail: null,
          ...(row.device_id ? { deviceId: row.device_id } : {}),
          ...(row.last_sync_at ? { lastUsedAt: row.last_sync_at } : {}),
          ...figures(row),
        }))
        .sort(byUsage)
        .slice(0, TOKEN_FLOW_PAGE_SIZE),
      bots: (data.bots ?? [])
        .map((row) => ({
          bot: `${row.agent}:${row.bot}`,
          agent: row.agent,
          name: row.bot_name || row.bot,
          detail: botDetailLabel(row.agent, row.bot, row.bot_name, row.models),
          ...figures(row),
        }))
        .sort(byUsage),
      dashboard: {
        from,
        to,
        ...dimensions(data),
        models: shares(data.models, (row) => row.agent + " / " + row.model),
        agents: shares(data.models, (row) => row.agent),
        devices: shares(data.devices, (row) => row.device_name),
        deviceCount: data.devices.length,
        history: trend.days
          .filter((day) => day.date < from && day.date >= year && day.total_tokens > 0)
          .map((day) => [day.date, day.total_tokens, day.total_cost_usd] as const),
        ...(hourly && {
          hourly: {
            tokens: hourlyMetric(hourly.hours, "total_tokens"),
            cost: hourlyMetric(hourly.hours, "total_cost_usd"),
          },
        }),
      },
      trend: trend.days
        .filter((day) => day.date >= from && day.date <= to)
        .map((day) => ({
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
    const codexDetail = input.view === "projects" || input.view === "sessions";
    const botDetail = input.view === "bots" || input.view === "botSessions";
    const detail = codexDetail || botDetail;
    const cloud = input.view === "cloud";
    const deviceFilter = detail ? undefined : input.deviceId;
    const key = [
      codexDetail ? "codex" : botDetail ? "bots" : input.view,
      from,
      to,
      deviceFilter ?? "",
    ].join(":");
    const previous = cache.get(key);
    const revision = generation;
    if (previous && now - previous.at < 60_000) return page(previous.value, input, false);
    const result = codexDetail
      ? yield* Effect.result(sessions(from, to))
      : botDetail
        ? yield* Effect.result(botSessions(from, to, now))
        : yield* Effect.result(overview(state, cloud, from, to, now, deviceFilter));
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
    if (cache.size >= 16) cache.delete(cache.keys().next().value ?? "");
    cache.set(key, { at: now, value: result.success });
    return page(result.success, input, false);
  }, lock.withPermits(1));
  return TokenFlowReports.of({ read, clear, expire });
});
export const layer = Layer.effect(TokenFlowReports, make);

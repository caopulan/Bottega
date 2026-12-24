import {
  repositoryGroupingKeyOf,
  TOKEN_FLOW_PAGE_SIZE,
  TokenFlowError,
  type EnvironmentId,
  type TokenFlowAccountDevice,
  type TokenFlowLocalCommand,
  type TokenFlowReport,
  type TokenFlowReportInput,
  type TokenFlowRow,
  type TokenFlowStatus,
} from "@renaissancemind/contracts";
import { formatCount, formatUsd } from "@renaissancemind/shared/usageFormat";
import * as Schema from "effect/Schema";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import { withI18nMessage } from "../errors/translatable.ts";
import type { EnvironmentProject } from "./models.ts";
import {
  deriveLogicalProjectKeyFromSettings,
  type ProjectGroupingSettings,
} from "./projectGrouping.ts";
import { normalizeProjectPathForComparison } from "./projects.ts";

export {
  tokenFlowDeviceKey,
  tokenFlowEnrollment,
  tokenFlowDeviceRows,
  linkTokenFlowDevices,
  type TokenFlowDevicePanel,
  type TokenFlowDeviceResults,
} from "./tokenFlowDevices.ts";

export type TokenFlowAction = TokenFlowLocalCommand["action"];
export type TokenFlowViewKind = "overview" | "bots" | "projects" | "sessions";
export type TokenFlowSelection = {
  readonly view: TokenFlowViewKind;
  readonly offset: number;
  readonly bot?: string;
  readonly botName?: string;
  readonly project?: string;
  readonly projectName?: string;
};

export interface TokenFlowEnvironmentEntry {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isConnected: boolean;
  readonly canReadDiagnostics: boolean;
  readonly canReadLocalDetails: boolean;
  readonly supported: boolean;
  readonly canManage: boolean;
  readonly error: string | null;
  readonly status: TokenFlowStatus | null;
  readonly statusPending: boolean;
  readonly statusError: string | null;
}

export interface TokenFlowDeviceOption {
  readonly key: string;
  readonly label: string;
  readonly cloudDeviceId?: string;
  readonly accountKey?: string;
  readonly hostEnvironmentId?: EnvironmentId;
  readonly localEnvironmentId?: EnvironmentId;
  readonly statusText: string | null;
}

export interface TokenFlowReportRequest {
  readonly environmentId: EnvironmentId;
  readonly input: TokenFlowReportInput;
}

export interface TokenFlowReportEntry {
  readonly environmentId: EnvironmentId;
  readonly input: TokenFlowReportInput;
  readonly data: TokenFlowReport | null;
  readonly isPending: boolean;
  readonly error: string | null;
}

const isTokenFlowError = Schema.is(TokenFlowError);
const errorMessages = {
  install: msg(
    "Could not install Token Flow. Check npm, Node.js 20 or newer, and registry access on this environment.",
  ),
  cli: msg("Token Flow CLI is unavailable or busy. Check the installation and try again."),
  disabled: msg("Enable Token Flow in Settings on this environment first."),
  account: msg(
    "Could not connect to the Token Flow account. Check the connection or sign in again.",
  ),
  report: msg("Could not read the Token Flow report. Try syncing again."),
  settings: msg("Could not save Token Flow settings on this environment."),
} satisfies Record<TokenFlowError["stage"], string>;

export function localizeTokenFlowError<E>(error: E): E {
  return isTokenFlowError(error) ? withI18nMessage(error, errorMessages[error.stage]) : error;
}

export function isTokenFlowVerificationUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      (url.pathname.endsWith("/device/verify") || url.pathname === "/bottega/verify") &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

export function tokenFlowViews(details: boolean, resolve: MFunctionType = mFallback, bots = false) {
  const options: { value: TokenFlowViewKind; label: string }[] = [
    { value: "overview", label: resolve(msg("Overview")) },
  ];
  if (bots) options.push({ value: "bots", label: resolve(msg("Bots")) });
  if (details)
    options.push(
      { value: "projects", label: resolve(msg("Projects")) },
      { value: "sessions", label: resolve(msg("Sessions")) },
    );
  return options;
}

export function tokenFlowDashboardMessage(data: TokenFlowReport, language: string, dark: boolean) {
  const { tokens, cached, output, cost, timeZone, trend, dashboard } = data;
  return {
    kind: "tokenFlowReport",
    language,
    dark,
    report: { tokens, cached, output, cost, timeZone, trend, dashboard },
  };
}

export function tokenFlowFigures(
  data: TokenFlowReport,
  locale: string,
  resolve: MFunctionType = mFallback,
) {
  return [
    { label: resolve(msg("Tokens")), value: formatCount(data.tokens, locale) },
    {
      label: resolve(msg("Estimated cost")),
      value: data.cost === null ? "–" : formatUsd(data.cost, locale),
    },
    { label: resolve(msg("Cache read")), value: formatCount(data.cached, locale) },
    { label: resolve(msg("Output")), value: formatCount(data.output, locale) },
  ];
}

export function tokenFlowActivity(status: TokenFlowStatus, resolve: MFunctionType = mFallback) {
  if (status.running) return resolve(msg("Syncing…"));
  if (status.failed) return resolve(msg("Sync failed. Try again."));
  if (status.paused) return resolve(msg("Automatic sync paused"));
  return status.account === "local"
    ? resolve(msg("Local only"))
    : resolve(msg("Automatic sync on"));
}

export function tokenFlowSettings(
  status: TokenFlowStatus,
  authorizing: boolean,
  resolve: MFunctionType = mFallback,
  supportsDevices = false,
) {
  const rows: {
    action: TokenFlowAction;
    title: string;
    label: string;
    description?: string;
    confirmation?: string;
  }[] = [];
  if (!status.enabled || !status.compatible) {
    rows.push({
      action: "enable",
      title: resolve(msg("Usage collection")),
      label: status.compatible
        ? resolve(msg("Enable Token Flow"))
        : resolve(msg("Install CLI and enable")),
      description: resolve(
        msg(
          "Uses the CLI on this environment. A linked account syncs usage counts and the device name. Prompts and replies stay local.",
        ),
      ),
    });
  } else {
    rows.push({
      title: resolve(msg("Automatic sync")),
      action: status.paused ? "resume" : "pause",
      label: status.paused
        ? resolve(msg("Resume automatic sync"))
        : resolve(msg("Pause automatic sync")),
      description:
        status.account === "api"
          ? resolve(
              msg(
                "Syncs this device automatically in the background. API keys identify devices by name; sign in with a device to follow name changes. Changes also apply to the Token Flow CLI and app.",
              ),
            )
          : status.account === "device"
            ? resolve(
                msg(
                  "Syncs this device automatically in the background, and its device name follows this environment. Changes also apply to the Token Flow CLI and app.",
                ),
              )
            : resolve(
                msg(
                  "Scans this device’s local usage automatically in the background. Changes also apply to the Token Flow CLI and app.",
                ),
              ),
    });
    rows.push({
      action: "sync",
      title: resolve(msg("Manual sync")),
      label:
        status.account === "local"
          ? resolve(msg("Scan this device"))
          : resolve(msg("Sync this device")),
      description:
        status.account === "local"
          ? resolve(msg("Scan this device’s local agent logs immediately."))
          : resolve(msg("Scan and upload this device’s latest usage immediately.")),
    });
    if (status.account === "local") {
      if (authorizing)
        rows.push({
          action: "confirm",
          title: resolve(msg("Device approval")),
          label: resolve(msg("Check approval")),
        });
      rows.push({
        action: "login",
        title: resolve(msg("Token Flow account")),
        label: authorizing
          ? resolve(msg("Restart sign-in"))
          : supportsDevices
            ? resolve(msg("Connect this device only"))
            : resolve(msg("Sign in to Token Flow")),
        description: resolve(msg("Approve this device in your browser, then check approval here.")),
      });
    } else
      rows.push({
        action: "logout",
        title: resolve(msg("Token Flow account")),
        label: resolve(msg("Sign out")),
        confirmation: resolve(
          msg("Sign out of Token Flow on this environment, including its CLI and app?"),
        ),
      });
  }
  if (status.enabled)
    rows.push({
      action: "disable",
      title: resolve(msg("Usage collection")),
      label: resolve(msg("Disable integration")),
      description: resolve(msg("Keeps the CLI, its data and any independent collector.")),
    });
  if (status.managed)
    rows.push({
      action: "uninstall",
      title: resolve(msg("CLI installed by Bottega")),
      label: resolve(msg("Remove CLI")),
      confirmation: resolve(
        msg(
          "Disable Token Flow and remove the CLI installed by Bottega? Your login and data will be kept.",
        ),
      ),
    });
  return rows;
}

type Figures = Pick<TokenFlowRow, "tokens" | "cached" | "output" | "cost" | "unpriced">;
type Dashboard = NonNullable<TokenFlowReport["dashboard"]>;
type Share = Dashboard["agents"][number];
type HourlyMetric = NonNullable<Dashboard["hourly"]>["tokens"];

const byUsage = (a: Figures, b: Figures) => b.tokens - a.tokens || (b.cost ?? 0) - (a.cost ?? 0);

function sumFigures(rows: readonly Figures[]): Figures {
  let tokens = 0;
  let cached = 0;
  let output = 0;
  let micro = 0;
  let unpriced = false;
  let priced = false;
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

function mergeShares(lists: readonly (readonly Share[])[]): Share[] {
  const named = new Map<string, { tokens: number; micro: number; unpriced: number }>();
  let tailTokens = 0;
  let tailMicro = 0;
  let tailUnpriced = 0;
  for (const list of lists) {
    for (const item of list) {
      const micro = Math.round(item.cost * 1e6);
      if (item.name === null) {
        tailTokens += item.tokens;
        tailMicro += micro;
        tailUnpriced += item.unpriced;
        continue;
      }
      const existing = named.get(item.name);
      if (existing) {
        existing.tokens += item.tokens;
        existing.micro += micro;
        existing.unpriced += item.unpriced;
      } else {
        named.set(item.name, { tokens: item.tokens, micro, unpriced: item.unpriced });
      }
    }
  }
  const ranked = Array.from(named, ([name, v]) => ({
    name: name as string | null,
    tokens: v.tokens,
    micro: v.micro,
    unpriced: v.unpriced,
  })).sort((a, b) => b.micro - a.micro || b.tokens - a.tokens);
  const overflow = ranked.length > 8 ? ranked.splice(7) : [];
  for (const item of overflow) {
    tailTokens += item.tokens;
    tailMicro += item.micro;
    tailUnpriced += item.unpriced;
  }
  if (tailTokens > 0 || tailMicro > 0 || tailUnpriced > 0) {
    if (ranked.length === 8) {
      const eighth = ranked.pop()!;
      tailTokens += eighth.tokens;
      tailMicro += eighth.micro;
      tailUnpriced += eighth.unpriced;
    }
    ranked.push({
      name: null,
      tokens: tailTokens,
      micro: tailMicro,
      unpriced: tailUnpriced,
    });
  }
  return ranked.map((item) => ({
    name: item.name,
    tokens: item.tokens,
    cost: item.micro / 1e6,
    unpriced: item.unpriced,
  }));
}

function mergeHourlyMetric(
  metrics: readonly HourlyMetric[],
  activeTrendDays: number,
  maxDays: number,
): HourlyMetric {
  const byWeekday = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const daysByHour = Array<number>(24).fill(0);
  let maxSourceActive = 0;
  for (const metric of metrics) {
    maxSourceActive = Math.max(maxSourceActive, metric.activeDays);
    for (let hour = 0; hour < 24; hour++) {
      daysByHour[hour] = (daysByHour[hour] ?? 0) + (metric.daysByHour[hour] ?? 0);
    }
    for (let day = 0; day < 7; day++) {
      const targetRow = byWeekday[day]!;
      const sourceRow = metric.byWeekday[day];
      if (!sourceRow) continue;
      for (let hour = 0; hour < 24; hour++) {
        targetRow[hour] = (targetRow[hour] ?? 0) + (sourceRow[hour] ?? 0);
      }
    }
  }
  const activeDays = Math.min(maxDays, Math.max(activeTrendDays, maxSourceActive));
  return {
    activeDays,
    daysByHour: daysByHour.map((count) => Math.min(activeDays, count)),
    byWeekday,
  };
}

function normalizeLocalOverviewReport(
  report: TokenFlowReport,
  deviceLabel: string,
  localKey: string,
): TokenFlowReport {
  const replaceGeneric = (name: string | null) =>
    !name || name === "Computer" ? deviceLabel : name;
  const devices = report.devices.length
    ? report.devices.map((row) => ({
        ...row,
        name: replaceGeneric(row.name),
        deviceId: row.deviceId ?? localKey,
      }))
    : report.tokens > 0
      ? [
          {
            name: deviceLabel,
            detail: null,
            deviceId: localKey,
            tokens: report.tokens,
            cached: report.cached,
            output: report.output,
            cost: report.cost,
            unpriced: report.unpriced,
          },
        ]
      : [];
  const dashboard = report.dashboard
    ? {
        ...report.dashboard,
        devices: report.dashboard.devices.length
          ? report.dashboard.devices.map((item) => ({
              ...item,
              name: item.name === null ? null : replaceGeneric(item.name),
            }))
          : report.tokens > 0
            ? [
                {
                  name: deviceLabel,
                  tokens: report.tokens,
                  cost: report.cost ?? 0,
                  unpriced: report.unpriced ? 1 : 0,
                },
              ]
            : [],
        deviceCount: Math.max(report.dashboard.deviceCount, devices.length),
      }
    : undefined;
  return {
    ...report,
    devices,
    ...(dashboard ? { dashboard } : {}),
  };
}

function mergeTokenFlowOverviewReports(
  sources: readonly {
    readonly report: TokenFlowReport;
    readonly deviceLabel?: string;
    readonly localKey?: string;
    readonly isLocal?: boolean;
  }[],
  offset: number,
  days: number,
): TokenFlowReport | null {
  if (sources.length === 0) return null;
  const normalized = sources.map((source) =>
    source.isLocal && source.deviceLabel && source.localKey
      ? normalizeLocalOverviewReport(source.report, source.deviceLabel, source.localKey)
      : source.report,
  );
  if (normalized.length === 1) return normalized[0]!;

  const primary = normalized[0]!;
  const totals = sumFigures(normalized);

  const modelGroups = new Map<
    string,
    { name: string | null; detail: string | null; rows: Figures[] }
  >();
  for (const report of normalized) {
    for (const row of report.rows) {
      const key = `${row.detail ?? ""}\0${row.name ?? ""}`;
      const existing = modelGroups.get(key);
      if (existing) {
        existing.rows.push(row);
      } else {
        modelGroups.set(key, { name: row.name, detail: row.detail, rows: [row] });
      }
    }
  }
  const mergedModels: TokenFlowRow[] = Array.from(modelGroups.values(), (group) => ({
    name: group.name,
    detail: group.detail,
    ...sumFigures(group.rows),
  })).sort(byUsage);

  const mergedDevices: TokenFlowRow[] = normalized
    .flatMap((report) => report.devices)
    .sort(byUsage)
    .slice(0, TOKEN_FLOW_PAGE_SIZE);

  const botGroups = new Map<
    string,
    {
      bot?: string;
      agent?: string;
      name: string | null;
      detail: string | null;
      rows: Figures[];
    }
  >();
  for (const report of normalized) {
    for (const row of report.bots ?? []) {
      const key = row.bot ?? `${row.agent ?? ""}\0${row.name ?? ""}`;
      const existing = botGroups.get(key);
      if (existing) {
        if (!existing.name && row.name) existing.name = row.name;
        if (row.detail && (!existing.detail || row.detail.length > existing.detail.length)) {
          existing.detail = row.detail;
        }
        existing.rows.push(row);
      } else {
        botGroups.set(key, {
          ...(row.bot ? { bot: row.bot } : {}),
          ...(row.agent ? { agent: row.agent } : {}),
          name: row.name,
          detail: row.detail,
          rows: [row],
        });
      }
    }
  }
  const mergedBots: TokenFlowRow[] = Array.from(botGroups.values(), (group) => ({
    ...(group.bot ? { bot: group.bot } : {}),
    ...(group.agent ? { agent: group.agent } : {}),
    name: group.name,
    detail: group.detail,
    ...sumFigures(group.rows),
  })).sort(byUsage);

  const dateMap = new Map<string, { tokens: number; micro: number }>();
  const addDate = (date: string, tokens: number, cost: number) => {
    const existing = dateMap.get(date);
    const micro = Math.round(cost * 1e6);
    if (existing) {
      existing.tokens += tokens;
      existing.micro += micro;
    } else {
      dateMap.set(date, { tokens, micro });
    }
  };
  for (const report of normalized) {
    for (const day of report.trend) addDate(day.date, day.tokens, day.cost);
    for (const [date, tokens, cost] of report.dashboard?.history ?? []) addDate(date, tokens, cost);
  }

  const dashboards = normalized.flatMap((r) => (r.dashboard ? [r.dashboard] : []));
  const from = primary.dashboard?.from ?? primary.trend[0]?.date ?? "";
  const to = primary.dashboard?.to ?? primary.trend.at(-1)?.date ?? "";
  const sortedDates = [...dateMap.entries()].sort(([a], [b]) => a.localeCompare(b));
  const trend = sortedDates
    .filter(([date]) => (!from || date >= from) && (!to || date <= to))
    .map(([date, v]) => ({ date, tokens: v.tokens, cost: v.micro / 1e6 }));
  const activeTrendDays = trend.filter((day) => day.tokens > 0).length;

  let dashboard: Dashboard | undefined;
  if (dashboards.length > 0 && from && to) {
    const hourlyTokens = dashboards.flatMap((d) => (d.hourly ? [d.hourly.tokens] : []));
    const hourlyCosts = dashboards.flatMap((d) => (d.hourly ? [d.hourly.cost] : []));
    dashboard = {
      from,
      to,
      input: dashboards.reduce((sum, d) => sum + d.input, 0),
      output: dashboards.reduce((sum, d) => sum + d.output, 0),
      reasoning: dashboards.reduce((sum, d) => sum + d.reasoning, 0),
      agents: mergeShares(dashboards.map((d) => d.agents)),
      models: mergeShares(dashboards.map((d) => d.models)),
      devices: mergeShares(dashboards.map((d) => d.devices)),
      deviceCount: dashboards.reduce((sum, d) => sum + d.deviceCount, 0),
      history: sortedDates
        .filter(([date, v]) => date < from && v.tokens > 0)
        .map(([date, v]) => [date, v.tokens, v.micro / 1e6] as [string, number, number]),
      ...(hourlyTokens.length > 0 && hourlyCosts.length > 0
        ? {
            hourly: {
              tokens: mergeHourlyMetric(hourlyTokens, activeTrendDays, days),
              cost: mergeHourlyMetric(hourlyCosts, activeTrendDays, days),
            },
          }
        : {}),
    };
  }

  const updatedAt = normalized.reduce(
    (latest, r) => (r.updatedAt > latest ? r.updatedAt : latest),
    primary.updatedAt,
  );
  return {
    ...totals,
    ...(dashboard ? { dashboard } : {}),
    rows: mergedModels.slice(offset, offset + TOKEN_FLOW_PAGE_SIZE),
    count: Math.max(mergedModels.length, ...normalized.map((r) => r.count)),
    devices: mergedDevices,
    ...(mergedBots.length > 0 ? { bots: mergedBots } : {}),
    trend,
    timeZone: primary.timeZone,
    updatedAt,
    stale: normalized.some((r) => r.stale),
    skippedLogs: normalized.reduce((sum, r) => sum + r.skippedLogs, 0),
  };
}

export type TokenFlowProjectEntry = Pick<
  EnvironmentProject,
  | "environmentId"
  | "id"
  | "title"
  | "hasCustomTitle"
  | "workspaceRoot"
  | "repositoryIdentity"
  | "syncIdentity"
  | "isScratch"
>;

const DEFAULT_TOKEN_FLOW_PROJECT_GROUPING: ProjectGroupingSettings = {
  sidebarProjectGroupingMode: "repository",
  sidebarProjectGroupingOverrides: {},
  sidebarExternalSyncOverrides: {},
};

interface TokenFlowProjectTarget {
  readonly environmentId: EnvironmentId;
  readonly project: string;
}

function encodeTokenFlowProjectTargets(targets: readonly TokenFlowProjectTarget[]): string {
  return targets.map((target) => `${target.environmentId}\0${target.project}`).join("\n");
}

function parseTokenFlowProjectTargets(encoded: string): readonly TokenFlowProjectTarget[] {
  return encoded.split("\n").flatMap((part) => {
    const split = part.indexOf("\0");
    if (split <= 0) return [];
    return [
      {
        environmentId: part.slice(0, split) as EnvironmentId,
        project: part.slice(split + 1),
      },
    ];
  });
}

function matchEnvironmentProject(
  projects: readonly TokenFlowProjectEntry[] | undefined,
  environmentId: EnvironmentId,
  row: TokenFlowRow,
): TokenFlowProjectEntry | undefined {
  if (!projects || projects.length === 0) return undefined;
  const rawProjectId =
    row.projectId ?? (row.project?.startsWith("id:") ? row.project.slice(3) : undefined);
  if (rawProjectId) {
    const byId = projects.find(
      (project) => project.environmentId === environmentId && project.id === rawProjectId,
    );
    if (byId) return byId;
  }
  const candidatePath =
    row.detail ?? (row.project?.startsWith("path:") ? row.project.slice(5) : null);
  const normalizedPath = candidatePath ? normalizeProjectPathForComparison(candidatePath) : "";
  if (!normalizedPath) return undefined;
  return projects.find(
    (project) =>
      project.environmentId === environmentId &&
      normalizeProjectPathForComparison(project.workspaceRoot) === normalizedPath,
  );
}

function mergeTokenFlowProjectReports(
  sources: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly report: TokenFlowReport;
  }[],
  offset: number,
  showEnvironmentLabel: boolean,
  projects?: readonly TokenFlowProjectEntry[],
  projectGrouping?: ProjectGroupingSettings,
): TokenFlowReport | null {
  if (sources.length === 0) return null;
  const grouping = projectGrouping ?? DEFAULT_TOKEN_FLOW_PROJECT_GROUPING;
  const groups = new Map<
    string,
    {
      name: string | null;
      hasCustomTitle: boolean;
      primaryDetail: string | null;
      repositoryKey?: string;
      labels: string[];
      labelSet: Set<string>;
      targets: TokenFlowProjectTarget[];
      targetKeys: Set<string>;
      rows: Figures[];
      sessionCount: number;
    }
  >();

  for (const source of sources) {
    for (const row of source.report.rows) {
      const isUnknown = row.project === "path:" || (!row.name && !row.detail);
      const matchedProject = isUnknown
        ? undefined
        : matchEnvironmentProject(projects, source.environmentId, row);
      const repoKey =
        row.repositoryKey ??
        (matchedProject?.repositoryIdentity
          ? repositoryGroupingKeyOf(matchedProject.repositoryIdentity)
          : undefined);

      let logicalKey: string;
      if (isUnknown) {
        logicalKey = `\0unknown:${source.environmentId}`;
      } else if (matchedProject) {
        logicalKey = deriveLogicalProjectKeyFromSettings(matchedProject, grouping);
      } else if (grouping.sidebarProjectGroupingMode !== "separate" && repoKey) {
        logicalKey = repoKey;
      } else {
        logicalKey = `${source.environmentId}\0${row.project ?? row.name ?? ""}`;
      }

      const preferredTitle = matchedProject?.title ?? row.name;
      const customTitle = matchedProject?.hasCustomTitle === true;
      const target =
        row.project !== undefined
          ? { environmentId: source.environmentId, project: row.project }
          : null;
      const targetKey = target ? `${target.environmentId}\0${target.project}` : null;

      const existing = groups.get(logicalKey);
      if (existing) {
        existing.rows.push(row);
        existing.sessionCount += row.sessionCount ?? 0;
        if (customTitle && preferredTitle && !existing.hasCustomTitle) {
          existing.name = preferredTitle;
          existing.hasCustomTitle = true;
        } else if (!existing.name && preferredTitle) {
          existing.name = preferredTitle;
        }
        if (!existing.primaryDetail && row.detail) existing.primaryDetail = row.detail;
        if (!existing.repositoryKey && repoKey) existing.repositoryKey = repoKey;
        if (!existing.labelSet.has(source.label)) {
          existing.labelSet.add(source.label);
          existing.labels.push(source.label);
        }
        if (target && targetKey && !existing.targetKeys.has(targetKey)) {
          existing.targetKeys.add(targetKey);
          existing.targets.push(target);
        }
      } else {
        groups.set(logicalKey, {
          name: preferredTitle,
          hasCustomTitle: customTitle,
          primaryDetail: row.detail,
          ...(repoKey ? { repositoryKey: repoKey } : {}),
          labels: [source.label],
          labelSet: new Set([source.label]),
          targets: target ? [target] : [],
          targetKeys: new Set(targetKey ? [targetKey] : []),
          rows: [row],
          sessionCount: row.sessionCount ?? 0,
        });
      }
    }
  }

  const mergedRows: TokenFlowRow[] = Array.from(groups.values(), (group) => {
    const detail =
      group.labels.length > 1
        ? [group.labels.join(", "), group.repositoryKey ?? group.primaryDetail]
            .filter(Boolean)
            .join(" · ") || null
        : showEnvironmentLabel
          ? [group.labels[0], group.primaryDetail].filter(Boolean).join(" · ") || null
          : group.primaryDetail;
    return {
      ...sumFigures(group.rows),
      ...(group.targets.length > 0
        ? { project: encodeTokenFlowProjectTargets(group.targets) }
        : {}),
      ...(group.repositoryKey ? { repositoryKey: group.repositoryKey } : {}),
      name: group.name,
      detail,
      sessionCount: group.sessionCount,
    };
  }).sort(byUsage);

  const totals = sumFigures(mergedRows);
  const primary = sources[0]!.report;
  const updatedAt = sources.reduce(
    (latest, s) => (s.report.updatedAt > latest ? s.report.updatedAt : latest),
    primary.updatedAt,
  );
  return {
    ...totals,
    rows: mergedRows.slice(offset, offset + TOKEN_FLOW_PAGE_SIZE),
    count: mergedRows.length,
    devices: [],
    trend: [],
    timeZone: primary.timeZone,
    updatedAt,
    stale: sources.some((s) => s.report.stale),
    skippedLogs: sources.reduce((sum, s) => sum + s.report.skippedLogs, 0),
  };
}

function mergeTokenFlowDetailReports(
  sources: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly report: TokenFlowReport;
  }[],
  view: "projects" | "sessions",
  offset: number,
  showEnvironmentLabel: boolean,
): TokenFlowReport | null {
  if (sources.length === 0) return null;
  const decorateRow = (
    row: TokenFlowRow,
    environmentId: EnvironmentId,
    label: string,
  ): TokenFlowRow => {
    const detail = showEnvironmentLabel
      ? [label, row.detail].filter(Boolean).join(" · ")
      : row.detail;
    return {
      ...row,
      detail,
      ...(row.project !== undefined
        ? { project: encodeTokenFlowProjectTargets([{ environmentId, project: row.project }]) }
        : {}),
    };
  };

  if (sources.length === 1) {
    const single = sources[0]!;
    return {
      ...single.report,
      rows: single.report.rows.map((row) => decorateRow(row, single.environmentId, single.label)),
    };
  }

  const seenSessions = new Set<string>();
  const allRows: TokenFlowRow[] = [];
  let totalCount = 0;
  let duplicateCount = 0;
  for (const source of sources) {
    totalCount += source.report.count;
    for (const row of source.report.rows) {
      if (view === "sessions" && row.sessionId) {
        if (seenSessions.has(row.sessionId)) {
          duplicateCount++;
          continue;
        }
        seenSessions.add(row.sessionId);
      }
      allRows.push(decorateRow(row, source.environmentId, source.label));
    }
  }
  allRows.sort(byUsage);
  const totals =
    duplicateCount > 0 ? sumFigures(allRows) : sumFigures(sources.map((s) => s.report));
  const primary = sources[0]!.report;
  const updatedAt = sources.reduce(
    (latest, s) => (s.report.updatedAt > latest ? s.report.updatedAt : latest),
    primary.updatedAt,
  );
  return {
    ...totals,
    rows: allRows.slice(offset, offset + TOKEN_FLOW_PAGE_SIZE),
    count: Math.max(allRows.length, totalCount - duplicateCount),
    devices: [],
    trend: [],
    timeZone: primary.timeZone,
    updatedAt,
    stale: sources.some((s) => s.report.stale),
    skippedLogs: sources.reduce((sum, s) => sum + s.report.skippedLogs, 0),
  };
}

function activeTokenFlowEntries(entries: readonly TokenFlowEnvironmentEntry[]) {
  return entries.filter(
    (entry) =>
      entry.isConnected &&
      entry.canReadDiagnostics &&
      entry.supported &&
      entry.status?.enabled === true &&
      entry.status.compatible === true,
  );
}

function linkedByServer(entries: readonly TokenFlowEnvironmentEntry[]) {
  const groups = new Map<string, TokenFlowEnvironmentEntry[]>();
  for (const entry of activeTokenFlowEntries(entries)) {
    if (entry.status!.account === "local") continue;
    const key = entry.status?.serverUrl ?? "default";
    const list = groups.get(key);
    if (list) list.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
}

export function planTokenFlowPrimaryRequests(
  entries: readonly TokenFlowEnvironmentEntry[],
  days: TokenFlowReportInput["days"],
): readonly TokenFlowReportRequest[] {
  const requests: TokenFlowReportRequest[] = [];
  for (const group of linkedByServer(entries).values()) {
    const primary = group[0];
    if (primary) {
      requests.push({
        environmentId: primary.environmentId,
        input: { view: "cloud", days, offset: 0 },
      });
    }
  }
  return requests;
}

export function planTokenFlowSecondaryRequests(
  entries: readonly TokenFlowEnvironmentEntry[],
  days: TokenFlowReportInput["days"],
  primaryReports: readonly TokenFlowReportEntry[],
): readonly TokenFlowReportRequest[] {
  const requests: TokenFlowReportRequest[] = [];
  for (const group of linkedByServer(entries).values()) {
    const [primary, ...rest] = group;
    if (!primary || rest.length === 0) continue;
    const primaryReport = primaryReports.find((r) => r.environmentId === primary.environmentId);
    if (!primaryReport || primaryReport.isPending) continue;
    const knownDeviceIds = new Set(
      (primaryReport.data?.accountDevices ?? []).map((device) => device.id),
    );
    const hasCatalog = primaryReport.data?.accountDevices !== undefined;
    for (const candidate of rest) {
      const deviceId = candidate.status?.deviceId;
      if (
        primaryReport.data === null ||
        !hasCatalog ||
        !deviceId ||
        !knownDeviceIds.has(deviceId)
      ) {
        requests.push({
          environmentId: candidate.environmentId,
          input: { view: "cloud", days, offset: 0 },
        });
      }
    }
  }
  return requests;
}

interface CloudAccountSource {
  readonly accountKey: string;
  readonly hostEnvironmentId: EnvironmentId;
  readonly baseReport: TokenFlowReport;
  readonly supportsDeviceFilter: boolean;
  readonly devices: readonly TokenFlowAccountDevice[];
  readonly realDeviceIds: Set<string>;
}

function environmentStatusHint(
  entry: TokenFlowEnvironmentEntry | undefined,
  resolve: MFunctionType,
): string | null {
  if (!entry) return null;
  if (!entry.isConnected) return resolve(msg("Offline"));
  if (!entry.canReadDiagnostics) return entry.error;
  if (entry.status?.running) return resolve(msg("Syncing…"));
  if (entry.status?.failed) return resolve(msg("Sync failed. Try again."));
  if (entry.status?.paused) return resolve(msg("Automatic sync paused"));
  return null;
}

function resolveCatalog(
  entries: readonly TokenFlowEnvironmentEntry[],
  baseReports: readonly TokenFlowReportEntry[],
  resolve: MFunctionType,
) {
  const active = activeTokenFlowEntries(entries);
  const byId = new Map(entries.map((entry) => [entry.environmentId, entry]));
  const cloudMap = new Map<string, CloudAccountSource>();
  for (const reportEntry of baseReports) {
    if (!reportEntry.data) continue;
    const env = byId.get(reportEntry.environmentId);
    const accountKey =
      reportEntry.data.accountId ?? `server:${env?.status?.serverUrl ?? reportEntry.environmentId}`;
    const supportsDeviceFilter =
      reportEntry.data.accountDevices !== undefined ||
      reportEntry.data.devices.some((d) => d.deviceId !== undefined);
    const devices: readonly TokenFlowAccountDevice[] =
      reportEntry.data.accountDevices ??
      reportEntry.data.devices.flatMap((row) =>
        row.name
          ? [
              {
                id: row.deviceId ?? row.name,
                name: row.name,
                lastSyncAt: row.lastUsedAt ?? null,
              },
            ]
          : [],
      );
    const realDeviceIds = new Set<string>();
    for (const device of reportEntry.data.accountDevices ?? []) realDeviceIds.add(device.id);
    for (const row of reportEntry.data.devices) {
      if (row.deviceId) realDeviceIds.add(row.deviceId);
    }
    if (env?.status?.deviceId) realDeviceIds.add(env.status.deviceId);

    // Same Token Flow account may be reached via alias hostnames or a server omitting accountId;
    // overlapping cloud device IDs identify the same account.
    const existing =
      cloudMap.get(accountKey) ??
      [...cloudMap.values()].find((source) =>
        [...realDeviceIds].some((id) => source.realDeviceIds.has(id)),
      );
    if (existing) {
      const richer =
        (!existing.supportsDeviceFilter && supportsDeviceFilter) ||
        (!existing.baseReport.accountId && Boolean(reportEntry.data.accountId)) ||
        (existing.baseReport.accountDevices === undefined &&
          reportEntry.data.accountDevices !== undefined);
      if (richer) {
        const mergedIds = new Set([...existing.realDeviceIds, ...realDeviceIds]);
        cloudMap.delete(existing.accountKey);
        cloudMap.set(accountKey, {
          accountKey,
          hostEnvironmentId: reportEntry.environmentId,
          baseReport: reportEntry.data,
          supportsDeviceFilter,
          devices,
          realDeviceIds: mergedIds,
        });
      } else {
        for (const id of realDeviceIds) existing.realDeviceIds.add(id);
      }
      continue;
    }
    cloudMap.set(accountKey, {
      accountKey,
      hostEnvironmentId: reportEntry.environmentId,
      baseReport: reportEntry.data,
      supportsDeviceFilter,
      devices,
      realDeviceIds,
    });
  }

  const cloudAccounts = [...cloudMap.values()];
  const cloudDeviceNames = new Set<string>();
  const deviceOptions: TokenFlowDeviceOption[] = [];
  const claimedEnvironmentIds = new Set<EnvironmentId>();

  for (const account of cloudAccounts) {
    for (const device of account.devices) {
      cloudDeviceNames.add(device.name);
      const match =
        entries.find(
          (e) =>
            !claimedEnvironmentIds.has(e.environmentId) &&
            e.status?.deviceId != null &&
            e.status.deviceId === device.id,
        ) ??
        entries.find(
          (e) =>
            !claimedEnvironmentIds.has(e.environmentId) &&
            e.status != null &&
            e.status.account !== "local" &&
            (e.status.deviceName || e.label) === device.name,
        ) ??
        entries.find(
          (e) =>
            !claimedEnvironmentIds.has(e.environmentId) &&
            (e.status?.deviceName || e.label) === device.name,
        );
      if (match) claimedEnvironmentIds.add(match.environmentId);
      if (account.supportsDeviceFilter) {
        deviceOptions.push({
          key: `cloud:${account.accountKey}:${device.id}`,
          label: device.name,
          cloudDeviceId: device.id,
          accountKey: account.accountKey,
          hostEnvironmentId: account.hostEnvironmentId,
          ...(match ? { localEnvironmentId: match.environmentId } : {}),
          statusText: environmentStatusHint(match, resolve),
        });
      } else if (match && active.some((a) => a.environmentId === match.environmentId)) {
        deviceOptions.push({
          key: `local:${match.environmentId}`,
          label: device.name,
          localEnvironmentId: match.environmentId,
          statusText: environmentStatusHint(match, resolve),
        });
      }
    }
  }

  const unlinkedLocalEntries = active.filter((entry) => {
    if (entry.status!.account !== "local") return false;
    const name = entry.status?.deviceName || entry.label;
    return !cloudDeviceNames.has(name);
  });

  for (const entry of unlinkedLocalEntries) {
    deviceOptions.push({
      key: `local:${entry.environmentId}`,
      label: entry.status?.deviceName || entry.label,
      localEnvironmentId: entry.environmentId,
      statusText: environmentStatusHint(entry, resolve),
    });
  }

  // Fallback for legacy servers whose cloud report returned zero device rows in this window.
  if (deviceOptions.length === 0 && active.length > 0) {
    for (const entry of active) {
      deviceOptions.push({
        key: `local:${entry.environmentId}`,
        label: entry.status?.deviceName || entry.label,
        localEnvironmentId: entry.environmentId,
        statusText: environmentStatusHint(entry, resolve),
      });
    }
  }

  return { active, cloudAccounts, unlinkedLocalEntries, deviceOptions };
}

function resolveSelectedDevice(
  deviceOptions: readonly TokenFlowDeviceOption[],
  selectedDeviceKey: string | null,
  initialMachine?: EnvironmentId,
): TokenFlowDeviceOption | null {
  if (selectedDeviceKey === "__initial__") {
    if (!initialMachine) return null;
    return deviceOptions.find((d) => d.localEnvironmentId === initialMachine) ?? null;
  }
  if (!selectedDeviceKey) return null;
  return deviceOptions.find((d) => d.key === selectedDeviceKey) ?? null;
}

export function planTokenFlowViewRequests(params: {
  readonly entries: readonly TokenFlowEnvironmentEntry[];
  readonly days: TokenFlowReportInput["days"];
  readonly selection: TokenFlowSelection;
  readonly selectedDeviceKey: string | null;
  readonly initialMachine?: EnvironmentId | undefined;
  readonly baseReports: readonly TokenFlowReportEntry[];
  readonly projects?: readonly TokenFlowProjectEntry[] | undefined;
  readonly projectGrouping?: ProjectGroupingSettings | undefined;
  readonly resolve?: MFunctionType;
}) {
  const resolve = params.resolve ?? mFallback;
  const catalog = resolveCatalog(params.entries, params.baseReports, resolve);
  const selectedDevice = resolveSelectedDevice(
    catalog.deviceOptions,
    params.selectedDeviceKey,
    params.initialMachine,
  );
  const { selection, days } = params;
  const { active, cloudAccounts, unlinkedLocalEntries } = catalog;
  const requests: TokenFlowReportRequest[] = [];

  const localDetailEntries = selectedDevice
    ? active.filter(
        (e) => e.environmentId === selectedDevice.localEnvironmentId && e.canReadLocalDetails,
      )
    : active.filter((e) => e.canReadLocalDetails);

  const appendOverviewRequests = (offset: number) => {
    if (selectedDevice) {
      if (selectedDevice.cloudDeviceId && selectedDevice.hostEnvironmentId) {
        requests.push({
          environmentId: selectedDevice.hostEnvironmentId,
          input: {
            view: "cloud",
            days,
            offset,
            deviceId: selectedDevice.cloudDeviceId,
          },
        });
      } else if (selectedDevice.localEnvironmentId) {
        const target = active.find((e) => e.environmentId === selectedDevice.localEnvironmentId);
        if (target) {
          requests.push({
            environmentId: target.environmentId,
            input: { view: "local", days, offset },
          });
        }
      }
      return;
    }
    const totalSources = cloudAccounts.length + unlinkedLocalEntries.length;
    const multi = totalSources > 1;
    const limit = multi ? Math.min(500, offset + TOKEN_FLOW_PAGE_SIZE) : undefined;
    for (const account of cloudAccounts) {
      requests.push({
        environmentId: account.hostEnvironmentId,
        input: {
          view: "cloud",
          days,
          offset: multi ? 0 : offset,
          ...(limit !== undefined ? { limit } : {}),
        },
      });
    }
    for (const entry of unlinkedLocalEntries) {
      requests.push({
        environmentId: entry.environmentId,
        input: {
          view: "local",
          days,
          offset: multi ? 0 : offset,
          ...(limit !== undefined ? { limit } : {}),
        },
      });
    }
  };

  if (selection.view === "bots") {
    if (selection.bot !== undefined) {
      const multi = localDetailEntries.length > 1;
      const limit = multi ? Math.min(500, selection.offset + TOKEN_FLOW_PAGE_SIZE) : undefined;
      for (const entry of localDetailEntries) {
        requests.push({
          environmentId: entry.environmentId,
          input: {
            view: "botSessions",
            days,
            offset: multi ? 0 : selection.offset,
            bot: selection.bot,
            ...(limit !== undefined ? { limit } : {}),
          },
        });
      }
    } else {
      appendOverviewRequests(0);
      for (const entry of localDetailEntries) {
        requests.push({
          environmentId: entry.environmentId,
          input: { view: "bots", days, offset: 0, limit: 500 },
        });
      }
    }
  } else if (selection.view === "projects" || selection.view === "sessions") {
    if (selection.view === "sessions" && selection.project !== undefined) {
      const parsedTargets = parseTokenFlowProjectTargets(selection.project);
      const targets =
        parsedTargets.length > 0
          ? parsedTargets.filter((target) =>
              localDetailEntries.some((entry) => entry.environmentId === target.environmentId),
            )
          : localDetailEntries[0]
            ? [{ environmentId: localDetailEntries[0].environmentId, project: selection.project }]
            : [];
      const multi = targets.length > 1;
      const limit = multi ? Math.min(500, selection.offset + TOKEN_FLOW_PAGE_SIZE) : undefined;
      for (const target of targets) {
        requests.push({
          environmentId: target.environmentId,
          input: {
            view: "sessions",
            days,
            offset: multi ? 0 : selection.offset,
            project: target.project,
            ...(limit !== undefined ? { limit } : {}),
          },
        });
      }
    } else {
      const multi = localDetailEntries.length > 1;
      const limit = multi ? Math.min(500, selection.offset + TOKEN_FLOW_PAGE_SIZE) : undefined;
      for (const entry of localDetailEntries) {
        requests.push({
          environmentId: entry.environmentId,
          input: {
            view: selection.view,
            days,
            offset: multi ? 0 : selection.offset,
            ...(limit !== undefined ? { limit } : {}),
          },
        });
      }
    }
  } else {
    appendOverviewRequests(selection.offset);
  }

  return {
    ...catalog,
    selectedDevice,
    localDetailEntries,
    requests,
  };
}

function sameRequest(a: TokenFlowReportInput, b: TokenFlowReportInput) {
  return (
    a.view === b.view &&
    a.days === b.days &&
    a.offset === b.offset &&
    a.limit === b.limit &&
    a.project === b.project &&
    a.bot === b.bot &&
    a.deviceId === b.deviceId
  );
}

function mergeTokenFlowBotsReports(
  overview: TokenFlowReport | null,
  localReports: readonly TokenFlowReport[],
  offset: number,
): TokenFlowReport | null {
  if (!overview && localReports.length === 0) return null;
  const localByBot = new Map<
    string,
    {
      row: TokenFlowRow;
      rows: Figures[];
      sessionCount: number;
      lastUsedAt?: string;
    }
  >();
  for (const report of localReports) {
    for (const row of report.rows) {
      const key = row.bot ?? `${row.agent ?? ""}\0${row.name ?? ""}`;
      const existing = localByBot.get(key);
      if (existing) {
        existing.rows.push(row);
        existing.sessionCount += row.sessionCount ?? 0;
        if (row.lastUsedAt && (!existing.lastUsedAt || row.lastUsedAt > existing.lastUsedAt)) {
          existing.lastUsedAt = row.lastUsedAt;
        }
      } else {
        localByBot.set(key, {
          row,
          rows: [row],
          sessionCount: row.sessionCount ?? 0,
          ...(row.lastUsedAt ? { lastUsedAt: row.lastUsedAt } : {}),
        });
      }
    }
  }

  const combined = new Map<string, TokenFlowRow>();
  for (const row of overview?.bots ?? []) {
    const key = row.bot ?? `${row.agent ?? ""}\0${row.name ?? ""}`;
    const local = localByBot.get(key);
    if (local) {
      const localTotals = sumFigures(local.rows);
      const fresherLocal = localTotals.tokens > row.tokens ? localTotals : row;
      combined.set(key, {
        ...row,
        ...fresherLocal,
        name: row.name || local.row.name,
        detail:
          local.row.detail && (!row.detail || local.row.detail.length > row.detail.length)
            ? local.row.detail
            : row.detail,
        ...(local.sessionCount > 0 ? { sessionCount: local.sessionCount } : {}),
        ...(local.lastUsedAt ? { lastUsedAt: local.lastUsedAt } : {}),
      });
      localByBot.delete(key);
    } else {
      combined.set(key, row);
    }
  }

  for (const [key, local] of localByBot) {
    combined.set(key, {
      ...local.row,
      ...sumFigures(local.rows),
      ...(local.sessionCount > 0 ? { sessionCount: local.sessionCount } : {}),
      ...(local.lastUsedAt ? { lastUsedAt: local.lastUsedAt } : {}),
    });
  }

  const allBots = [...combined.values()].sort(byUsage);
  const totals = sumFigures(allBots);
  const fallbackTimeZone = overview?.timeZone ?? localReports[0]?.timeZone ?? "UTC";
  const allUpdated = [
    ...(overview ? [overview.updatedAt] : []),
    ...localReports.map((r) => r.updatedAt),
  ];
  const updatedAt = allUpdated.reduce(
    (latest, ts) => (ts > latest ? ts : latest),
    allUpdated[0] ?? "",
  );

  return {
    ...totals,
    rows: allBots.slice(offset, offset + TOKEN_FLOW_PAGE_SIZE),
    count: allBots.length,
    devices: [],
    bots: allBots,
    trend: [],
    timeZone: fallbackTimeZone,
    updatedAt,
    stale: Boolean(overview?.stale || localReports.some((r) => r.stale)),
    skippedLogs: localReports.reduce((sum, r) => sum + r.skippedLogs, 0),
  };
}

export function resolveUnifiedTokenFlow(params: {
  readonly entries: readonly TokenFlowEnvironmentEntry[];
  readonly days: TokenFlowReportInput["days"];
  readonly selection: TokenFlowSelection;
  readonly selectedDeviceKey: string | null;
  readonly initialMachine?: EnvironmentId | undefined;
  readonly baseReports: readonly TokenFlowReportEntry[];
  readonly viewReports: readonly TokenFlowReportEntry[];
  readonly projects?: readonly TokenFlowProjectEntry[] | undefined;
  readonly projectGrouping?: ProjectGroupingSettings | undefined;
  readonly resolve?: MFunctionType;
}) {
  const resolve = params.resolve ?? mFallback;
  const plan = planTokenFlowViewRequests(params);
  const { entries, selection, days, baseReports, viewReports } = params;
  const { active, deviceOptions, selectedDevice, localDetailEntries, requests } = plan;
  const byId = new Map(entries.map((e) => [e.environmentId, e]));

  const findReport = (req: TokenFlowReportRequest) =>
    viewReports.find(
      (r) => r.environmentId === req.environmentId && sameRequest(r.input, req.input),
    ) ??
    baseReports.find(
      (r) => r.environmentId === req.environmentId && sameRequest(r.input, req.input),
    );

  const matched = requests.map((req) => ({ req, entry: findReport(req) }));
  let report: TokenFlowReport | null = null;
  if (selection.view === "bots") {
    if (selection.bot !== undefined) {
      const ready = matched.flatMap(({ req, entry }) => {
        if (!entry?.data) return [];
        const env = byId.get(req.environmentId);
        return [
          {
            environmentId: req.environmentId,
            label: env?.status?.deviceName || env?.label || req.environmentId,
            report: entry.data,
          },
        ];
      });
      report = mergeTokenFlowDetailReports(
        ready,
        "sessions",
        selection.offset,
        localDetailEntries.length > 1,
      );
    } else {
      const overviewReady = matched
        .filter(({ req }) => req.input.view === "cloud" || req.input.view === "local")
        .flatMap(({ req, entry }) => {
          if (!entry?.data) return [];
          const env = byId.get(req.environmentId);
          return [
            {
              report: entry.data,
              deviceLabel: env?.status?.deviceName || env?.label || req.environmentId,
              localKey: `local:${req.environmentId}`,
              isLocal: req.input.view === "local",
            },
          ];
        });
      const localBotReports = matched
        .filter(({ req }) => req.input.view === "bots")
        .flatMap(({ entry }) => (entry?.data ? [entry.data] : []));
      const overviewReport = mergeTokenFlowOverviewReports(overviewReady, 0, days);
      report = mergeTokenFlowBotsReports(overviewReport, localBotReports, selection.offset);
    }
  } else if (selection.view === "projects" || selection.view === "sessions") {
    const ready = matched.flatMap(({ req, entry }) => {
      if (!entry?.data) return [];
      const env = byId.get(req.environmentId);
      return [
        {
          environmentId: req.environmentId,
          label: env?.status?.deviceName || env?.label || req.environmentId,
          report: entry.data,
        },
      ];
    });
    report =
      selection.view === "projects"
        ? mergeTokenFlowProjectReports(
            ready,
            selection.offset,
            localDetailEntries.length > 1,
            params.projects,
            params.projectGrouping,
          )
        : mergeTokenFlowDetailReports(
            ready,
            "sessions",
            selection.offset,
            localDetailEntries.length > 1,
          );
  } else {
    const ready = matched.flatMap(({ req, entry }) => {
      if (!entry?.data) return [];
      const env = byId.get(req.environmentId);
      return [
        {
          report: entry.data,
          deviceLabel: env?.status?.deviceName || env?.label || req.environmentId,
          localKey: `local:${req.environmentId}`,
          isLocal: req.input.view === "local",
        },
      ];
    });
    report = mergeTokenFlowOverviewReports(ready, selection.offset, days);
  }

  const hasBots =
    selection.view === "bots" ||
    (report?.bots?.length ?? 0) > 0 ||
    baseReports.some((r) => (r.data?.bots?.length ?? 0) > 0) ||
    viewReports.some((r) => (r.data?.bots?.length ?? 0) > 0);

  const statusesPending =
    active.length === 0 &&
    entries.some((e) => e.isConnected && e.canReadDiagnostics && e.supported && e.statusPending);
  const basePending = baseReports.some((r) => r.isPending && r.data === null);
  const overviewMatched =
    selection.view === "bots" && selection.bot === undefined
      ? matched.filter(({ req }) => req.input.view === "cloud" || req.input.view === "local")
      : matched;
  const viewPending = overviewMatched.some(
    ({ entry }) => !entry || (entry.isPending && !entry.data),
  );
  const initialLocalScan =
    active.length > 0 &&
    active.every((e) => e.status?.account === "local" && e.status.running && !e.status.scannedAt);
  const isPending =
    report === null &&
    (statusesPending ||
      basePending ||
      (overviewMatched.length > 0 && viewPending) ||
      initialLocalScan);

  const reportError =
    overviewMatched.find(({ entry }) => entry?.error !== null)?.entry?.error ??
    (active.some((e) => e.status?.account !== "local")
      ? (baseReports.find((r) => r.error !== null)?.error ?? null)
      : null);
  const statusError =
    active.length === 0 ? (entries.find((e) => e.statusError !== null)?.statusError ?? null) : null;
  const error = reportError ?? statusError;

  const isSyncing = selectedDevice?.localEnvironmentId
    ? byId.get(selectedDevice.localEnvironmentId)?.status?.running === true
    : active.some((e) => e.status?.running === true);

  const syncEnvironmentIds: EnvironmentId[] = selectedDevice
    ? selectedDevice.localEnvironmentId &&
      active.some((e) => e.environmentId === selectedDevice.localEnvironmentId && e.canManage)
      ? [selectedDevice.localEnvironmentId]
      : []
    : active.filter((e) => e.canManage).map((e) => e.environmentId);

  const settingsEnvironmentId =
    selectedDevice?.localEnvironmentId ??
    active[0]?.environmentId ??
    entries.find((e) => e.supported)?.environmentId;

  const activityText =
    active.length === 0
      ? null
      : isSyncing
        ? resolve(msg("Syncing…"))
        : selectedDevice?.localEnvironmentId && byId.get(selectedDevice.localEnvironmentId)?.status
          ? tokenFlowActivity(byId.get(selectedDevice.localEnvironmentId)!.status!, resolve)
          : active.some((e) => e.status?.failed)
            ? resolve(msg("Sync failed. Try again."))
            : active.every((e) => e.status?.paused)
              ? resolve(msg("Automatic sync paused"))
              : active.some((e) => e.status?.account !== "local")
                ? resolve(msg("Automatic sync on"))
                : resolve(msg("Local only"));

  const emptyState:
    | null
    | { readonly kind: "no-environments" }
    | { readonly kind: "offline" }
    | { readonly kind: "permission"; readonly message: string }
    | { readonly kind: "unsupported" }
    | { readonly kind: "setup"; readonly environmentId?: EnvironmentId } =
    active.length > 0 || statusesPending
      ? null
      : entries.length === 0
        ? { kind: "no-environments" }
        : entries.every((e) => !e.isConnected)
          ? { kind: "offline" }
          : entries.some((e) => e.isConnected && !e.canReadDiagnostics) &&
              !entries.some((e) => e.isConnected && e.canReadDiagnostics)
            ? {
                kind: "permission",
                message:
                  entries.find((e) => e.isConnected && e.error)?.error ??
                  resolve(msg("This connection does not have access to diagnostics and usage.")),
              }
            : !entries.some((e) => e.isConnected && e.supported)
              ? { kind: "unsupported" }
              : {
                  kind: "setup",
                  ...(settingsEnvironmentId ? { environmentId: settingsEnvironmentId } : {}),
                };

  return {
    activeEntries: active,
    deviceOptions,
    selectedDevice,
    hasLocalDetails: localDetailEntries.length > 0,
    hasBots,
    requests,
    report,
    isPending,
    isSyncing,
    error,
    activityText,
    syncEnvironmentIds,
    settingsEnvironmentId,
    emptyState,
    matchDeviceForRow: (row: TokenFlowRow): TokenFlowDeviceOption | undefined =>
      deviceOptions.find(
        (d) =>
          (row.deviceId !== undefined &&
            (d.cloudDeviceId === row.deviceId || d.key === row.deviceId)) ||
          (row.name !== null && d.label === row.name),
      ),
  };
}

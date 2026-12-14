import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  TOKEN_FLOW_PAGE_SIZE,
  type EnvironmentId,
  type TokenFlowReport,
  type TokenFlowReportInput,
  type TokenFlowRow,
} from "@renaissancemind/contracts";
import {
  tokenFlowActivity,
  tokenFlowFigures,
  tokenFlowViews,
  type TokenFlowSelection,
} from "@renaissancemind/client-runtime/state/token-flow";
import {
  formatCount,
  formatTokens,
  formatUsd,
  formatDayShort,
  formatUsageTimestamp,
} from "@renaissancemind/shared/usageFormat";
import { useGT, useLocale, useMessages } from "gt-react";
import { ChevronRightIcon, Settings2Icon } from "lucide-react";
import { useState } from "react";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useEnvironmentQuery, formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { useEnvironmentScope } from "../../state/session";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { resolveHour12 } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { TokenFlowDashboard } from "./TokenFlowDashboard";

type Days = TokenFlowReportInput["days"];

export function TokenFlowPanel({
  environment,
  days,
}: {
  environment: EnvironmentUsageStatus;
  days: Days;
}) {
  const { environmentId, label, isConnected, canReadDiagnostics } = environment;
  const gt = useGT();
  const m = useMessages();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const supported = config?.environment.capabilities.tokenFlow;
  const query = useEnvironmentQuery(
    supported && isConnected && canReadDiagnostics
      ? serverEnvironment.tokenFlowStatus({ environmentId, input: {} })
      : null,
    m,
  );
  const manage = useAtomCommand(serverEnvironment.manageTokenFlow, { reportFailure: false });
  const allowed = useAtomValue(serverEnvironment.manageTokenFlow.permissionAtom(environmentId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sync = async () => {
    setBusy(true);
    const result = await manage({ environmentId, input: { action: "sync" } });
    setError(result._tag === "Failure" ? formatEnvironmentQueryError(result.cause, m) : null);
    setBusy(false);
    query.refresh();
  };
  const status = query.data;
  const active = status?.enabled && status.compatible;
  const settings = <Link to="/settings/token-flow" search={{ machine: environmentId }} />;
  return (
    <section className="min-w-0 space-y-4" aria-label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 truncate text-base font-semibold">{label}</h2>
        {active && (
          <span className="text-xs text-muted-foreground" role="status">
            {tokenFlowActivity(status, m)}
          </span>
        )}
        <div className="ms-auto flex gap-1">
          {active && allowed && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || status.running}
              onClick={() => void sync()}
            >
              {gt("Sync now")}
            </Button>
          )}
          {supported && (
            <Button size="sm" variant="ghost" render={settings}>
              <Settings2Icon />
              {gt("Settings")}
            </Button>
          )}
        </div>
      </div>
      {(error || query.error) && (
        <p className="text-sm text-destructive" role="alert">
          {error || query.error}
        </p>
      )}
      {!isConnected || !canReadDiagnostics || !supported || !status ? (
        <p className="text-sm text-muted-foreground">
          {!isConnected
            ? gt("Offline")
            : !canReadDiagnostics
              ? environment.error
              : !supported
                ? gt("Update this server to use Token Flow.")
                : query.isPending
                  ? gt("Checking CLI…")
                  : null}
        </p>
      ) : !active ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
          <h3 className="font-semibold">{gt("Token Flow")}</h3>
          <p className="max-w-sm text-sm text-muted-foreground">
            {gt(
              "Explore usage by model and device, then drill into local Codex projects and sessions.",
            )}
          </p>
          <Button size="sm" render={settings}>
            {gt("Set up Token Flow")}
          </Button>
        </div>
      ) : status.running && !status.scannedAt ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{gt("Loading usage…")}</p>
      ) : (
        <Dashboard environmentId={environmentId} days={days} linked={status.account !== "local"} />
      )}
    </section>
  );
}

function Dashboard({
  environmentId,
  days,
  linked,
}: {
  environmentId: EnvironmentId;
  days: Days;
  linked: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const timestamp = usePrimarySettings((s) => s.timestampFormat);
  const files = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const threads = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const options = tokenFlowViews(linked, files && threads, m);
  const [selection, select] = useState<TokenFlowSelection>({ view: "local", offset: 0 });
  const { view, project, offset } = selection;
  const details = view === "projects" || view === "sessions";
  const [range, setRange] = useState(days);
  if (range !== days) {
    setRange(days);
    select({ ...selection, offset: 0 });
  }
  if (!options.some((option) => option.value === view)) select({ view: "local", offset: 0 });
  const query = useEnvironmentQuery(
    serverEnvironment.tokenFlowReport({
      environmentId,
      input: {
        days,
        view,
        offset,
        ...(project !== undefined ? { project } : {}),
      },
    }),
    m,
  );
  const data = query.data;
  const [failed, setFailed] = useState(false);
  const showFallback = () => setFailed(true);
  const showDashboard = data?.dashboard !== undefined && !failed;
  const heading =
    view === "sessions" ? gt("Sessions") : view === "projects" ? gt("Projects") : gt("Models");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-full overflow-x-auto">
          <ToggleGroup
            aria-label={gt("Token Flow view")}
            value={[view]}
            onValueChange={(values) => {
              const choice = options.find((item) => item.value === values[0]);
              if (choice) select({ view: choice.value, offset: 0 });
            }}
          >
            {options.map((item) => (
              <Toggle key={item.value} value={item.value}>
                {item.label}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
        {data && (
          <span className="text-xs text-muted-foreground">
            {[
              data.stale && gt("Cached"),
              formatUsageTimestamp(data.updatedAt, data.timeZone, resolveHour12(timestamp), locale),
              data.timeZone,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      {details && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {project && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => select({ view: "projects", offset: 0 })}
            >
              {gt("All projects")}
            </Button>
          )}
          {selection.projectName && (
            <span className="font-medium text-foreground">{selection.projectName}</span>
          )}
          {gt(
            "Codex on this environment only. Project paths and session names stay out of cloud sync.",
          )}
        </div>
      )}
      {query.error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 text-sm text-destructive"
        >
          {query.error}
          <Button size="sm" variant="outline" onClick={query.refresh}>
            {gt("Retry")}
          </Button>
        </div>
      )}
      {!data ? (
        query.isPending && (
          <p className="py-8 text-center text-sm text-muted-foreground">{gt("Loading usage…")}</p>
        )
      ) : (
        <>
          {data.stale && (
            <p role="status" className="text-sm text-muted-foreground">
              {gt("Refresh failed. Showing the last saved report.")}
            </p>
          )}
          {data.skippedLogs > 0 && (
            <p className="text-xs text-muted-foreground">
              {gt("Logs with skipped records: {count}", { count: data.skippedLogs })}
            </p>
          )}
          {data.unpriced && (
            <p className="text-xs text-muted-foreground">
              {gt("Some tokens have no price and are excluded from cost.")}
            </p>
          )}
          {showDashboard ? (
            <TokenFlowDashboard report={data} onFailure={showFallback} />
          ) : (
            <dl className="grid grid-cols-2 gap-4 rounded-xl border bg-muted/20 p-4 sm:grid-cols-4">
              {tokenFlowFigures(data, locale, m).map((item) => (
                <div key={item.label}>
                  <dt className="text-xs text-muted-foreground">{item.label}</dt>
                  <dd className="mt-1 text-lg font-semibold tracking-tight tabular-nums wrap-anywhere sm:text-xl">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {!showDashboard && data.trend.length > 1 && <DailyTrend report={data} />}
          {view === "cloud" && data.devices.length > 0 && (
            <Breakdown
              timeZone={data.timeZone}
              heading={gt("Devices")}
              rows={data.devices}
              total={data.tokens}
            />
          )}
          <Breakdown
            timeZone={data.timeZone}
            heading={heading}
            rows={data.rows}
            total={data.tokens}
            onSelect={(row) => {
              if (row.project)
                select({
                  view: "sessions",
                  project: row.project,
                  projectName: row.name ?? gt("Unknown project"),
                  offset: 0,
                });
            }}
          />
          {(data.count > TOKEN_FLOW_PAGE_SIZE || offset > 0) && (
            <div className="flex items-center justify-end gap-2 text-xs tabular-nums">
              <Button
                size="xs"
                variant="outline"
                disabled={!offset}
                onClick={() =>
                  select({ ...selection, offset: Math.max(0, offset - TOKEN_FLOW_PAGE_SIZE) })
                }
              >
                {gt("Previous")}
              </Button>
              {gt("{start}–{end} of {count}", {
                start: offset + 1,
                end: offset + data.rows.length,
                count: data.count,
              })}
              <Button
                size="xs"
                variant="outline"
                disabled={offset + data.rows.length >= data.count}
                onClick={() => select({ ...selection, offset: offset + TOKEN_FLOW_PAGE_SIZE })}
              >
                {gt("Next")}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function DailyTrend({ report }: { report: TokenFlowReport }) {
  const gt = useGT();
  const locale = useLocale();
  const peak = Math.max(1, ...report.trend.map((day) => day.tokens));
  const first = report.trend[0];
  const last = report.trend.at(-1);
  if (!first || !last) return null;
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-medium">{gt("Daily tokens")}</figcaption>
      <div className="flex h-28 items-end justify-around gap-px border-b bg-linear-to-t from-muted/25 to-transparent sm:gap-1">
        {report.trend.map((day) => {
          const label = [
            formatDayShort(day.date, locale),
            formatCount(day.tokens, locale),
            formatUsd(day.cost, locale),
          ].join(" · ");
          return (
            <Tooltip key={day.date}>
              <TooltipTrigger
                render={
                  <div className="flex h-full min-w-0 flex-1 items-end justify-center hover:bg-muted/60" />
                }
              >
                <span className="sr-only">{label}</span>
                <div
                  className="w-full max-w-12 rounded-t-sm bg-info/80"
                  style={{ height: day.tokens ? Math.max(2, (100 * day.tokens) / peak) + "%" : 0 }}
                />
              </TooltipTrigger>
              <TooltipPopup>{label}</TooltipPopup>
            </Tooltip>
          );
        })}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{formatDayShort(first.date, locale)}</span>
        <span>{formatDayShort(last.date, locale)}</span>
      </div>
    </figure>
  );
}

function Breakdown({
  timeZone,
  heading,
  rows,
  total,
  onSelect,
}: {
  timeZone: string;
  heading: string;
  rows: readonly TokenFlowRow[];
  total: number;
  onSelect?: (row: TokenFlowRow) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const timestamp = usePrimarySettings((s) => s.timestampFormat);
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] items-center gap-2 border-b py-2 text-right text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_6rem_6rem_6rem]">
        <h3 className="text-left text-sm font-medium text-foreground">{heading}</h3>
        <span className="hidden sm:block">{gt("Cache read")}</span>
        <span>{gt("Tokens")}</span>
        <span>{gt("Cost")}</span>
      </div>
      {!rows.length && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {gt("No usage in this period.")}
        </p>
      )}
      {rows.map((row, index) => {
        const detail = [
          row.sessionCount !== undefined &&
            gt("{count, plural, one {{count} session} other {{count} sessions}}", {
              count: row.sessionCount,
            }),
          row.detail,
          row.lastUsedAt &&
            formatUsageTimestamp(row.lastUsedAt, timeZone, resolveHour12(timestamp), locale),
        ]
          .filter(Boolean)
          .join(" · ");
        const name =
          row.name ||
          (row.sessionCount !== undefined ? gt("Unknown project") : gt("Unknown session"));
        const content = (
          <>
            <div className="min-w-0 text-left">
              <div className="flex items-center gap-1">
                <span className="truncate font-medium">{name}</span>
                {row.sessionCount !== undefined && <ChevronRightIcon className="size-3 shrink-0" />}
              </div>
              {detail && <div className="truncate text-xs text-muted-foreground">{detail}</div>}
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-info/70"
                  style={{ width: total ? (100 * row.tokens) / total + "%" : 0 }}
                />
              </div>
            </div>
            <span className="hidden text-muted-foreground sm:block">
              {formatTokens(row.cached)}
            </span>
            <span>{formatTokens(row.tokens)}</span>
            <span>{row.cost === null ? "–" : formatUsd(row.cost, locale)}</span>
          </>
        );
        const classes =
          "grid w-full grid-cols-[minmax(0,1fr)_5rem_5rem] items-center gap-2 border-b border-border/60 py-2.5 text-right text-sm tabular-nums sm:grid-cols-[minmax(0,1fr)_6rem_6rem_6rem]";
        const key = row.sessionId ?? index;
        return (
          <Tooltip key={key}>
            <TooltipTrigger
              render={
                row.sessionCount !== undefined && onSelect ? (
                  <button
                    type="button"
                    className={classes + " cursor-pointer hover:bg-muted/50"}
                    onClick={() => onSelect(row)}
                  />
                ) : (
                  <div className={classes} />
                )
              }
            >
              {content}
            </TooltipTrigger>
            <TooltipPopup>
              <div className="max-w-sm space-y-1 wrap-anywhere">
                <div className="font-medium">{name}</div>
                {detail && <div>{detail}</div>}
                {row.sessionId && <div>{row.sessionId}</div>}
                <div>
                  {gt("Tokens")} {formatCount(row.tokens, locale)} · {gt("Cache read")}{" "}
                  {formatCount(row.cached, locale)} · {gt("Output")}{" "}
                  {formatCount(row.output, locale)}
                </div>
              </div>
            </TooltipPopup>
          </Tooltip>
        );
      })}
    </div>
  );
}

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
import { selectProjectGroupingSettings } from "@renaissancemind/client-runtime/state/project-grouping";
import {
  planTokenFlowPrimaryRequests,
  planTokenFlowSecondaryRequests,
  planTokenFlowViewRequests,
  resolveUnifiedTokenFlow,
  tokenFlowFigures,
  tokenFlowViews,
  type TokenFlowEnvironmentEntry,
  type TokenFlowReportEntry,
  type TokenFlowSelection,
} from "@renaissancemind/client-runtime/state/token-flow";
import {
  formatCount,
  formatDayShort,
  formatTokens,
  formatUsageTimestamp,
  formatUsd,
} from "@renaissancemind/shared/usageFormat";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, Settings2Icon } from "lucide-react";
import { useState } from "react";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useProjects } from "../../state/entities";
import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentsWithScope } from "../../state/session";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { resolveHour12 } from "../../timestampFormat";
import { Button, InlineButton } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { WorkspaceBreadcrumbText } from "../WorkspaceBreadcrumb";
import { TokenFlowDashboard } from "./TokenFlowDashboard";

type Days = TokenFlowReportInput["days"];

export function useUnifiedTokenFlow({
  environments,
  days,
  enabled,
  initialMachine,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly days: Days;
  readonly enabled: boolean;
  readonly initialMachine?: EnvironmentId | undefined;
}) {
  const m = useMessages();
  const projects = useProjects();
  const projectGrouping = useClientSettings(selectProjectGroupingSettings);
  const filesEnvironments = useEnvironmentsWithScope(environments, AuthFilesystemReadScope);
  const threadsEnvironments = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string | null>(() =>
    initialMachine ? "__initial__" : null,
  );
  const [selection, setSelection] = useState<TokenFlowSelection>({ view: "overview", offset: 0 });
  const [range, setRange] = useState(days);
  if (range !== days) {
    setRange(days);
    setSelection({ ...selection, offset: 0 });
  }

  const readableConnectedIds = enabled
    ? environments
        .filter((environment) => environment.isConnected && environment.canReadDiagnostics)
        .map((environment) => environment.environmentId)
    : [];
  const statusesMap = useAtomValue(
    serverEnvironment.tokenFlowStatuses(JSON.stringify(readableConnectedIds)),
  );

  const entries: TokenFlowEnvironmentEntry[] = environments.map((environment) => {
    const info = statusesMap.get(environment.environmentId);
    const canReadLocalDetails =
      filesEnvironments.has(environment.environmentId) &&
      threadsEnvironments.has(environment.environmentId);
    return {
      environmentId: environment.environmentId,
      label: environment.label,
      isConnected: environment.isConnected,
      canReadDiagnostics: environment.canReadDiagnostics,
      canReadLocalDetails,
      supported: info?.supported ?? true,
      canManage: info?.canManage ?? false,
      error: environment.error,
      status: info?.status ?? null,
      statusPending: info?.isPending ?? false,
      statusError: info?.cause ? formatEnvironmentQueryError(info.cause, m) : null,
    };
  });

  const primaryRequests = enabled ? planTokenFlowPrimaryRequests(entries, days) : [];
  const rawPrimaryReports = useAtomValue(
    serverEnvironment.tokenFlowReports(JSON.stringify(primaryRequests)),
  );
  const primaryReports: TokenFlowReportEntry[] = rawPrimaryReports.map((item) => ({
    environmentId: item.environmentId,
    input: item.input,
    data: item.data,
    isPending: item.isPending,
    error: item.cause ? formatEnvironmentQueryError(item.cause, m) : null,
  }));

  const secondaryRequests = enabled
    ? planTokenFlowSecondaryRequests(entries, days, primaryReports)
    : [];
  const rawSecondaryReports = useAtomValue(
    serverEnvironment.tokenFlowReports(JSON.stringify(secondaryRequests)),
  );
  const secondaryReports: TokenFlowReportEntry[] = rawSecondaryReports.map((item) => ({
    environmentId: item.environmentId,
    input: item.input,
    data: item.data,
    isPending: item.isPending,
    error: item.cause ? formatEnvironmentQueryError(item.cause, m) : null,
  }));
  const baseReports = [...primaryReports, ...secondaryReports];

  const viewPlan = enabled
    ? planTokenFlowViewRequests({
        entries,
        days,
        selection,
        selectedDeviceKey,
        initialMachine,
        baseReports,
        projects,
        projectGrouping,
        resolve: m,
      })
    : null;
  const rawViewReports = useAtomValue(
    serverEnvironment.tokenFlowReports(JSON.stringify(viewPlan?.requests ?? [])),
  );
  const viewReports: TokenFlowReportEntry[] = rawViewReports.map((item) => ({
    environmentId: item.environmentId,
    input: item.input,
    data: item.data,
    isPending: item.isPending,
    error: item.cause ? formatEnvironmentQueryError(item.cause, m) : null,
  }));

  const unified = resolveUnifiedTokenFlow({
    entries,
    days,
    selection,
    selectedDeviceKey,
    initialMachine,
    baseReports,
    viewReports,
    projects,
    projectGrouping,
    resolve: m,
  });

  if (
    !unified.hasLocalDetails &&
    (selection.view === "projects" || selection.view === "sessions")
  ) {
    setSelection({ view: "overview", offset: 0 });
  } else if (!unified.hasLocalDetails && selection.view === "bots" && selection.bot !== undefined) {
    setSelection({ view: "bots", offset: 0 });
  }

  const manage = useAtomCommand(serverEnvironment.manageTokenFlow, { reportFailure: false });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const selectDevice = (nextKey: string | null) => {
    setSelectedDeviceKey(nextKey);
    setSelection((current) => ({
      view: current.view === "sessions" && current.project ? "projects" : current.view,
      offset: 0,
    }));
  };

  const refresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setSyncError(null);
    const results = await Promise.all(
      unified.syncEnvironmentIds.map((environmentId) =>
        manage({ environmentId, input: { action: "sync" } }),
      ),
    );
    const failure = results.find((result) => result._tag === "Failure");
    setSyncError(
      failure?._tag === "Failure" ? formatEnvironmentQueryError(failure.cause, m) : null,
    );
    for (const environmentId of readableConnectedIds) {
      appAtomRegistry.refresh(serverEnvironment.tokenFlowStatus({ environmentId, input: {} }));
    }
    for (const req of [...primaryRequests, ...secondaryRequests, ...(viewPlan?.requests ?? [])]) {
      appAtomRegistry.refresh(serverEnvironment.tokenFlowReport(req));
    }
    setIsRefreshing(false);
  };

  return {
    ...unified,
    selection,
    setSelection,
    selectDevice,
    isRefreshing,
    syncError,
    refresh,
  };
}

export type UnifiedTokenFlowState = ReturnType<typeof useUnifiedTokenFlow>;

export function TokenFlowDeviceFilter({
  state,
  onOpenSettings,
}: {
  readonly state: UnifiedTokenFlowState;
  readonly onOpenSettings: () => void;
}) {
  const gt = useGT();
  const label = state.selectedDevice ? state.selectedDevice.label : gt("All devices");
  return (
    <Menu>
      <MenuTrigger render={<InlineButton />} className="group/usage-environment min-w-0 max-w-full">
        <WorkspaceBreadcrumbText>{label}</WorkspaceBreadcrumbText>
        <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
          <ChevronDownIcon
            className="size-3.5 opacity-60 transition-opacity group-hover/usage-environment:opacity-100 group-focus-visible/usage-environment:opacity-100 group-data-popup-open/usage-environment:opacity-100"
            aria-hidden
          />
        </span>
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuCheckboxItem
          checked={state.selectedDevice === null}
          closeOnClick
          onCheckedChange={() => state.selectDevice(null)}
        >
          <T>All devices</T>
        </MenuCheckboxItem>
        {state.deviceOptions.length > 0 ? <MenuSeparator /> : null}
        {state.deviceOptions.map((device) => (
          <MenuCheckboxItem
            key={device.key}
            checked={state.selectedDevice?.key === device.key}
            closeOnClick
            onCheckedChange={(checked) => state.selectDevice(checked ? device.key : null)}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{device.label}</span>
              {device.statusText ? (
                <span className="shrink-0 text-xs text-muted-foreground">{device.statusText}</span>
              ) : null}
            </span>
          </MenuCheckboxItem>
        ))}
        <MenuSeparator />
        <MenuItem onClick={onOpenSettings}>
          <Settings2Icon aria-hidden />
          <T>Token Flow settings</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function TokenFlowPanel({ state }: { readonly state: UnifiedTokenFlowState }) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const timestamp = usePrimarySettings((s) => s.timestampFormat);
  const [failed, setFailed] = useState(false);
  const showFallback = () => setFailed(true);

  const settingsLink = (
    <Link
      to="/settings/token-flow"
      search={state.settingsEnvironmentId ? { machine: state.settingsEnvironmentId } : {}}
    />
  );

  if (state.emptyState) {
    if (state.emptyState.kind === "setup") {
      return (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
          <h3 className="font-semibold">{gt("Token Flow")}</h3>
          <p className="max-w-sm text-sm text-muted-foreground">
            {gt(
              "Explore usage by model and device, then drill into local Codex projects and sessions.",
            )}
          </p>
          <Button size="sm" render={settingsLink}>
            {gt("Set up Token Flow")}
          </Button>
        </div>
      );
    }
    const text =
      state.emptyState.kind === "no-environments"
        ? gt("Connect an environment to see usage.")
        : state.emptyState.kind === "offline"
          ? gt("Offline")
          : state.emptyState.kind === "unsupported"
            ? gt("Update this server to use Token Flow.")
            : state.emptyState.message;
    return <p className="text-sm text-muted-foreground">{text}</p>;
  }

  const options = tokenFlowViews(state.hasLocalDetails, m, state.hasBots);
  const { selection, setSelection, report: data } = state;
  const { view, bot, project, offset } = selection;
  const codexDetails = view === "projects" || view === "sessions";
  const botDetails = view === "bots" && (bot !== undefined || state.hasLocalDetails);
  const showDashboard = view === "overview" && data?.dashboard !== undefined && !failed;
  const heading =
    view === "sessions" || (view === "bots" && bot !== undefined)
      ? gt("Sessions")
      : view === "projects"
        ? gt("Projects")
        : view === "bots"
          ? gt("Bots")
          : gt("Models");
  const errorText = state.syncError ?? state.error;

  return (
    <section className="min-w-0 space-y-4" aria-label={gt("Token Flow")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full flex-wrap items-center gap-2 overflow-x-auto">
          {options.length > 1 ? (
            <ToggleGroup
              aria-label={gt("Token Flow view")}
              value={[view]}
              onValueChange={(values) => {
                const choice = options.find((item) => item.value === values[0]);
                if (choice) setSelection({ view: choice.value, offset: 0 });
              }}
            >
              {options.map((item) => (
                <Toggle key={item.value} value={item.value}>
                  {item.label}
                </Toggle>
              ))}
            </ToggleGroup>
          ) : null}
          {state.selectedDevice ? (
            <div className="flex items-center gap-1.5 text-xs">
              <Button variant="outline" size="xs" onClick={() => state.selectDevice(null)}>
                {gt("All devices")}
              </Button>
              <span className="font-medium text-foreground">{state.selectedDevice.label}</span>
            </div>
          ) : null}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {(state.activityText || data) && (
            <span className="text-xs text-muted-foreground" role="status">
              {[
                state.activityText,
                data?.stale && gt("Cached"),
                data &&
                  formatUsageTimestamp(
                    data.updatedAt,
                    data.timeZone,
                    resolveHour12(timestamp),
                    locale,
                  ),
                data?.timeZone,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
          <Button size="sm" variant="ghost" render={settingsLink}>
            <Settings2Icon />
            {gt("Settings")}
          </Button>
        </div>
      </div>
      {codexDetails && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {project && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setSelection({ view: "projects", offset: 0 })}
            >
              {gt("All projects")}
            </Button>
          )}
          {selection.projectName && (
            <span className="font-medium text-foreground">{selection.projectName}</span>
          )}
          {gt(
            "Local Codex history from connected devices. Project paths and session names stay out of cloud sync.",
          )}
        </div>
      )}
      {botDetails && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {bot && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setSelection({ view: "bots", offset: 0 })}
            >
              {gt("All bots")}
            </Button>
          )}
          {selection.botName && (
            <span className="font-medium text-foreground">{selection.botName}</span>
          )}
          {bot
            ? gt("Local OpenClaw and Hermes session history from connected devices.")
            : gt("Select a bot with local history to inspect its sessions.")}
        </div>
      )}
      {errorText && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 text-sm text-destructive"
        >
          <span>{errorText}</span>
          <Button size="sm" variant="outline" onClick={() => void state.refresh()}>
            {gt("Retry")}
          </Button>
        </div>
      )}
      {!data ? (
        state.isPending && (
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
          {view === "overview" && !state.selectedDevice && data.devices.length > 0 && (
            <Breakdown
              timeZone={data.timeZone}
              heading={gt("Devices")}
              rows={data.devices}
              total={data.tokens}
              isSelectable={(row) =>
                state.deviceOptions.length > 1 && state.matchDeviceForRow(row) !== undefined
              }
              onSelect={(row) => {
                const match = state.matchDeviceForRow(row);
                if (match) state.selectDevice(match.key);
              }}
            />
          )}
          {view === "overview" && (data.bots?.length ?? 0) > 0 && (
            <Breakdown
              timeZone={data.timeZone}
              heading={gt("Bots")}
              rows={data.bots!}
              total={data.tokens}
              isSelectable={(row) => row.bot !== undefined}
              onSelect={(row) => {
                if (!row.bot) return;
                if (state.hasLocalDetails) {
                  setSelection({
                    view: "bots",
                    bot: row.bot,
                    botName: row.name ?? gt("Unknown bot"),
                    offset: 0,
                  });
                } else {
                  setSelection({ view: "bots", offset: 0 });
                }
              }}
            />
          )}
          <Breakdown
            timeZone={data.timeZone}
            heading={heading}
            rows={data.rows}
            total={data.tokens}
            isSelectable={(row) =>
              row.sessionCount !== undefined &&
              (row.project !== undefined || (view === "bots" && row.bot !== undefined))
            }
            onSelect={(row) => {
              if (row.project) {
                setSelection({
                  view: "sessions",
                  project: row.project,
                  projectName: row.name ?? gt("Unknown project"),
                  offset: 0,
                });
              } else if (view === "bots" && row.bot) {
                setSelection({
                  view: "bots",
                  bot: row.bot,
                  botName: row.name ?? gt("Unknown bot"),
                  offset: 0,
                });
              }
            }}
          />
          {(data.count > TOKEN_FLOW_PAGE_SIZE || offset > 0) && (
            <div className="flex items-center justify-end gap-2 text-xs tabular-nums">
              <Button
                size="xs"
                variant="outline"
                disabled={!offset}
                onClick={() =>
                  setSelection({
                    ...selection,
                    offset: Math.max(0, offset - TOKEN_FLOW_PAGE_SIZE),
                  })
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
                onClick={() =>
                  setSelection({ ...selection, offset: offset + TOKEN_FLOW_PAGE_SIZE })
                }
              >
                {gt("Next")}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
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
  isSelectable,
  onSelect,
}: {
  timeZone: string;
  heading: string;
  rows: readonly TokenFlowRow[];
  total: number;
  isSelectable?: (row: TokenFlowRow) => boolean;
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
        const selectable = Boolean(onSelect && isSelectable?.(row));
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
          (row.bot !== undefined && row.sessionCount !== undefined
            ? gt("Unknown bot")
            : row.sessionCount !== undefined
              ? gt("Unknown project")
              : gt("Unknown session"));
        const key = row.sessionId ?? row.deviceId ?? row.project ?? row.bot ?? index;
        const content = (
          <>
            <div className="min-w-0 text-left">
              <div className="flex items-center gap-1">
                <span className="truncate font-medium">{name}</span>
                {selectable && <ChevronRightIcon className="size-3 shrink-0" />}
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
        return (
          <Tooltip key={key}>
            <TooltipTrigger
              render={
                selectable && onSelect ? (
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

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  AuthDiagnosticsReadScope,
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  TOKEN_FLOW_PAGE_SIZE,
  type EnvironmentId,
  type TokenFlowReportInput,
  type TokenFlowRow,
} from "@renaissancemind/contracts";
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
import { formatTokens, formatUsageTimestamp, formatUsd } from "@renaissancemind/shared/usageFormat";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListRow } from "../../components/ui/ListRow";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { appAtomRegistry } from "../../state/atom-registry";
import { useProjects } from "../../state/entities";
import { useMobileProjectGroupingSettings } from "../../state/project-grouping";
import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentsWithScope } from "../../state/session";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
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
  const projectGrouping = useMobileProjectGroupingSettings();
  const diagnosticsEnvironments = useEnvironmentsWithScope(environments, AuthDiagnosticsReadScope);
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

  const readableConnectedIds = useMemo(
    () =>
      enabled
        ? environments
            .filter(
              (environment) =>
                environment.isConnected && diagnosticsEnvironments.has(environment.environmentId),
            )
            .map((environment) => environment.environmentId)
        : [],
    [diagnosticsEnvironments, enabled, environments],
  );
  const statusesMap = useAtomValue(
    serverEnvironment.tokenFlowStatuses(JSON.stringify(readableConnectedIds)),
  );

  const entries: TokenFlowEnvironmentEntry[] = useMemo(
    () =>
      environments.map((environment) => {
        const info = statusesMap.get(environment.environmentId);
        const canReadDiagnostics = diagnosticsEnvironments.has(environment.environmentId);
        const canReadLocalDetails =
          filesEnvironments.has(environment.environmentId) &&
          threadsEnvironments.has(environment.environmentId);
        return {
          environmentId: environment.environmentId,
          label: environment.label,
          isConnected: environment.isConnected,
          canReadDiagnostics,
          canReadLocalDetails,
          supported: info?.supported ?? true,
          canManage: info?.canManage ?? false,
          error: environment.error,
          status: info?.status ?? null,
          statusPending: info?.isPending ?? false,
          statusError: info?.cause ? formatEnvironmentQueryError(info.cause, m) : null,
        };
      }),
    [diagnosticsEnvironments, environments, filesEnvironments, m, statusesMap, threadsEnvironments],
  );

  const primaryRequests = useMemo(
    () => (enabled ? planTokenFlowPrimaryRequests(entries, days) : []),
    [days, enabled, entries],
  );
  const rawPrimaryReports = useAtomValue(
    serverEnvironment.tokenFlowReports(JSON.stringify(primaryRequests)),
  );
  const primaryReports: TokenFlowReportEntry[] = useMemo(
    () =>
      rawPrimaryReports.map((item) => ({
        environmentId: item.environmentId,
        input: item.input,
        data: item.data,
        isPending: item.isPending,
        error: item.cause ? formatEnvironmentQueryError(item.cause, m) : null,
      })),
    [m, rawPrimaryReports],
  );

  const secondaryRequests = useMemo(
    () => (enabled ? planTokenFlowSecondaryRequests(entries, days, primaryReports) : []),
    [days, enabled, entries, primaryReports],
  );
  const rawSecondaryReports = useAtomValue(
    serverEnvironment.tokenFlowReports(JSON.stringify(secondaryRequests)),
  );
  const secondaryReports: TokenFlowReportEntry[] = useMemo(
    () =>
      rawSecondaryReports.map((item) => ({
        environmentId: item.environmentId,
        input: item.input,
        data: item.data,
        isPending: item.isPending,
        error: item.cause ? formatEnvironmentQueryError(item.cause, m) : null,
      })),
    [m, rawSecondaryReports],
  );
  const baseReports = useMemo(
    () => [...primaryReports, ...secondaryReports],
    [primaryReports, secondaryReports],
  );

  const viewPlan = useMemo(
    () =>
      enabled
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
        : null,
    [
      baseReports,
      days,
      enabled,
      entries,
      initialMachine,
      m,
      projectGrouping,
      projects,
      selectedDeviceKey,
      selection,
    ],
  );
  const rawViewReports = useAtomValue(
    serverEnvironment.tokenFlowReports(JSON.stringify(viewPlan?.requests ?? [])),
  );
  const viewReports: TokenFlowReportEntry[] = useMemo(
    () =>
      rawViewReports.map((item) => ({
        environmentId: item.environmentId,
        input: item.input,
        data: item.data,
        isPending: item.isPending,
        error: item.cause ? formatEnvironmentQueryError(item.cause, m) : null,
      })),
    [m, rawViewReports],
  );

  const unified = useMemo(
    () =>
      resolveUnifiedTokenFlow({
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
      }),
    [
      baseReports,
      days,
      entries,
      initialMachine,
      m,
      projectGrouping,
      projects,
      selectedDeviceKey,
      selection,
      viewReports,
    ],
  );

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

  const selectDevice = useCallback((nextKey: string | null) => {
    setSelectedDeviceKey(nextKey);
    setSelection((current) => ({
      view: current.view === "sessions" && current.project ? "projects" : current.view,
      offset: 0,
    }));
  }, []);

  const refresh = useCallback(async () => {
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
  }, [
    isRefreshing,
    m,
    manage,
    primaryRequests,
    readableConnectedIds,
    secondaryRequests,
    unified.syncEnvironmentIds,
    viewPlan?.requests,
  ]);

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

export function TokenFlowPanel({ state }: { readonly state: UnifiedTokenFlowState }) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const navigation = useNavigation();
  const [failed, setFailed] = useState(false);
  const showFallback = useCallback(() => setFailed(true), []);

  const openTokenFlowSettings = () =>
    navigation.navigate(
      "SettingsTokenFlow",
      state.settingsEnvironmentId ? { environmentId: state.settingsEnvironmentId } : undefined,
    );

  if (state.emptyState) {
    if (state.emptyState.kind === "setup") {
      return (
        <View className="gap-3">
          <Text className="text-foreground-muted">
            {gt(
              "Explore usage by model and device, then drill into local Codex projects and sessions.",
            )}
          </Text>
          <View className="flex-row">
            <Button
              label={gt("Set up Token Flow")}
              size="compact"
              onPress={openTokenFlowSettings}
            />
          </View>
        </View>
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
    return <Text className="text-foreground-muted">{text}</Text>;
  }

  const options = tokenFlowViews(state.hasLocalDetails, m, state.hasBots);
  const { selection, setSelection, report: data } = state;
  const { view, offset, bot, project } = selection;
  const showDashboard = view === "overview" && data?.dashboard !== undefined && !failed;
  const peak = Math.max(1, ...(data?.trend ?? []).map((d) => d.tokens));
  const heading =
    view === "projects"
      ? gt("Projects")
      : view === "sessions" || (view === "bots" && bot !== undefined)
        ? gt("Sessions")
        : view === "bots"
          ? gt("Bots")
          : gt("Models");
  const errorText = state.syncError ?? state.error;

  const renderRow = (
    row: TokenFlowRow,
    index: number,
    onPressRow?: (row: TokenFlowRow, name: string) => void,
  ) => {
    const name =
      row.name ||
      (row.bot !== undefined && row.sessionCount !== undefined
        ? gt("Unknown bot")
        : row.sessionCount !== undefined
          ? gt("Unknown project")
          : gt("Unknown session"));
    const description = [
      row.sessionCount !== undefined &&
        gt("{count, plural, one {{count} session} other {{count} sessions}}", {
          count: row.sessionCount,
        }),
      row.detail,
      row.lastUsedAt && formatUsageTimestamp(row.lastUsedAt, data?.timeZone, false, locale),
      row.sessionId,
    ]
      .filter(Boolean)
      .join(" · ");
    const value = [
      formatTokens(row.tokens),
      row.cost === null ? "–" : formatUsd(row.cost, locale),
    ].join(" · ");
    const key = row.sessionId ?? row.deviceId ?? row.project ?? row.bot ?? index;
    if (onPressRow) {
      return (
        <ListRow
          key={key}
          label={name}
          description={description}
          detail={value}
          onPress={() => onPressRow(row, name)}
        />
      );
    }
    return (
      <View key={key} className="gap-1 px-4 py-3">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="shrink font-t3-medium text-foreground">{name}</Text>
          <Text className="text-sm text-foreground tabular-nums">{value}</Text>
        </View>
        {!!description && (
          <Text selectable textRole="footnote" className="text-foreground-muted">
            {description}
          </Text>
        )}
      </View>
    );
  };

  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text textRole="footnote" className="shrink text-foreground-muted">
          {[
            state.activityText,
            data && formatUsageTimestamp(data.updatedAt, data.timeZone, false, locale),
            data?.timeZone,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        <Button label={gt("Settings")} size="compact" onPress={openTokenFlowSettings} />
      </View>
      {options.length > 1 ? (
        <SegmentedControl
          role="tab"
          options={options}
          selected={view}
          onSelect={(value) => setSelection({ view: value, offset: 0 })}
        />
      ) : null}
      {state.selectedDevice ? (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            size="compact"
            label={gt("All devices")}
            onPress={() => state.selectDevice(null)}
          />
          <Text className="shrink text-foreground">{state.selectedDevice.label}</Text>
        </View>
      ) : null}
      {project && (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            size="compact"
            label={gt("All projects")}
            onPress={() => setSelection({ view: "projects", offset: 0 })}
          />
          <Text className="shrink text-foreground">{selection.projectName}</Text>
        </View>
      )}
      {bot && (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            size="compact"
            label={gt("All bots")}
            onPress={() => setSelection({ view: "bots", offset: 0 })}
          />
          <Text className="shrink text-foreground">{selection.botName}</Text>
        </View>
      )}
      {(view === "sessions" || view === "projects") && (
        <Text textRole="footnote" className="text-foreground-muted">
          {gt(
            "Local Codex history from connected devices. Project paths and session names stay out of cloud sync.",
          )}
        </Text>
      )}
      {view === "bots" && (bot !== undefined || state.hasLocalDetails) && (
        <Text textRole="footnote" className="text-foreground-muted">
          {bot
            ? gt("Local OpenClaw and Hermes session history from connected devices.")
            : gt("Select a bot with local history to inspect its sessions.")}
        </Text>
      )}
      {errorText && (
        <>
          <Text className="text-danger-foreground">{errorText}</Text>
          <Button size="compact" label={gt("Retry")} onPress={() => void state.refresh()} />
        </>
      )}
      {!data ? (
        state.isPending && <Text className="text-foreground-muted">{gt("Loading usage…")}</Text>
      ) : (
        <>
          {data.stale && (
            <Text className="text-foreground-muted">
              {gt("Refresh failed. Showing the last saved report.")}
            </Text>
          )}
          {data.skippedLogs > 0 && (
            <Text className="text-foreground-muted">
              {gt("Logs with skipped records: {count}", { count: data.skippedLogs })}
            </Text>
          )}
          {data.unpriced && (
            <Text className="text-foreground-muted">
              {gt("Some tokens have no price and are excluded from cost.")}
            </Text>
          )}
          {showDashboard ? (
            <TokenFlowDashboard report={data} onFailure={showFallback} />
          ) : (
            <View className="flex-row flex-wrap rounded-2xl bg-grouped-card p-2">
              {tokenFlowFigures(data, locale, m).map((item) => (
                <View key={item.label} className="w-1/2 p-2">
                  <Text textRole="footnote" className="text-foreground-muted">
                    {item.label}
                  </Text>
                  <Text
                    adjustsFontSizeToFit
                    numberOfLines={1}
                    className="font-t3-semibold text-xl text-foreground tabular-nums"
                  >
                    {item.value}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {!showDashboard && data.trend.length > 1 && (
            <SettingsSection title={gt("Daily tokens")}>
              <View className="h-24 flex-row items-end gap-px p-3">
                {data.trend.map((day) => (
                  <View
                    accessible
                    key={day.date}
                    accessibilityLabel={[day.date, formatTokens(day.tokens)].join(" · ")}
                    className="flex-1 rounded-t-sm bg-primary"
                    style={{ height: day.tokens ? Math.max(2, (72 * day.tokens) / peak) : 0 }}
                  />
                ))}
              </View>
              <View className="flex-row justify-between px-3 pb-2">
                {[data.trend[0], data.trend.at(-1)].map((day) => (
                  <Text key={day?.date} textRole="footnote" className="text-foreground-muted">
                    {day?.date}
                  </Text>
                ))}
              </View>
            </SettingsSection>
          )}
          {view === "overview" && !state.selectedDevice && data.devices.length > 0 && (
            <SettingsSection title={gt("Devices")}>
              {data.devices.map((row, index) => {
                const match =
                  state.deviceOptions.length > 1 ? state.matchDeviceForRow(row) : undefined;
                return renderRow(
                  row,
                  index,
                  match ? () => state.selectDevice(match.key) : undefined,
                );
              })}
            </SettingsSection>
          )}
          {view === "overview" && (data.bots?.length ?? 0) > 0 && (
            <SettingsSection title={gt("Bots")}>
              {data.bots!.map((row, index) =>
                renderRow(
                  row,
                  index,
                  row.bot !== undefined
                    ? (selectedRow, name) => {
                        if (state.hasLocalDetails) {
                          setSelection({
                            view: "bots",
                            bot: selectedRow.bot!,
                            botName: name,
                            offset: 0,
                          });
                        } else {
                          setSelection({ view: "bots", offset: 0 });
                        }
                      }
                    : undefined,
                ),
              )}
            </SettingsSection>
          )}
          <SettingsSection title={heading}>
            {!data.rows.length && (
              <Text className="p-4 text-foreground-muted">{gt("No usage in this period.")}</Text>
            )}
            {data.rows.map((row, index) =>
              renderRow(
                row,
                index,
                row.sessionCount !== undefined && row.project !== undefined
                  ? (selectedRow, name) =>
                      setSelection({
                        view: "sessions",
                        project: selectedRow.project!,
                        projectName: name,
                        offset: 0,
                      })
                  : view === "bots" && row.sessionCount !== undefined && row.bot !== undefined
                    ? (selectedRow, name) =>
                        setSelection({
                          view: "bots",
                          bot: selectedRow.bot!,
                          botName: name,
                          offset: 0,
                        })
                    : undefined,
              ),
            )}
          </SettingsSection>
          {(data.count > TOKEN_FLOW_PAGE_SIZE || offset > 0) && (
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Button
                size="compact"
                label={gt("Previous")}
                disabled={!offset}
                onPress={() =>
                  setSelection({
                    ...selection,
                    offset: Math.max(0, offset - TOKEN_FLOW_PAGE_SIZE),
                  })
                }
              />
              <Button
                size="compact"
                label={gt("Next")}
                disabled={offset + data.rows.length >= data.count}
                onPress={() =>
                  setSelection({ ...selection, offset: offset + TOKEN_FLOW_PAGE_SIZE })
                }
              />
            </View>
          )}
        </>
      )}
    </View>
  );
}

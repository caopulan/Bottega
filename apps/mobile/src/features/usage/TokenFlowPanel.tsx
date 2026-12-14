import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  AuthDiagnosticsReadScope,
  TOKEN_FLOW_PAGE_SIZE,
  type EnvironmentId,
  type TokenFlowReportInput,
  type TokenFlowRow,
} from "@renaissancemind/contracts";
import {
  tokenFlowActivity,
  tokenFlowFigures,
  tokenFlowViews,
  type TokenFlowSelection,
} from "@renaissancemind/client-runtime/state/token-flow";
import { formatUsageTimestamp, formatTokens, formatUsd } from "@renaissancemind/shared/usageFormat";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListRow } from "../../components/ui/ListRow";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useEnvironmentQuery, formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import { TokenFlowDashboard } from "./TokenFlowDashboard";

type Days = TokenFlowReportInput["days"];

export function TokenFlowPanel({
  environment,
  days,
}: {
  environment: EnvironmentUsageStatus;
  days: Days;
}) {
  const { environmentId, label, isConnected } = environment;
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const supported = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.environment
    .capabilities.tokenFlow;
  const read = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const query = useEnvironmentQuery(
    supported && isConnected && read
      ? serverEnvironment.tokenFlowStatus({ environmentId, input: {} })
      : null,
  );
  const allowed = useAtomValue(serverEnvironment.manageTokenFlow.permissionAtom(environmentId));
  const manage = useAtomCommand(serverEnvironment.manageTokenFlow, { reportFailure: false });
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
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="shrink font-t3-semibold text-foreground">{label}</Text>
        {supported && (
          <Button
            label={active ? gt("Settings") : gt("Set up Token Flow")}
            size="compact"
            onPress={() => navigation.navigate("SettingsTokenFlow", { environmentId })}
          />
        )}
      </View>
      {(error || query.error) && (
        <Text className="text-danger-foreground">{error || query.error}</Text>
      )}
      {!isConnected || !read || !supported || !status ? (
        <Text className="text-foreground-muted">
          {!isConnected
            ? gt("Offline")
            : !read
              ? gt("This connection does not have access to diagnostics and usage.")
              : !supported
                ? gt("Update this server to use Token Flow.")
                : query.isPending
                  ? gt("Checking CLI…")
                  : null}
        </Text>
      ) : !active ? (
        <Text className="text-foreground-muted">
          {gt(
            "Explore usage by model and device, then drill into local Codex projects and sessions.",
          )}
        </Text>
      ) : (
        <>
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <Text textRole="footnote" className="text-foreground-muted">
              {tokenFlowActivity(status, m)}
            </Text>
            {allowed && (
              <Button
                size="compact"
                tone="text"
                label={gt("Sync now")}
                disabled={status.running}
                loading={busy}
                onPress={() => void sync()}
              />
            )}
          </View>
          {status.running && !status.scannedAt ? (
            <Text className="text-foreground-muted">{gt("Loading usage…")}</Text>
          ) : (
            <Dashboard
              environmentId={environmentId}
              days={days}
              linked={status.account !== "local"}
            />
          )}
        </>
      )}
    </View>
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
  const files = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const threads = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const options = tokenFlowViews(linked, files && threads, m);
  const [selection, select] = useState<TokenFlowSelection>({ view: "local", offset: 0 });
  const { view, offset, project } = selection;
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
  );
  const data = query.data;
  const [failed, setFailed] = useState(false);
  const showFallback = useCallback(() => setFailed(true), []);
  const showDashboard = data?.dashboard !== undefined && !failed;
  const peak = Math.max(1, ...(data?.trend ?? []).map((d) => d.tokens));
  const heading =
    view === "projects" ? gt("Projects") : view === "sessions" ? gt("Sessions") : gt("Models");
  const rowContent = (row: TokenFlowRow, index: number) => {
    const name =
      row.name || (row.sessionCount !== undefined ? gt("Unknown project") : gt("Unknown session"));
    const description = [
      row.sessionCount !== undefined &&
        gt("{count, plural, one {{count} session} other {{count} sessions}}", {
          count: row.sessionCount,
        }),
      row.detail,
      row.sessionId,
    ]
      .filter(Boolean)
      .join(" · ");
    const value = [
      formatTokens(row.tokens),
      row.cost === null ? "–" : formatUsd(row.cost, locale),
    ].join(" · ");
    const key = row.sessionId ?? index;
    if (row.sessionCount !== undefined && row.project !== undefined) {
      const keyForProject = row.project;
      return (
        <ListRow
          key={key}
          label={name}
          description={description}
          detail={value}
          onPress={() =>
            select({ view: "sessions", project: keyForProject, projectName: name, offset: 0 })
          }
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
    <>
      <SegmentedControl
        role="tab"
        options={options}
        selected={view}
        onSelect={(value) => select({ view: value, offset: 0 })}
      />
      {project && (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            size="compact"
            label={gt("All projects")}
            onPress={() => select({ view: "projects", offset: 0 })}
          />
          <Text className="shrink text-foreground">{selection.projectName}</Text>
        </View>
      )}
      {(view === "sessions" || view === "projects") && (
        <Text textRole="footnote" className="text-foreground-muted">
          {gt(
            "Codex on this environment only. Project paths and session names stay out of cloud sync.",
          )}
        </Text>
      )}
      {query.error && (
        <>
          <Text className="text-danger-foreground">{query.error}</Text>
          <Button size="compact" label={gt("Retry")} onPress={query.refresh} />
        </>
      )}
      {!data ? (
        query.isPending && <Text className="text-foreground-muted">{gt("Loading usage…")}</Text>
      ) : (
        <>
          <Text textRole="footnote" className="text-foreground-muted">
            {[
              formatUsageTimestamp(data.updatedAt, data.timeZone, false, locale),
              data.timeZone,
            ].join(" · ")}
          </Text>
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
          {view === "cloud" && data.devices.length > 0 && (
            <SettingsSection title={gt("Devices")}>{data.devices.map(rowContent)}</SettingsSection>
          )}
          <SettingsSection title={heading}>
            {!data.rows.length && (
              <Text className="p-4 text-foreground-muted">{gt("No usage in this period.")}</Text>
            )}
            {data.rows.map(rowContent)}
          </SettingsSection>
          {(data.count > TOKEN_FLOW_PAGE_SIZE || offset > 0) && (
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Button
                size="compact"
                label={gt("Previous")}
                disabled={!offset}
                onPress={() =>
                  select({ ...selection, offset: Math.max(0, offset - TOKEN_FLOW_PAGE_SIZE) })
                }
              />
              <Button
                size="compact"
                label={gt("Next")}
                disabled={offset + data.rows.length >= data.count}
                onPress={() => select({ ...selection, offset: offset + TOKEN_FLOW_PAGE_SIZE })}
              />
            </View>
          )}
        </>
      )}
    </>
  );
}

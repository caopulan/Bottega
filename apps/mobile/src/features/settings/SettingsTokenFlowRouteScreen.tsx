import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type { EnvironmentId } from "@renaissancemind/contracts";
import {
  isTokenFlowVerificationUrl,
  tokenFlowDeviceKey,
  tokenFlowEnrollment,
  tokenFlowDeviceRows,
  linkTokenFlowDevices,
  type TokenFlowDevicePanel,
  type TokenFlowDeviceResults,
  tokenFlowActivity,
  tokenFlowSettings,
  type TokenFlowAction,
} from "@renaissancemind/client-runtime/state/token-flow";
import { formatUsageTimestamp } from "@renaissancemind/shared/usageFormat";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { ListToggleRow } from "../../components/ui/ListToggleRow";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { useEnvironmentQuery, formatEnvironmentQueryError } from "../../state/query";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { openSettings } from "./settings-navigation";
import { useSettingsEnvironmentMenu } from "./components/SettingsEnvironmentFilterHeader";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { useSettingsEnvironmentFilter, type SettingsTarget } from "./settings-environment-filter";

export function SettingsTokenFlowRouteScreen({
  route,
}: StaticScreenProps<{ environmentId: EnvironmentId } | undefined>) {
  const { selectedTargets, availableTargets } = useSettingsEnvironmentFilter();
  const id = route.params?.environmentId;
  const targets = id
    ? availableTargets.filter((target) => target.environmentId === id)
    : selectedTargets;
  const { environments } = useEnvironments();
  const states = useAtomValue(serverEnvironment.tokenFlowDevices(tokenFlowDeviceKey(environments)));
  const panel = tokenFlowEnrollment(environments, states, targets[0]?.environmentId);
  const gt = useGT();
  const menu = useSettingsEnvironmentMenu();
  const insets = useSafeAreaInsets();
  return (
    <SettingsScreen title={gt("Token Flow")} menus={id ? [] : [menu]}>
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(18, insets.bottom) + 18 }}
      >
        {panel && <TokenFlowDevices key={panel.manager?.id ?? panel.hostId} panel={panel} />}
        {!targets.length && (
          <Text className="text-foreground-muted">
            {gt("Connect an environment to manage Token Flow.")}
          </Text>
        )}
        {targets.map((environment) => (
          <EnvironmentSettings
            key={environment.environmentId}
            environment={environment}
            supportsDevices={!!panel}
          />
        ))}
      </ScreenScrollView>
    </SettingsScreen>
  );
}

function TokenFlowDevices({ panel }: { panel: TokenFlowDevicePanel }) {
  const { hostId, hostLabel, manager, pendingId, url } = panel;
  const gt = useGT();
  const m = useMessages();
  const manage = useAtomCommand(serverEnvironment.manageTokenFlow, { reportFailure: false });
  const refresh = useAtomRefresh(
    serverEnvironment.tokenFlowManager({ environmentId: hostId, input: {} }),
  );
  const [selected, setSelected] = useState<readonly EnvironmentId[]>([]);
  const [results, setResults] = useState<TokenFlowDeviceResults>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = tokenFlowDeviceRows(panel, selected, results, m);
  const checked = rows.filter((row) => row.checked).map((row) => row.environmentId);
  const toggle = (id: EnvironmentId, check: boolean) => {
    setSelected((current) => (check ? [...current, id] : current.filter((value) => value !== id)));
  };
  const connect = async () => {
    if (!manager || !checked.length || busy) return;
    setBusy(true);
    setError(null);
    const changes = await linkTokenFlowDevices(hostId, manager.id, checked, manage);
    setResults((previous) => new Map([...previous, ...changes]));
    setSelected(
      checked.filter((id) => {
        const outcome = changes.get(id);
        return outcome !== "existing" && outcome !== "enabled";
      }),
    );
    setBusy(false);
  };
  const open = async (link: string) => {
    const opened =
      isTokenFlowVerificationUrl(link) && (await tryOpenExternalUrl(link, "provider-auth"));
    if (!opened) setError(gt("Could not open the sign-in page."));
  };
  const authorize = async (revoke?: string) => {
    setBusy(true);
    setError(null);
    const reply = await manage({
      environmentId: hostId,
      input: revoke
        ? { action: "disconnectManager", managerId: revoke }
        : { action: "managerLogin" },
    });
    setBusy(false);
    if (reply._tag === "Failure") setError(formatEnvironmentQueryError(reply.cause, m));
    else if (reply.value.verificationUrl) await open(reply.value.verificationUrl);
  };
  const description = manager
    ? gt("Managed by {host} · Expires {date}", {
        host: hostLabel,
        date: manager.expiresAt.slice(0, 10),
      })
    : pendingId
      ? gt("Waiting for approval in your browser.")
      : gt(
          "Sign in once on {host} to add devices for 90 days. Choose where to install the CLI and sync usage.",
          { host: hostLabel },
        );
  const revokePrompt = gt("Revoke access to add devices? Connected devices will keep syncing.");
  const action = panel.error
    ? gt("Retry")
    : manager
      ? gt("Revoke access")
      : pendingId
        ? gt("Cancel")
        : gt("Sign in to Token Flow");
  const accountError = error ?? (panel.error ? formatEnvironmentQueryError(panel.error, m) : null);
  const accountAction = () => {
    if (panel.error) {
      refresh();
      return;
    }
    if (manager)
      Dialog.confirm({
        title: revokePrompt,
        confirmText: action,
        destructive: true,
        onConfirm: () => void authorize(manager.id),
      });
    else void authorize(pendingId);
  };
  return (
    <SettingsSection title={gt("Sync devices")}>
      <ListActionRow
        label={manager?.label ?? gt("Token Flow account")}
        description={description}
        detail={action}
        disabled={busy || panel.loading}
        loading={panel.loading || (busy && !manager)}
        onPress={accountAction}
      />
      {pendingId && url && (
        <ListActionRow label={gt("Sign in to Token Flow")} onPress={() => void open(url)} />
      )}
      {accountError && <Text className="p-4 text-danger-foreground">{accountError}</Text>}
      {manager && (
        <>
          {rows.map((row) => (
            <ListToggleRow
              key={row.environmentId}
              label={row.label}
              description={row.error ? formatEnvironmentQueryError(row.error, m) : row.hint}
              disabled={busy || row.disabled}
              value={row.linked || row.checked}
              onValueChange={(value) => toggle(row.environmentId, value)}
            />
          ))}
          {rows.some((row) => !row.disabled) && (
            <ListActionRow
              label={gt("Enable sync on selected devices")}
              description={gt(
                "Only selected devices will install the CLI and sync usage. Prompts and replies stay local.",
              )}
              disabled={busy || !checked.length}
              loading={busy}
              onPress={() => void connect()}
            />
          )}
        </>
      )}
    </SettingsSection>
  );
}

function EnvironmentSettings({
  environment,
  supportsDevices,
}: {
  environment: SettingsTarget;
  supportsDevices: boolean;
}) {
  const { environmentId } = environment;
  const navigation = useNavigation();
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const supported = environment.serverConfig.environment.capabilities.tokenFlow;
  const query = useEnvironmentQuery(
    supported ? serverEnvironment.tokenFlowStatus({ environmentId, input: {} }) : null,
  );
  const allowed = useAtomValue(serverEnvironment.manageTokenFlow.permissionAtom(environmentId));
  const manage = useAtomCommand(serverEnvironment.manageTokenFlow, { reportFailure: false });
  const [busy, setBusy] = useState<TokenFlowAction | null>(null);
  const [authorizing, setAuthorizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = query.data;
  const act = async (action: TokenFlowAction) => {
    setBusy(action);
    setError(null);
    const result = await manage({ environmentId, input: { action } });
    setBusy(null);
    if (result._tag === "Failure") {
      setError(formatEnvironmentQueryError(result.cause, m));
    } else if (result.value.verificationUrl) {
      const opened =
        isTokenFlowVerificationUrl(result.value.verificationUrl) &&
        (await tryOpenExternalUrl(result.value.verificationUrl, "provider-auth"));
      setAuthorizing(opened);
      if (!opened) setError(gt("Could not open the sign-in page."));
    } else if (result.value.pending) {
      setError(gt("Waiting for approval in your browser."));
    } else if (action === "confirm" || action === "disable" || action === "uninstall") {
      setAuthorizing(false);
    }
    query.refresh();
  };
  const last = status?.account === "local" ? status.scannedAt : status?.lastSyncAt;
  return (
    <SettingsSection title={environment.label}>
      {!status ? (
        <Text className="p-4 text-foreground-muted">
          {!supported
            ? gt("Update this server to use Token Flow.")
            : (query.error ?? gt("Checking CLI…"))}
        </Text>
      ) : (
        <>
          <ListActionRow
            label={
              status.version
                ? gt("Token Flow CLI {version}", { version: status.version })
                : gt("Token Flow CLI")
            }
            description={
              status.enabled && status.compatible
                ? [
                    status.deviceName,
                    tokenFlowActivity(status, m),
                    last && formatUsageTimestamp(last, undefined, false, locale),
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : status.compatible
                  ? gt("Ready to use")
                  : gt("Requires Node.js 20 or newer and npm. No desktop app is needed.")
            }
            detail={status.enabled && status.compatible ? gt("Open dashboard") : gt("Refresh")}
            onPress={
              status.enabled && status.compatible
                ? () =>
                    openSettings(navigation, "SettingsUsage", { tab: "tokenFlow", environmentId })
                : query.refresh
            }
          />
          {!allowed && (
            <Text className="p-4 text-foreground-muted">
              {gt("You don’t have permission to manage Token Flow.")}
            </Text>
          )}
          {tokenFlowSettings(status, authorizing, m, supportsDevices).map((row) => (
            <ListActionRow
              key={row.action}
              label={row.label}
              {...(row.description ? { description: row.description } : {})}
              tone={row.confirmation ? "danger" : "default"}
              disabled={!allowed || !!busy || status.running}
              loading={busy === row.action}
              onPress={() =>
                row.confirmation
                  ? Dialog.confirm({
                      title: row.confirmation,
                      confirmText: row.label,
                      destructive: true,
                      onConfirm: () => void act(row.action),
                    })
                  : void act(row.action)
              }
            />
          ))}
        </>
      )}
      {error && <Text className="p-4 text-danger-foreground">{error}</Text>}
    </SettingsSection>
  );
}

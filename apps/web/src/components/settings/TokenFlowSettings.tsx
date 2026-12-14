import { Link } from "@tanstack/react-router";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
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
import { useGT, useMessages } from "gt-react";
import { useState } from "react";
import { requestConfirmDialog } from "../../confirmDialog";
import { ensureLocalApi } from "../../localApi";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { usePrimarySettings } from "../../hooks/useSettings";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import { Checkbox } from "../ui/checkbox";
import { Button } from "../ui/button";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

export function TokenFlowSettings() {
  const { environment } = useSettingsScope();
  const { environments } = useEnvironments();
  const states = useAtomValue(serverEnvironment.tokenFlowDevices(tokenFlowDeviceKey(environments)));
  const panel = tokenFlowEnrollment(environments, states, environment?.environmentId);
  const gt = useGT();
  return (
    <SettingsPageContainer>
      {panel && <TokenFlowDevices key={panel.manager?.id ?? panel.hostId} panel={panel} />}
      <SettingsSection
        id={panel ? "token-flow-local" : "token-flow"}
        title={panel && environment ? environment.label : gt("Token Flow")}
      >
        {!environment ? (
          <SettingsRow title={gt("Connect an environment to manage Token Flow.")} />
        ) : !environment.serverConfig?.environment.capabilities.tokenFlow ? (
          <SettingsRow title={gt("Update this server to use Token Flow.")} />
        ) : (
          <EnvironmentSettings
            key={environment.environmentId}
            environmentId={environment.environmentId}
            supportsDevices={!!panel}
          />
        )}
      </SettingsSection>
    </SettingsPageContainer>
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
      isTokenFlowVerificationUrl(link) &&
      (await ensureLocalApi()
        .shell.openExternal(link)
        .then(
          () => true,
          () => false,
        ));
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
  const accountAction = async () => {
    if (panel.error) {
      refresh();
      return;
    }
    if (manager && !(await requestConfirmDialog(revokePrompt, { variant: "destructive" }))) return;
    await authorize(manager?.id ?? pendingId);
  };
  return (
    <SettingsSection id="token-flow" title={gt("Sync devices")}>
      <SettingsRow
        title={manager?.label ?? gt("Token Flow account")}
        description={description}
        control={
          <Button
            size="sm"
            variant={manager || pendingId ? "outline" : "default"}
            disabled={busy || panel.loading}
            onClick={() => void accountAction()}
          >
            {panel.loading || (busy && !manager) ? gt("Working…") : action}
          </Button>
        }
      />
      {pendingId && url && (
        <SettingsRow
          title={
            <Button variant="link" onClick={() => void open(url)}>
              {gt("Sign in to Token Flow")}
            </Button>
          }
        />
      )}
      {accountError && (
        <SettingsRow
          title={
            <span role="alert" className="text-destructive">
              {accountError}
            </span>
          }
        />
      )}
      {manager && (
        <>
          {rows.map((row) => (
            <SettingsRow
              key={row.environmentId}
              title={<label htmlFor={"tf-" + row.environmentId}>{row.label}</label>}
              description={row.error ? formatEnvironmentQueryError(row.error, m) : row.hint}
              control={
                <Checkbox
                  id={"tf-" + row.environmentId}
                  aria-label={row.label}
                  disabled={busy || row.disabled}
                  checked={row.linked || row.checked}
                  onCheckedChange={(value) => toggle(row.environmentId, value)}
                />
              }
            />
          ))}
          {rows.some((row) => !row.disabled) && (
            <SettingsRow
              title={gt("Automatic sync")}
              description={gt(
                "Only selected devices will install the CLI and sync usage. Prompts and replies stay local.",
              )}
              control={
                <Button size="sm" disabled={busy || !checked.length} onClick={() => void connect()}>
                  {busy ? gt("Working…") : gt("Enable sync on selected devices")}
                </Button>
              }
            />
          )}
        </>
      )}
    </SettingsSection>
  );
}

function EnvironmentSettings({
  environmentId,
  supportsDevices,
}: {
  environmentId: EnvironmentId;
  supportsDevices: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((s) => s.timestampFormat);
  const query = useEnvironmentQuery(
    serverEnvironment.tokenFlowStatus({ environmentId, input: {} }),
    m,
  );
  const allowed = useAtomValue(serverEnvironment.manageTokenFlow.permissionAtom(environmentId));
  const manage = useAtomCommand(serverEnvironment.manageTokenFlow, { reportFailure: false });
  const [busy, setBusy] = useState<TokenFlowAction | null>(null);
  const [verification, setVerification] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = query.data;
  const act = async (action: TokenFlowAction, confirmation?: string) => {
    if (confirmation && !(await requestConfirmDialog(confirmation, { variant: "destructive" })))
      return;
    setBusy(action);
    setError(null);
    const result = await manage({ environmentId, input: { action } });
    setBusy(null);
    if (result._tag === "Failure") {
      setError(formatEnvironmentQueryError(result.cause, m));
    } else if (result.value.verificationUrl) {
      const url = result.value.verificationUrl;
      if (isTokenFlowVerificationUrl(url)) {
        setVerification(url);
        await ensureLocalApi()
          .shell.openExternal(url)
          .catch(() => setError(gt("Could not open the sign-in page.")));
      } else setError(gt("Could not open the sign-in page."));
    } else if (result.value.pending) {
      setError(gt("Waiting for approval in your browser."));
    } else if (action === "confirm" || action === "disable" || action === "uninstall") {
      setVerification(null);
    }
    query.refresh();
  };
  if (!status)
    return (
      <SettingsRow
        title={query.error ?? gt("Checking CLI…")}
        control={
          query.error && (
            <Button size="sm" onClick={query.refresh}>
              {gt("Retry")}
            </Button>
          )
        }
      />
    );
  const last = status.account === "local" ? status.scannedAt : status.lastSyncAt;
  return (
    <>
      <SettingsRow
        title={
          status.version
            ? gt("Token Flow CLI {version}", { version: status.version })
            : gt("Token Flow CLI")
        }
        description={
          status.enabled && status.compatible
            ? [
                status.deviceName,
                tokenFlowActivity(status, m),
                last && formatDateTimeTimestamp(last, timestampFormat),
              ]
                .filter(Boolean)
                .join(" · ")
            : status.compatible
              ? gt("Ready to use")
              : gt("Requires Node.js 20 or newer and npm. No desktop app is needed.")
        }
        control={
          status.enabled && status.compatible ? (
            <Button
              size="sm"
              variant="outline"
              render={<Link to="/usage" search={{ tab: "tokenFlow", machine: environmentId }} />}
            >
              {gt("Open dashboard")}
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={query.isPending} onClick={query.refresh}>
              {gt("Refresh")}
            </Button>
          )
        }
      />
      {!allowed && <SettingsRow title={gt("You don’t have permission to manage Token Flow.")} />}
      {(error || query.error) && (
        <SettingsRow
          title={
            <span role="alert" className="text-destructive">
              {error || query.error}
            </span>
          }
        />
      )}
      {verification && status.account === "local" && (
        <SettingsRow
          title={
            <a href={verification} target="_blank" rel="noopener noreferrer" className="underline">
              {gt("Sign in to Token Flow")}
            </a>
          }
        />
      )}
      {tokenFlowSettings(status, !!verification, m, supportsDevices).map((row) => (
        <SettingsRow
          key={row.action}
          title={row.title}
          description={row.description}
          control={
            <Button
              size="sm"
              variant={row.action === "enable" ? "default" : "outline"}
              disabled={!allowed || !!busy || status.running}
              onClick={() => void act(row.action, row.confirmation)}
            >
              {busy === row.action ? gt("Working…") : row.label}
            </Button>
          }
        />
      ))}
    </>
  );
}

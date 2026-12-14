import { Link } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@renaissancemind/contracts";
import {
  isTokenFlowVerificationUrl,
  tokenFlowActivity,
  tokenFlowSettings,
  type TokenFlowAction,
} from "@renaissancemind/client-runtime/state/token-flow";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";
import { requestConfirmDialog } from "../../confirmDialog";
import { ensureLocalApi } from "../../localApi";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { usePrimarySettings } from "../../hooks/useSettings";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

export function TokenFlowSettings() {
  const { environment } = useSettingsScope();
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="token-flow" title={gt("Token Flow")}>
        {!environment ? (
          <SettingsRow title={gt("Connect an environment to manage Token Flow.")} />
        ) : !environment.serverConfig?.environment.capabilities.tokenFlow ? (
          <SettingsRow title={gt("Update this server to use Token Flow.")} />
        ) : (
          <EnvironmentSettings
            key={environment.environmentId}
            environmentId={environment.environmentId}
          />
        )}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function EnvironmentSettings({ environmentId }: { environmentId: EnvironmentId }) {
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
      {tokenFlowSettings(status, !!verification, m).map((row) => (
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

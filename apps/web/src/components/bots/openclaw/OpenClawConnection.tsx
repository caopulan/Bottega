import { hasSavedOpenClawCredential } from "@renaissancemind/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import { fetchRemoteEnvironmentDescriptor } from "@renaissancemind/client-runtime/environment";
import { layerRemoteHttpClient } from "@renaissancemind/client-runtime/rpc";
import { isLoopbackHost } from "@renaissancemind/shared/preview";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import {
  AuthPreviewOperateScope,
  type EnvironmentId,
  type OpenClawDirectory,
  type OpenClawConfigure,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { ExternalLinkIcon, PlugIcon } from "lucide-react";
import { useState } from "react";

import { ensureLocalApi } from "~/localApi";
import { previewWebviewConfig } from "~/browser/previewWebviewConfigState";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { isElectron } from "~/env";
import { useEnvironment, useEnvironmentHttpBaseUrl } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { BotSelect } from "../BotSelect";
import { openClawConsoleTarget } from "./consoleTarget";
import { ClawNotice, useClawMutation } from "./shared";

type Directory = typeof OpenClawDirectory.Type;
type Auth = Extract<typeof OpenClawConfigure.Type, { kind: "connect" }>["auth"];

const servingEnvironment = Atom.family((origin: string) =>
  Atom.make(
    fetchRemoteEnvironmentDescriptor({ httpBaseUrl: origin, timeoutMs: 3000 }).pipe(
      Effect.map((descriptor) => descriptor.environmentId),
      Effect.provide(
        layerRemoteHttpClient((resource, init) =>
          fetch(resource, {
            ...init,
            mode: "same-origin",
            redirect: "error",
            credentials: "omit",
            cache: "no-store",
          }),
        ),
      ),
    ),
  ).pipe(Atom.setIdleTTL(0), Atom.withLabel("openclaw:serving-environment")),
);

function DesktopConsole({
  env,
  bindingId,
  url,
  close,
}: {
  env: EnvironmentId;
  bindingId: string;
  url: string;
  close: () => void;
}) {
  const gt = useGT();
  const config = useEnvironmentQuery(previewWebviewConfig(env, "openclaw-" + bindingId));
  const [failure, setFailure] = useState("");
  const [generation, setGeneration] = useState(0);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogPopup variant="media" showCloseButton={false}>
        <section className="flex h-[86dvh] w-[min(92vw,96rem)] min-w-0 flex-col overflow-hidden rounded-xl bg-background">
          <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
            <DialogTitle>{gt("OpenClaw Gateway")}</DialogTitle>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setFailure("");
                  setGeneration(generation + 1);
                  config.refresh();
                }}
              >
                {gt("Reload")}
              </Button>
              <Button size="sm" variant="outline" onClick={close}>
                {gt("Close")}
              </Button>
            </div>
          </header>
          <ClawNotice message={config.error || failure || (!config.data ? gt("Loading…") : null)} />
          {config.data && (
            <webview
              key={generation}
              className="min-h-0 flex-1"
              src={url}
              partition={config.data.partition}
              webpreferences={config.data.webPreferences}
              ref={(el) => {
                if (!el) return;
                const failed = (e: Event) => {
                  if (
                    ("isMainFrame" in e && e.isMainFrame === false) ||
                    ("errorCode" in e && e.errorCode === -3)
                  )
                    return;
                  setFailure(
                    "errorDescription" in e && typeof e.errorDescription === "string"
                      ? e.errorDescription
                      : gt("Unavailable"),
                  );
                };
                const loaded = () => setFailure("");
                el.addEventListener("did-fail-load", failed);
                el.addEventListener("dom-ready", loaded);
                return () => {
                  el.removeEventListener("did-fail-load", failed);
                  el.removeEventListener("dom-ready", loaded);
                };
              }}
            />
          )}
        </section>
      </DialogPopup>
    </Dialog>
  );
}

export function OpenClawConsole({
  env,
  directory,
  compact = false,
}: {
  env: EnvironmentId;
  directory: Directory;
  compact?: boolean;
}) {
  const gt = useGT();
  const baseUrl = useEnvironmentHttpBaseUrl(env);
  const canPreview = useEnvironmentScope(env, AuthPreviewOperateScope);
  const environment = useEnvironment(env);
  const [opened, setOpened] = useState<{ bindingId: string; url: string } | null>(null);
  const [error, setError] = useState("");
  const suppliedConsole = directory.publicConsoleUrl ?? directory.consoleUrl;
  const targetType = environment?.entry.target._tag;
  const checkServingHost =
    !isElectron &&
    targetType === "BearerConnectionTarget" &&
    isLoopbackHost(window.location.hostname) &&
    !!baseUrl &&
    isLoopbackHost(URL.parse(baseUrl)?.hostname ?? "") &&
    !!suppliedConsole &&
    isLoopbackHost(URL.parse(suppliedConsole)?.hostname ?? "");
  const serving = useEnvironmentQuery(
    checkServingHost ? servingEnvironment(window.location.origin) : null,
  );
  const checkingHost = checkServingHost && serving.data === null && !serving.error;
  const target = openClawConsoleTarget(directory, {
    desktopGuest: isElectron && canPreview,
    connectionType: targetType,
    environmentId: env,
    servingEnvironmentId: checkServingHost ? serving.data : null,
    pageUrl: window.location.href,
    environmentUrl: baseUrl,
  });
  if (!directory.consoleUrl && !directory.publicConsoleUrl) return null;
  return (
    <div
      className={
        compact
          ? "inline-flex shrink-0 items-center [-webkit-app-region:no-drag]"
          : "flex flex-col items-start gap-1"
      }
    >
      <Button
        type="button"
        size={compact ? "compact" : "sm"}
        variant={compact ? "ghost-muted" : "outline"}
        disabled={!target}
        aria-label={gt("Open control console")}
        title={
          !target
            ? gt("Set a reachable HTTPS console URL in the Gateway connection.")
            : gt("Open control console")
        }
        onClick={() => {
          if (target?.kind === "desktop") {
            setOpened(target);
            return;
          }
          if (target)
            void ensureLocalApi()
              .shell.openExternal(target.url)
              .then(
                () => setError(""),
                (cause: unknown) => setError(String(cause)),
              );
        }}
      >
        <ExternalLinkIcon />
        <span className={compact ? "sr-only @lg:not-sr-only" : undefined}>
          {compact ? gt("Console") : gt("Open control console")}
        </span>
      </Button>
      {opened &&
        target?.kind === "desktop" &&
        target.bindingId === opened.bindingId &&
        target.url === opened.url && (
          <DesktopConsole
            env={env}
            bindingId={opened.bindingId}
            url={opened.url}
            close={() => setOpened(null)}
          />
        )}
      {!compact ? (
        <ClawNotice
          message={
            error ||
            (!target && !checkingHost
              ? gt("Set a reachable HTTPS console URL in the Gateway connection.")
              : null)
          }
        />
      ) : null}
    </div>
  );
}

export function ClawState({
  env,
  directory,
  compact = false,
}: {
  env: EnvironmentId;
  directory: Directory;
  compact?: boolean;
}) {
  const gt = useGT();
  const phase = useEnvironment(env)?.connection.phase === "connected" ? directory.state : "offline";
  const names = {
    unconfigured: gt("Not connected"),
    connecting: gt("Connecting…"),
    ready: gt("Connected"),
    offline: gt("Offline"),
    pairing: gt("Device approval required"),
  };
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span
        className={`size-1.5 rounded-full ${phase === "ready" ? "bg-success" : phase === "pairing" ? "bg-warning" : "bg-muted-foreground/60"}`}
      />
      <span className={compact ? "sr-only @lg:not-sr-only" : undefined}>{names[phase]}</span>
    </span>
  );
}

export function OpenClawConnection({
  env,
  directory,
  close,
}: {
  env: EnvironmentId;
  directory: Directory;
  close: () => void;
}) {
  const gt = useGT();
  const action = useClawMutation(env, serverEnvironment.openClawConfigure);
  const [url, setUrl] = useState(directory.url ?? "ws://127.0.0.1:18789");
  const [publicUrl, setPublicUrl] = useState(directory.publicConsoleUrl ?? "");
  const [auth, setAuth] = useState<Auth>(directory.auth ?? "token");
  const [credential, setCredential] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const enhanced =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [reachableUrl, setReachableUrl] = useState("");
  const [connectionSubmitted, setConnectionSubmitted] = useState(false);
  const [copied, setCopied] = useState(false);
  const pairingCommand = directory.pairingRequestId
    ? "openclaw devices approve " + directory.pairingRequestId
    : "openclaw devices list";
  const savedCredential = hasSavedOpenClawCredential(directory, url, auth);

  const save = () =>
    void action.submit(
      {
        kind: "connect",
        url: url.trim(),
        auth,
        ...(publicUrl.trim() ? { consoleUrl: publicUrl.trim() } : {}),
        ...(credential.trim() ? { credential: credential.trim() } : {}),
      },
      () => {
        setCredential("");
        setConnectionSubmitted(true);
      },
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.busy) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("OpenClaw Gateway")}</DialogTitle>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <DialogPanel>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ClawState env={env} directory={directory} />
              <OpenClawConsole env={env} directory={directory} />
            </div>
            <ClawNotice message={directory.detail} />
            {directory.state === "pairing" && (
              <p className="text-sm text-muted-foreground">
                {gt("Approve this Bottega device in OpenClaw to finish connecting.")}
                <code className="block select-all py-1">{pairingCommand}</code>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(pairingCommand);
                    setCopied(true);
                  }}
                >
                  {copied ? gt("Copied") : gt("Copy command")}
                </Button>
                {action.allowed && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={action.busy}
                    onClick={save}
                  >
                    {gt("Check approval")}
                  </Button>
                )}
              </p>
            )}
            <fieldset disabled={!action.allowed || action.busy} className="grid gap-3">
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setUrl("ws://127.0.0.1:18789")}
                >
                  {gt("This host")}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setUrl(url.startsWith("wss:") ? url : "")}
                >
                  {gt("Remote Gateway")}
                </Button>
              </div>
              <label className="grid gap-1.5 text-sm">
                {gt("Gateway URL")}
                <Input
                  type="url"
                  required
                  value={url}
                  maxLength={2048}
                  onChange={(e) => setUrl(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                {gt("Authentication")}
                <BotSelect
                  label={gt("Authentication")}
                  value={auth}
                  options={[
                    { value: "token", label: gt("Gateway token") },
                    { value: "password", label: gt("Password") },
                    { value: "bootstrap", label: gt("Setup token") },
                  ]}
                  onChange={(v) => {
                    if (v === "token" || v === "password" || v === "bootstrap") {
                      setAuth(v);
                      setCredential("");
                    }
                  }}
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                {auth === "password"
                  ? gt("Password")
                  : auth === "bootstrap"
                    ? gt("Setup token")
                    : gt("Gateway token")}
                <Input
                  type="password"
                  placeholder={savedCredential ? gt("Saved credential") : undefined}
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  maxLength={8192}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                {gt("Remote console URL (optional)")}
                <Input
                  type="url"
                  placeholder="https://"
                  value={publicUrl}
                  maxLength={2048}
                  onChange={(e) => setPublicUrl(e.target.value)}
                />
              </label>
            </fieldset>
            {enhanced && action.allowed && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!action.online || action.busy || !url.trim()}
                  onClick={() => {
                    setReachableUrl("");
                    void action.submit({ kind: "probe", url: url.trim() }, () =>
                      setReachableUrl(url),
                    );
                  }}
                >
                  {gt("Test connection")}
                </Button>
                {reachableUrl && reachableUrl === url && (
                  <span role="status" className="text-xs text-muted-foreground">
                    {gt("Gateway endpoint is reachable.")}
                  </span>
                )}
              </div>
            )}
            <ClawNotice message={action.error} />
          </DialogPanel>
          <DialogFooter>
            {directory.bindingId && action.allowed && (
              <Button
                type="button"
                size="sm"
                variant={confirmDisconnect ? "destructive" : "ghost"}
                disabled={action.busy}
                onClick={() => {
                  if (confirmDisconnect && directory.bindingId)
                    void action.submit(
                      { kind: "disconnect", bindingId: directory.bindingId },
                      close,
                    );
                  else setConfirmDisconnect(true);
                }}
              >
                {confirmDisconnect ? gt("Confirm disconnect") : gt("Disconnect")}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={action.busy}
              onClick={close}
            >
              {connectionSubmitted && directory.state === "ready" ? gt("Done") : gt("Close")}
            </Button>
            {action.allowed && (
              <Button size="sm" type="submit" disabled={action.busy || !url.trim()}>
                <PlugIcon />
                {directory.bindingId ? gt("Reconnect") : gt("Connect")}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

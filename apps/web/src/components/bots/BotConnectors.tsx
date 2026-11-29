import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { BotAppBinding, BotProfile, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";
import * as Redacted from "effect/Redacted";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const names = {
  github: "GitHub",
  gmail: "Gmail",
  slack: "Slack",
  notion: "Notion",
  linear: "Linear",
  google_calendar: "Google Calendar",
  composio: "Composio",
};
type Props = { env: EnvironmentId; bot: BotProfile };

function Connector({ env, bot, app }: Props & { app: typeof BotAppBinding.Type }) {
  const gt = useGT();
  const configure = useAtomCommand(serverEnvironment.botAppsConfigure);
  const check = useAtomCommand(serverEnvironment.botAppsCheck);
  const can = useAtomValue(serverEnvironment.botAppsConfigure.permissionAtom(env));
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [scope, setScope] = useState<"read" | "write">(app.scope ?? "read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = {
    unbound: gt("Not connected"),
    configured: gt("Check connection"),
    connected: gt("Connected"),
    error: gt("Connection failed"),
  }[app.status];
  async function save(next: "read" | "write" | null) {
    setBusy(true);
    const r = await configure({
      environmentId: env,
      input: {
        botId: bot.id,
        appId: app.appId,
        expectedRevision: app.revision,
        scope: next,
        ...(next && url.trim()
          ? { endpoint: Redacted.make(url.trim()), token: Redacted.make(token) }
          : {}),
      },
    });
    setBusy(false);
    setError(r._tag === "Failure" ? String(squashAtomCommandFailure(r)) : "");
    if (r._tag === "Success") {
      setEditing(false);
      setUrl("");
      setToken("");
    }
  }
  return (
    <section className="grid gap-2 border-b pb-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{names[app.appId]}</h3>
        <span className="text-xs text-muted-foreground">{status}</span>
      </div>
      {app.scope && (
        <span className="text-xs text-muted-foreground">
          {app.scope === "read" ? gt("Read only") : gt("Writes require approval")}
        </span>
      )}
      {editing ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save(scope);
          }}
        >
          <label className="grid gap-1 text-sm">
            {gt("MCP endpoint")}
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…/mcp"
            />
          </label>
          <label className="grid gap-1 text-sm">
            {gt("Bearer token")}
            <Input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
            />
          </label>
          <span className="text-xs text-muted-foreground">
            {gt(
              "Leave the endpoint blank to use an existing connection or the server environment configuration.",
            )}
          </span>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={scope === "write"}
              onChange={(e) => setScope(e.target.checked ? "write" : "read")}
            />
            {gt("Allow write requests with approval")}
          </label>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} type="submit">
              {gt("Save")}
            </Button>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setToken("");
              }}
            >
              {gt("Cancel")}
            </Button>
          </div>
        </form>
      ) : (
        can && (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
              {app.scope ? gt("Reconnect") : gt("Connect")}
            </Button>
            {app.scope && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const r = await check({
                      environmentId: env,
                      input: { botId: bot.id, appId: app.appId },
                    });
                    setBusy(false);
                    setError(r._tag === "Failure" ? String(squashAtomCommandFailure(r)) : "");
                  }}
                >
                  {gt("Check connection")}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>
                  {gt("Disconnect")}
                </Button>
              </>
            )}
          </div>
        )
      )}
      {app.tools.length > 0 && (
        <details className="text-sm">
          <summary>
            {gt("Available tools")} ·{" "}
            {app.tools.filter((t) => t.readOnly || app.scope === "write").length}
          </summary>
          <ul className="mt-2 space-y-2">
            {app.tools.map((t) => (
              <li key={t.name} className="break-all">
                <code className="text-xs">{t.name}</code>
                <span className="ml-2 text-xs text-muted-foreground">
                  {t.readOnly
                    ? gt("Read only")
                    : app.scope === "write"
                      ? gt("Requires approval")
                      : gt("Blocked")}
                </span>
                <p className="text-xs text-muted-foreground">{t.description}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

export function BotConnectors({ env, bot }: Props) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const enabled = config?.botChatWorkspaces === true;
  const q = useEnvironmentQuery(
    enabled
      ? serverEnvironment.botAppsList({ environmentId: env, input: { botId: bot.id } })
      : null,
  );
  const requests = useEnvironmentQuery(
    enabled
      ? serverEnvironment.botAppsRequests({ environmentId: env, input: { botId: bot.id } })
      : null,
  );
  const decide = useAtomCommand(serverEnvironment.botAppsDecide);
  const can = useAtomValue(serverEnvironment.botAppsDecide.permissionAtom(env));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (!enabled) return <p>{gt("This environment does not support bot app connections.")}</p>;
  return (
    <div className="grid gap-4">
      <h2 className="text-base font-semibold">{gt("Connectors")}</h2>
      {requests.data?.map((r) => (
        <section key={r.id} className="grid gap-2 rounded-lg border p-3">
          <h3 className="font-medium">
            {names[r.appId]} · {r.name}
          </h3>
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
            {JSON.stringify(r.args, null, 2)}
          </pre>
          {r.state === "pending" && can ? (
            <div className="flex gap-2">
              {[true, false].map((approve) => (
                <Button
                  key={String(approve)}
                  size="sm"
                  variant={approve ? "default" : "outline"}
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(r.id);
                    const result = await decide({
                      environmentId: env,
                      input: { botId: bot.id, id: r.id, approve },
                    });
                    setError(
                      result._tag === "Failure" ? String(squashAtomCommandFailure(result)) : "",
                    );
                    setBusy(null);
                  }}
                >
                  {approve ? gt("Approve this request") : gt("Reject")}
                </Button>
              ))}
            </div>
          ) : (
            <span className="text-sm">
              {r.state === "unknown"
                ? gt("Outcome unknown. Verify in the external app before retrying.")
                : r.state === "running"
                  ? gt("Running")
                  : gt("Requires approval")}
            </span>
          )}
        </section>
      ))}
      {(error || q.error || requests.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || q.error || requests.error}
        </p>
      )}
      {q.data?.map((app) => (
        <Connector key={app.appId + app.revision} env={env} bot={bot} app={app} />
      ))}
      <p className="text-xs text-muted-foreground">
        {gt("GitHub App pull request intake is configured separately under Automations.")}
      </p>
    </div>
  );
}

import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { BotAppBinding, BotProfile, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import * as Redacted from "effect/Redacted";
import { View } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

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
      setToken("");
      setUrl("");
    }
  }
  return (
    <View className="gap-2 border-b border-border pb-3">
      <Text className="font-t3-semibold text-foreground">
        {names[app.appId]} · {status}
      </Text>
      {app.scope && (
        <Text className="text-sm text-foreground-muted">
          {app.scope === "read" ? gt("Read only") : gt("Writes require approval")}
        </Text>
      )}
      {editing ? (
        <>
          <Input
            accessibilityLabel={gt("MCP endpoint")}
            placeholder="https://…/mcp"
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
          />
          <Input
            accessibilityLabel={gt("Bearer token")}
            placeholder={gt("Bearer token")}
            secureTextEntry
            value={token}
            onChangeText={setToken}
          />
          <Text className="text-sm text-foreground-muted">
            {gt(
              "Leave the endpoint blank to use an existing connection or the server environment configuration.",
            )}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={gt("Read only")}
              tone={scope === "read" ? "primary" : "secondary"}
              onPress={() => setScope("read")}
            />
            <Button
              label={gt("Allow write requests with approval")}
              tone={scope === "write" ? "primary" : "secondary"}
              onPress={() => setScope("write")}
            />
            <Button label={gt("Save")} disabled={busy} onPress={() => void save(scope)} />
            <Button
              label={gt("Cancel")}
              onPress={() => {
                setEditing(false);
                setToken("");
              }}
            />
          </View>
        </>
      ) : (
        can && (
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={app.scope ? gt("Reconnect") : gt("Connect")}
              onPress={() => setEditing(true)}
              disabled={busy}
            />
            {app.scope && (
              <>
                <Button
                  label={gt("Check connection")}
                  disabled={busy}
                  onPress={async () => {
                    setBusy(true);
                    const r = await check({
                      environmentId: env,
                      input: { botId: bot.id, appId: app.appId },
                    });
                    setBusy(false);
                    setError(r._tag === "Failure" ? String(squashAtomCommandFailure(r)) : "");
                  }}
                />
                <Button label={gt("Disconnect")} disabled={busy} onPress={() => void save(null)} />
              </>
            )}
          </View>
        )
      )}
      {app.tools.map((t) => (
        <Text key={t.name} className="text-xs text-foreground-muted">
          {t.name} ·{" "}
          {t.readOnly
            ? gt("Read only")
            : app.scope === "write"
              ? gt("Requires approval")
              : gt("Blocked")}
        </Text>
      ))}
      {error && <Text className="text-destructive">{error}</Text>}
    </View>
  );
}
export function BotConnectors({ env, bot }: Props) {
  const gt = useGT();
  const q = useEnvironmentQuery(
    serverEnvironment.botAppsList({ environmentId: env, input: { botId: bot.id } }),
  );
  const requests = useEnvironmentQuery(
    serverEnvironment.botAppsRequests({ environmentId: env, input: { botId: bot.id } }),
  );
  const decide = useAtomCommand(serverEnvironment.botAppsDecide);
  const can = useAtomValue(serverEnvironment.botAppsDecide.permissionAtom(env));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <View className="gap-4">
      <Text className="text-xl font-t3-semibold text-foreground">{gt("Connectors")}</Text>
      {requests.data?.map((r) => (
        <View key={r.id} className="gap-2 rounded-lg border border-border p-3">
          <Text className="font-t3-medium text-foreground">
            {names[r.appId]} · {r.name}
          </Text>
          <Text selectable className="text-foreground-muted">
            {JSON.stringify(r.args, null, 2)}
          </Text>
          {r.state === "pending" && can ? (
            <View className="flex-row flex-wrap gap-2">
              {[true, false].map((approve) => (
                <Button
                  key={String(approve)}
                  label={approve ? gt("Approve this request") : gt("Reject")}
                  disabled={busy}
                  onPress={async () => {
                    setBusy(true);
                    const result = await decide({
                      environmentId: env,
                      input: { botId: bot.id, id: r.id, approve },
                    });
                    setError(
                      result._tag === "Failure" ? String(squashAtomCommandFailure(result)) : "",
                    );
                    setBusy(false);
                  }}
                />
              ))}
            </View>
          ) : (
            <Text className="text-foreground-muted">
              {r.state === "unknown"
                ? gt("Outcome unknown. Verify in the external app before retrying.")
                : r.state === "running"
                  ? gt("Running")
                  : gt("Requires approval")}
            </Text>
          )}
        </View>
      ))}
      {q.data?.map((app) => (
        <Connector key={app.appId + app.revision} env={env} bot={bot} app={app} />
      ))}
      <Text className="text-sm text-foreground-muted">
        {gt("GitHub App pull request intake is configured separately under Automations.")}
      </Text>
      {(error || q.error || requests.error) && (
        <Text className="text-destructive">{error || q.error || requests.error}</Text>
      )}
    </View>
  );
}

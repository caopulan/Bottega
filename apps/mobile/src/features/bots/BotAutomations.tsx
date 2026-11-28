import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { type BotProfile, type EnvironmentId, type ProjectId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { GitHubConnections } from "./BotGitHub";
import { uuidv4 } from "../../lib/uuid";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
export function BotAutomations({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    projects = useProjects().filter(
      (p) => p.environmentId === env && bot.projectIds.includes(p.id),
    );
  const q = useEnvironmentQuery(
      serverEnvironment.scheduledTasksLive({ environmentId: env, input: {} }),
    ),
    save = useAtomCommand(serverEnvironment.botsSchedule),
    toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled),
    can = useAtomValue(serverEnvironment.botsSchedule.permissionAtom(env));
  const [pid, setPid] = useState<ProjectId | null>(projects.length === 1 ? projects[0]!.id : null),
    [time, setTime] = useState("09:00"),
    [prompt, setPrompt] = useState(""),
    [key, setKey] = useState(uuidv4),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <>
      <Text className="text-xl font-t3-medium">{gt("Automations")}</Text>
      {q.data?.tasks
        .filter((t) => t.botId === bot.id)
        .map((t) => (
          <View key={t.id} className="flex-row items-center gap-2">
            <Text className="flex-1">{t.title}</Text>
            {can && (
              <Button
                label={t.enabled ? gt("Pause") : gt("Resume")}
                onPress={async () => {
                  const r = await toggle({
                    environmentId: env,
                    input: { id: t.id, enabled: !t.enabled },
                  });
                  if (r._tag === "Failure") setErr(String(squashAtomCommandFailure(r)));
                }}
              />
            )}
          </View>
        ))}
      {can && bot.lifecycle === "active" && (
        <>
          <View className="flex-row flex-wrap gap-2">
            {projects.map((p) => (
              <Button
                key={p.id}
                label={p.title}
                tone={p.id === pid ? "primary" : "secondary"}
                onPress={() => {
                  setPid(p.id);
                  setKey(uuidv4());
                }}
              />
            ))}
          </View>
          <Text>{gt("Daily at")}</Text>
          <Input
            accessibilityLabel={gt("Time")}
            value={time}
            onChangeText={(v) => {
              setTime(v);
              setKey(uuidv4());
            }}
            className="rounded-lg border border-border p-3 text-foreground"
          />
          <Input
            placeholder={gt("Scheduled instructions")}
            value={prompt}
            onChangeText={(v) => {
              setPrompt(v);
              setKey(uuidv4());
            }}
            className="rounded-lg border border-border p-3 text-foreground"
          />
          <Button
            label={gt("Schedule")}
            tone="primary"
            disabled={
              !pid || busy || !prompt.trim() || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)
            }
            onPress={async () => {
              if (!pid) return;
              setBusy(true);
              const r = await save({
                environmentId: env,
                input: { botId: bot.id, projectId: pid, requestId: key, prompt, timeOfDay: time },
              });
              setBusy(false);
              if (r._tag === "Failure") setErr(String(squashAtomCommandFailure(r)));
              else {
                setErr("");
                setPrompt("");
                setKey(uuidv4());
              }
            }}
          />
        </>
      )}
      {err || q.error ? <Text>{err || q.error}</Text> : null}
      <GitHubConnections env={env} bot={bot} />
    </>
  );
}

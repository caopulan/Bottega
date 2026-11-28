import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { type BotProfile, type EnvironmentId, ProjectId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";
import { randomUUID } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { GitHubConnections } from "./BotGitHub";
import { BotSelect } from "./BotSelect";
export function BotAutomations({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    list = useEnvironmentQuery(
      serverEnvironment.scheduledTasksLive({ environmentId: env, input: {} }),
    );
  const projects = useProjects().filter(
    (p) => p.environmentId === env && bot.projectIds.includes(p.id),
  );
  const can = useAtomValue(serverEnvironment.botsSchedule.permissionAtom(env)),
    save = useAtomCommand(serverEnvironment.botsSchedule);
  const toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled);
  const [pid, setPid] = useState<string>(projects.length === 1 ? projects[0]!.id : ""),
    [time, setTime] = useState("09:00"),
    [prompt, setPrompt] = useState(""),
    [key, setKey] = useState(randomUUID),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <>
      <h2 className="font-semibold">{gt("Automations")}</h2>
      {list.data?.tasks
        .filter((t) => t.botId === bot.id)
        .map((t) => (
          <div className="flex items-center gap-2 border-b py-2" key={t.id}>
            <Link
              to="/settings/scheduled-tasks"
              search={{ environmentId: env, taskId: t.id }}
              className="flex-1"
            >
              {t.title}
            </Link>
            <span className="text-xs text-muted-foreground">
              {
                {
                  never: gt("Never run"),
                  running: gt("Running"),
                  succeeded: gt("Succeeded"),
                  failed: gt("Failed"),
                }[t.lastRunStatus]
              }
            </span>
            {can && (
              <Button
                variant="outline"
                onClick={async () => {
                  const r = await toggle({
                    environmentId: env,
                    input: { id: t.id, enabled: !t.enabled },
                  });
                  if (r._tag === "Failure") setErr(String(squashAtomCommandFailure(r)));
                }}
              >
                {t.enabled ? gt("Pause") : gt("Resume")}
              </Button>
            )}
          </div>
        ))}
      {can && bot.lifecycle === "active" && (
        <form
          className="grid max-w-lg gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pid || !prompt.trim() || busy) return;
            setBusy(true);
            const r = await save({
              environmentId: env,
              input: {
                botId: bot.id,
                projectId: ProjectId.make(pid),
                requestId: key,
                prompt,
                timeOfDay: time,
              },
            });
            setBusy(false);
            if (r._tag === "Failure") setErr(String(squashAtomCommandFailure(r)));
            else {
              setErr("");
              setPrompt("");
              setKey(randomUUID());
            }
          }}
        >
          <BotSelect
            label={gt("Project")}
            value={pid}
            options={projects.map((p) => ({ value: p.id, label: p.title }))}
            onChange={(v) => {
              setPid(v);
              setKey(randomUUID());
            }}
          />
          <label>
            {gt("Daily at")}
            <Input
              type="time"
              required
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                setKey(randomUUID());
              }}
            />
          </label>
          <Input
            required
            placeholder={gt("Scheduled instructions")}
            aria-label={gt("Scheduled instructions")}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              setKey(randomUUID());
            }}
          />
          <div>
            <Button type="submit" disabled={!prompt.trim() || !pid || busy}>
              {gt("Schedule")}
            </Button>
          </div>
        </form>
      )}
      {(err || list.error) && <p role="status">{err || list.error}</p>}
      <Link
        to="/settings/scheduled-tasks"
        search={{ environmentId: env }}
        className="text-sm underline"
      >
        {gt("Manage scheduled tasks")}
      </Link>
      <GitHubConnections env={env} bot={bot} />
    </>
  );
}

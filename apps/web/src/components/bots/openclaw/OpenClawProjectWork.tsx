import { Link } from "@tanstack/react-router";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { agentSearch, ClawNotice } from "./shared";

export function OpenClawSourceCards({
  env,
  threadId,
  enabled,
}: {
  env: EnvironmentId;
  threadId: ThreadId;
  enabled: boolean;
}) {
  const gt = useGT();
  const source = useEnvironmentQuery(
    enabled ? serverEnvironment.openClawSource({ environmentId: env, input: { threadId } }) : null,
  );
  if (!source.data?.items.length) return null;
  const names = {
    pending: gt("Queued"),
    running: gt("Running"),
    needs_you: gt("Needs you"),
    done: gt("Completed"),
    stopped: gt("Stopped"),
    failed: gt("Failed"),
    unavailable: gt("Unavailable"),
  };
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-1 px-3">
      {source.data.items.map((i) => (
        <Link
          key={i.id}
          to="/bots"
          search={agentSearch({ env, agent: i }, i.sessionKey)}
          className="flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-xs hover:bg-accent"
        >
          <span className="shrink-0 text-muted-foreground">OpenClaw</span>
          <span className="min-w-0 truncate">{i.title}</span>
          <span className="shrink-0 text-muted-foreground">{names[i.status]}</span>
          {i.preview && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{i.preview}</span>
          )}
        </Link>
      ))}
      <ClawNotice message={source.error} />
    </div>
  );
}

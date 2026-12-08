import { openClawWorkStatusText } from "@renaissancemind/client-runtime/botWork";
import { useEnvironmentScope } from "~/state/session";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationReadScope,
  offersOpenClawBots,
  type EnvironmentId,
  type ThreadId,
} from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon } from "lucide-react";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";

export function OpenClawProjectReceipts({
  env,
  threadId,
}: {
  env: EnvironmentId;
  threadId: ThreadId;
}) {
  const m = useMessages();
  const gt = useGT();
  const configured = offersOpenClawBots(useAtomValue(serverEnvironment.configValueAtom(env)));
  const canRead = useEnvironmentScope(env, AuthOrchestrationReadScope);
  const feed = useEnvironmentQuery(
    configured && canRead
      ? serverEnvironment.openClawSource({ environmentId: env, input: { threadId } })
      : null,
  );
  const [expanded, setExpanded] = useState(false);
  const items = feed.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section
      aria-label={gt("Bot replies")}
      className="mx-auto w-full max-w-(--chat-content-max-width) px-3 sm:px-5"
    >
      <div className="max-h-40 overflow-y-auto rounded-lg border border-border text-sm">
        {(expanded ? items : items.slice(0, 1)).map((item) => (
          <Link
            key={item.id}
            to="/bots"
            search={{
              env,
              claw: item.bindingId,
              agent: item.agentId,
              conversation: item.sessionKey,
            }}
            className="flex min-w-0 items-center gap-2 px-3 py-2 hover:bg-accent"
          >
            <div className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {item.agentId} · {item.title}
              </span>
              {item.preview && (
                <span className="line-clamp-1 text-xs text-muted-foreground">{item.preview}</span>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              {m(openClawWorkStatusText[item.status])}
            </span>
            <ArrowUpRightIcon aria-label={gt("Open bot")} className="size-3.5 shrink-0" />
          </Link>
        ))}
      </div>
      {items.length > 1 && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? gt("Show fewer") : gt("Show more")}
        </Button>
      )}
    </section>
  );
}

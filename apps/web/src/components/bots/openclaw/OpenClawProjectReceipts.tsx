import { useAtomValue } from "@effect/atom-react";
import { openClawWorkStatusText } from "@renaissancemind/client-runtime/botWork";
import {
  AuthOrchestrationReadScope,
  offersOpenClawBots,
  type EnvironmentId,
  type ThreadId,
} from "@renaissancemind/contracts";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, BotIcon } from "lucide-react";
import { useState } from "react";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { ComposerBanner } from "../../chat/ComposerBanner";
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
  const shown = expanded ? items : items.slice(0, 1);

  return (
    <section
      aria-label={gt("Bot replies")}
      className="mx-auto mb-1.5 w-full max-w-(--chat-content-max-width) px-3 sm:px-5"
    >
      <ComposerBanner.Root detached density="comfortable">
        <ComposerBanner.Scroll>
          <ComposerBanner.Children>
            {shown.map((item, index) => (
              <ComposerBanner.Row key={item.id}>
                <ComposerBanner.Icon>
                  <BotIcon />
                </ComposerBanner.Icon>
                <ComposerBanner.Content>
                  <Link
                    to="/bots"
                    search={{
                      env,
                      claw: item.bindingId,
                      agent: item.agentId,
                      conversation: item.sessionKey,
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="shrink-0 font-medium text-foreground">{item.agentId}</span>
                    <ComposerBanner.Separator />
                    <span className="min-w-0 truncate text-foreground">{item.title}</span>
                    {item.preview ? (
                      <>
                        <ComposerBanner.Separator />
                        <span className="min-w-0 truncate text-muted-foreground">
                          {item.preview}
                        </span>
                      </>
                    ) : null}
                    <ArrowUpRightIcon
                      aria-label={gt("Open bot")}
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                  </Link>
                </ComposerBanner.Content>
                <ComposerBanner.Actions>
                  <span className="px-1.5 text-muted-foreground">
                    {m(openClawWorkStatusText[item.status])}
                  </span>
                  {index === 0 && items.length > 1 ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-expanded={expanded}
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded ? gt("Show fewer") : gt("Show more")}
                    </Button>
                  ) : null}
                </ComposerBanner.Actions>
              </ComposerBanner.Row>
            ))}
          </ComposerBanner.Children>
        </ComposerBanner.Scroll>
      </ComposerBanner.Root>
    </section>
  );
}

import { botPresenceText, type BotPresence } from "@renaissancemind/client-runtime/botWork";
import { useGT, useMessages } from "gt-react";
import { BotIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";

export function BotStatusStrip({
  bots,
}: {
  bots: readonly {
    id: string;
    name: string;
    status: BotPresence;
    avatar?: ReactNode;
    selected?: boolean;
    mention?: () => void;
  }[];
}) {
  const gt = useGT();
  const messages = useMessages();
  if (!bots.length) return null;
  return (
    <div
      role="group"
      aria-label={gt("Bot status")}
      className="flex min-w-0 items-center gap-1 overflow-x-auto"
    >
      {bots.map((bot) => (
        <Button
          key={bot.id}
          type="button"
          size="xs"
          variant={bot.selected ? "secondary" : "ghost"}
          disabled={!bot.mention}
          aria-pressed={bot.selected}
          aria-label={gt("Mention {bot}: {status}", {
            bot: bot.name,
            status: messages(botPresenceText[bot.status]),
          })}
          onClick={bot.mention}
        >
          {bot.avatar ?? <BotIcon />}
          <span className="max-w-28 truncate">{bot.name}</span>
          <span
            className={cn(
              "text-muted-foreground",
              bot.status === "running" && "text-primary",
              bot.status === "needs_you" && "text-warning-foreground",
            )}
          >
            {messages(botPresenceText[bot.status])}
          </span>
        </Button>
      ))}
    </div>
  );
}

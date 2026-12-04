// Adapted from Orca's BotSidebarChats. The link owns T3 navigation and the current session.
import { Link } from "@tanstack/react-router";
import { type EnvironmentId, type BotChat } from "@t3tools/contracts";
import { HouseIcon, MessagesSquareIcon, BriefcaseBusinessIcon } from "lucide-react";
import { useGT, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";

export function BotSidebarChat({
  env,
  botId,
  chat,
  active,
}: {
  env: EnvironmentId;
  botId: string;
  chat: BotChat;
  active: boolean;
}) {
  const gt = useGT(),
    m = useMessages();
  const Icon =
    chat.kind === "home"
      ? HouseIcon
      : chat.kind === "work"
        ? BriefcaseBusinessIcon
        : MessagesSquareIcon;
  const title = chat.kind === "home" ? gt("Home chat") : chat.title;
  return (
    <Link
      to="/bots"
      search={{ env, bot: botId, session: chat.threadId }}
      data-bot-sidebar-chat={chat.threadId}
      aria-current={active ? "page" : undefined}
      title={title}
      className={cn(
        "group/bot-chat flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md pr-0.5 pl-1 text-xs text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50",
        active && "bg-accent",
        chat.archived && "opacity-60",
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className={cn("min-w-0 flex-1 truncate text-foreground", active && "font-semibold")}>
        {title}
      </span>
      <span className="shrink-0 pr-1 text-3xs tabular-nums">
        {formatRelativeTimeLabel(chat.updatedAt, undefined, m)}
      </span>
    </Link>
  );
}

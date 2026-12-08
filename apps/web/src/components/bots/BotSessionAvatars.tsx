import type { SidebarBotAvatar } from "@renaissancemind/client-runtime/collaboration";
import { ClawAvatar } from "./openclaw/ClawAvatar";

export function BotSessionAvatars({
  avatars,
  size = "compact",
}: {
  readonly avatars: readonly SidebarBotAvatar[];
  readonly size?: "compact" | "regular";
}) {
  const className = size === "compact" ? "size-4 rounded" : "size-5 rounded";
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center -space-x-1">
      {avatars.length ? (
        avatars
          .slice(0, 3)
          .map((entry) => (
            <ClawAvatar
              key={entry.id}
              small
              avatar={entry.avatar}
              name={entry.name}
              identity={entry.agentId}
              className={className}
            />
          ))
      ) : (
        <ClawAvatar className={className} />
      )}
    </span>
  );
}

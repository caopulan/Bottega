import { msg, useMessages } from "gt-react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatRelativeTime } from "../../timestampFormat";
import { cn } from "~/lib/utils";

export type SidebarSessionRowVariant = "card" | "slim" | "compact" | "folder" | "folder-multiline";

export const sidebarSessionTitleClassName =
  "min-w-0 flex-1 truncate text-start text-sm font-medium text-sidebar-foreground";

export function sidebarSessionSurfaceClassName(input: {
  readonly active: boolean;
  readonly selected?: boolean;
  readonly draftClass?: string | undefined;
}) {
  return cn(
    "group/sidebar-row relative w-full cursor-pointer overflow-hidden rounded-md text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    input.active
      ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
      : input.selected
        ? "bg-sidebar-row-selected text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
        : input.draftClass
          ? cn(input.draftClass, "text-sidebar-foreground")
          : "bg-transparent text-sidebar-foreground hover:bg-sidebar-row-hover",
  );
}

export function sidebarSessionCompactClassName(variant: SidebarSessionRowVariant) {
  return cn(
    variant === "folder-multiline"
      ? "flex flex-col justify-center px-2.5 py-1.5"
      : "flex h-9 items-center gap-2.5 px-2.5",
    (variant === "folder" || variant === "folder-multiline") && "ps-9",
  );
}

export function SidebarRelativeTimeLabel({ timestamp }: { timestamp: string | null }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  if (timestamp === null) return null;
  const parts = formatRelativeTime(timestamp, Date.parse(`${nowMinute}:00.000Z`), m);
  if (parts === null) return "";
  return parts.suffix === null ? m(msg("now", { $context: "relative time" })) : parts.value;
}

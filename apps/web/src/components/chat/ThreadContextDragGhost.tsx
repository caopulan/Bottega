import { ExternalLinkIcon, MessagesSquareIcon } from "lucide-react";
import { createPortal } from "react-dom";

import { cn } from "~/lib/utils";

import { useThreadContextDragGhost } from "./threadContextDrag";

export function ThreadContextDragGhost() {
  const ghost = useThreadContextDragGhost();
  if (ghost === null) return null;
  const maxX = typeof window === "undefined" ? ghost.x : Math.max(8, window.innerWidth - 260);
  const maxY = typeof window === "undefined" ? ghost.y : Math.max(8, window.innerHeight - 52);
  const clampedX = ghost.tearOff ? Math.min(Math.max(8, ghost.x + 12), maxX) : ghost.x + 12;
  const clampedY = ghost.tearOff ? Math.min(Math.max(8, ghost.y + 12), maxY) : ghost.y + 12;
  return createPortal(
    <div
      aria-hidden="true"
      data-tear-off={ghost.tearOff ? "true" : undefined}
      className={cn(
        "pointer-events-none fixed left-0 top-0 z-[100] flex max-w-72 items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg",
        ghost.tearOff && "border-info/50 ring-1 ring-info/30",
      )}
      style={{ transform: `translate(${clampedX}px, ${clampedY}px)` }}
    >
      {ghost.tearOff ? (
        <ExternalLinkIcon className="size-4 shrink-0 text-info" />
      ) : (
        <MessagesSquareIcon className="size-4 shrink-0 text-secondary-label" />
      )}
      <span className="truncate">{ghost.title}</span>
      {ghost.count > 1 ? (
        <span className="shrink-0 rounded-full bg-muted px-1.5 text-xs text-secondary-label">
          +{ghost.count - 1}
        </span>
      ) : null}
    </div>,
    document.body,
  );
}

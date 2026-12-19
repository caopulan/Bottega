import { CircleAlertIcon, RefreshCwIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { InlineButton } from "../ui/button";

import { threadSyncLabel, type ThreadSyncPhase } from "../../threadSync";
import { cn } from "~/lib/utils";
import { T, useMessages } from "gt-react";

/** A line of thread state for the end of the timeline. */
export interface ThreadNowItem {
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  readonly details?: { readonly label: string; readonly content: ReactNode };
}

/** Matches ThreadStatusLine, so every line at the end of the timeline reads as one family. */
const lineClassName = cn(
  "mx-auto flex w-full min-w-0 max-w-(--chat-content-max-width) items-center gap-1.5 px-1 pb-2 text-xs text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0",
  // Inline actions keep their text size but get a finger-sized hit area on touch.
  "pointer-coarse:[&_[data-slot=inline-button]]:relative pointer-coarse:[&_[data-slot=inline-button]]:after:absolute pointer-coarse:[&_[data-slot=inline-button]]:after:-inset-x-1.5 pointer-coarse:[&_[data-slot=inline-button]]:after:-inset-y-3.5",
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none",
);

/** One line of thread state at the end of the timeline: icon, title, detail, then actions. */
function ThreadNowLine({
  item,
  announce = false,
}: {
  readonly item: ThreadNowItem;
  /** Announces the line when it appears; only for something that needs the user. */
  readonly announce?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <>
      <div
        role={announce ? "alert" : undefined}
        className={cn(lineClassName, "items-baseline", open && item.details && "pb-1")}
        data-thread-now-line="true"
      >
        <span
          aria-hidden
          className="flex size-3.5 shrink-0 self-center items-center justify-center"
        >
          {item.icon}
        </span>
        <span className="min-w-0 truncate">
          {item.title}
          {item.description ? (
            <>
              {" "}
              <span className="ms-0.5 text-muted-foreground/60 light:text-muted-foreground/80">
                {item.description}
              </span>
            </>
          ) : null}
        </span>
        {item.actions || item.details ? (
          <span className="ms-1.5 flex shrink-0 items-baseline gap-2.5">
            {item.details ? (
              <InlineButton
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen(!open)}
              >
                {open ? <T>Hide</T> : <T>Details</T>}
              </InlineButton>
            ) : null}
            {item.actions}
          </span>
        ) : null}
      </div>
      {open && item.details ? (
        <div
          id={panelId}
          role="region"
          aria-label={item.details.label}
          className="relative mx-auto mb-1.5 max-h-96 w-full min-w-0 max-w-(--chat-content-max-width) overflow-y-auto px-1"
        >
          {item.details.content}
        </div>
      ) : null}
    </>
  );
}

export function ThreadSyncStatus({ phase }: { readonly phase: ThreadSyncPhase }) {
  const m = useMessages();
  return (
    <div
      className={cn(lineClassName, "pb-0")}
      role={phase === "failed" ? "alert" : "status"}
      data-composer-sync-status={phase}
    >
      {phase === "failed" ? <CircleAlertIcon aria-hidden /> : <RefreshCwIcon aria-hidden />}
      <span className="truncate">{threadSyncLabel(phase, m)}</span>
    </div>
  );
}

/**
 * What the thread is doing now, at the end of the timeline: what needs you, background work,
 * then the goal.
 */
export function ThreadNow({
  attention,
  work,
  goal,
}: {
  /** Something that needs you elsewhere, such as a subagent's question. */
  readonly attention: ThreadNowItem | null;
  readonly work: ThreadNowItem | null;
  readonly goal: ThreadNowItem | null;
}): ReactNode {
  return (
    <>
      {attention ? <ThreadNowLine item={attention} announce /> : null}
      {work ? <ThreadNowLine key={work.id} item={work} /> : null}
      {goal ? <ThreadNowLine item={goal} /> : null}
    </>
  );
}

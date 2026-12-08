import type { OpenClawChat, OpenClawOutboxAction } from "@renaissancemind/contracts";
import {
  openClawQueuedInputs,
  openClawTurnControls,
} from "@renaissancemind/client-runtime/openClawChat";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  PencilIcon,
  RotateCcwIcon,
  SendHorizontalIcon,
  XIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { cn } from "~/lib/utils";
import { markdownProseDirection } from "~/textDirection";
import { Button, InlineButton } from "../../ui/button";
import { Input } from "../../ui/input";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";

type Chat = typeof OpenClawChat.Type;

const QUEUE_VISIBLE_ROWS = 3;

export function OpenClawQueue({
  chat,
  disabled,
  change,
  pending,
}: {
  chat: Chat;
  disabled: boolean;
  change: (op: typeof OpenClawOutboxAction.Type, sessionId?: string) => void;
  pending: (id: string, action: "steer" | "remove") => void;
}) {
  const gt = useGT();
  const listId = useId();
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<{ id: string; revision: number; text: string } | null>(
    null,
  );
  const outbox = chat.outbox ?? [];
  const accepted = openClawQueuedInputs(chat);
  const { canSteer } = openClawTurnControls(chat);
  const totalCount = outbox.length + accepted.length;
  if (totalCount === 0) return null;

  const collapsible = totalCount > QUEUE_VISIBLE_ROWS && editing === null;
  let remainingBudget = collapsible && !showAll ? QUEUE_VISIBLE_ROWS : totalCount;
  const visibleOutbox = outbox.slice(0, remainingBudget);
  remainingBudget = Math.max(0, remainingBudget - visibleOutbox.length);
  const visibleAccepted = accepted.slice(0, remainingBudget);

  return (
    <section aria-label={gt("Message queue")} className="flex flex-col items-end gap-1.5">
      <ol id={listId} className="flex w-full flex-col items-end gap-1.5">
        {visibleOutbox.map((row, i) => {
          const summary = row.text || row.attachments.map((file) => file.name).join(", ");
          if (row.sessionId && row.sessionId !== chat.sessionId) {
            return (
              <li
                className="group/queued flex w-full flex-col items-end gap-1"
                key={row.sessionId + row.id}
              >
                <div className="flex min-w-0 max-w-[80%] flex-col gap-1 rounded-2xl border border-dashed border-muted-foreground/40 px-3 py-2 text-sm text-muted-foreground">
                  <span className="text-xs font-medium text-muted-foreground/80">
                    {gt("Previous session")}
                  </span>
                  {summary ? (
                    <p
                      className="whitespace-pre-wrap wrap-anywhere"
                      dir={markdownProseDirection(summary)}
                    >
                      {summary}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-0.5 pe-1 text-xs text-muted-foreground">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost-muted"
                          aria-label={gt("Remove")}
                          disabled={disabled}
                          onClick={() =>
                            change(
                              { action: "remove", itemId: row.id, revision: row.revision },
                              row.sessionId,
                            )
                          }
                        />
                      }
                    >
                      <XIcon />
                    </TooltipTrigger>
                    <TooltipPopup>
                      <T>Remove</T>
                    </TooltipPopup>
                  </Tooltip>
                </div>
              </li>
            );
          }

          const target = { itemId: row.id, revision: row.revision };
          const locked = disabled || row.state === "sending";
          const isEditing = editing?.id === row.id;
          const canSendNow =
            (row.state === "queued" && canSteer) ||
            (!chat.active && (row.state === "queued" || row.state === "paused"));
          const statusLabel =
            row.state === "failed"
              ? gt("Failed")
              : row.state === "unknown"
                ? gt("Delivery unconfirmed")
                : row.state === "paused"
                  ? gt("Paused")
                  : row.state === "sending"
                    ? gt("Sending…")
                    : gt("Queued");

          return (
            <li key={row.id} className="group/queued flex w-full flex-col items-end gap-1">
              <div
                className={cn(
                  "flex min-w-0 max-w-[80%] flex-col gap-1.5 rounded-2xl border border-dashed px-3 py-2 text-sm",
                  isEditing
                    ? "w-full border-primary/60 text-foreground"
                    : row.state === "failed"
                      ? "border-destructive/50 text-foreground"
                      : "border-muted-foreground/40 text-muted-foreground",
                )}
              >
                {isEditing ? (
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <div className="min-w-44 flex-1">
                      <Input
                        aria-label={gt("Edit queued message")}
                        value={editing.text}
                        size="sm"
                        onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                      />
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      disabled={locked || (!editing.text.trim() && !row.attachments.length)}
                      onClick={() => {
                        change({
                          ...target,
                          revision: editing.revision,
                          action: "edit",
                          text: editing.text,
                        });
                        setEditing(null);
                      }}
                    >
                      {gt("Save")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setEditing(null)}
                    >
                      {gt("Cancel")}
                    </Button>
                  </div>
                ) : summary ? (
                  <p
                    className="whitespace-pre-wrap wrap-anywhere"
                    dir={markdownProseDirection(summary)}
                  >
                    {summary}
                  </p>
                ) : null}
                {row.error ? (
                  <span role="status" className="text-xs text-destructive">
                    {row.error}
                  </span>
                ) : null}
              </div>

              {!isEditing ? (
                <div className="flex flex-wrap items-center justify-end gap-0.5 pe-1 text-xs text-muted-foreground">
                  <span
                    className={cn(
                      "me-1 px-1",
                      row.state === "failed" && "font-medium text-destructive",
                      row.state === "unknown" && "text-warning-foreground",
                    )}
                  >
                    {statusLabel}
                  </span>
                  {canSendNow ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={gt("Send now")}
                            disabled={locked}
                            onClick={() => change({ ...target, action: "sendNow" })}
                          />
                        }
                      >
                        <SendHorizontalIcon />
                      </TooltipTrigger>
                      <TooltipPopup>{gt("Send now")}</TooltipPopup>
                    </Tooltip>
                  ) : null}
                  {(row.state === "failed" || row.state === "unknown") && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={
                              row.state === "unknown" ? gt("Check delivery") : gt("Retry")
                            }
                            disabled={locked}
                            onClick={() => change({ ...target, action: "retry" })}
                          />
                        }
                      >
                        <RotateCcwIcon />
                      </TooltipTrigger>
                      <TooltipPopup>
                        {row.state === "unknown" ? gt("Check delivery") : gt("Retry")}
                      </TooltipPopup>
                    </Tooltip>
                  )}
                  {row.state !== "unknown" && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={gt("Edit")}
                            disabled={locked}
                            onClick={() =>
                              setEditing({ id: row.id, revision: row.revision, text: row.text })
                            }
                          />
                        }
                      >
                        <PencilIcon />
                      </TooltipTrigger>
                      <TooltipPopup>{gt("Edit")}</TooltipPopup>
                    </Tooltip>
                  )}
                  {i > 0 && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={gt("Move up")}
                            disabled={locked}
                            onClick={() => change({ ...target, action: "earlier" })}
                          />
                        }
                      >
                        <ArrowUpIcon />
                      </TooltipTrigger>
                      <TooltipPopup>{gt("Move up")}</TooltipPopup>
                    </Tooltip>
                  )}
                  {i < outbox.length - 1 && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={gt("Move down")}
                            disabled={locked}
                            onClick={() => change({ ...target, action: "later" })}
                          />
                        }
                      >
                        <ArrowDownIcon />
                      </TooltipTrigger>
                      <TooltipPopup>{gt("Move down")}</TooltipPopup>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost-muted"
                          aria-label={gt("Remove")}
                          disabled={locked}
                          onClick={() => change({ ...target, action: "remove" })}
                        />
                      }
                    >
                      <XIcon />
                    </TooltipTrigger>
                    <TooltipPopup>{gt("Remove")}</TooltipPopup>
                  </Tooltip>
                </div>
              ) : null}
            </li>
          );
        })}

        {visibleAccepted.map((row) => (
          <li key={row.id} className="group/queued flex w-full flex-col items-end gap-1">
            <div className="flex min-w-0 max-w-[80%] flex-col rounded-2xl border border-dashed border-muted-foreground/40 px-3 py-2 text-sm text-muted-foreground">
              <p
                className="whitespace-pre-wrap wrap-anywhere"
                dir={markdownProseDirection(row.text)}
              >
                {row.text}
              </p>
            </div>
            <div className="flex items-center gap-0.5 pe-1 text-xs text-muted-foreground">
              <span className="me-1 px-1">{gt("Queued")}</span>
              {row.canSteer && canSteer && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt("Send now")}
                        disabled={disabled}
                        onClick={() => pending(row.id, "steer")}
                      />
                    }
                  >
                    <SendHorizontalIcon />
                  </TooltipTrigger>
                  <TooltipPopup>{gt("Send now")}</TooltipPopup>
                </Tooltip>
              )}
              {row.runId && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt("Remove")}
                        disabled={disabled}
                        onClick={() => pending(row.id, "remove")}
                      />
                    }
                  >
                    <XIcon />
                  </TooltipTrigger>
                  <TooltipPopup>{gt("Remove")}</TooltipPopup>
                </Tooltip>
              )}
            </div>
          </li>
        ))}
      </ol>

      {collapsible ? (
        <div className="self-end pe-1 text-xs">
          <InlineButton
            tone="muted"
            aria-expanded={showAll}
            aria-controls={listId}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => setShowAll((value) => !value)}
          >
            {showAll
              ? gt("Show fewer")
              : gt(
                  "{count, plural, one {Show all {count} queued} other {Show all {count} queued}}",
                  { count: totalCount },
                )}
            <ChevronDownIcon
              aria-hidden
              className={cn(
                "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
                showAll && "rotate-180",
              )}
            />
          </InlineButton>
        </div>
      ) : null}
    </section>
  );
}

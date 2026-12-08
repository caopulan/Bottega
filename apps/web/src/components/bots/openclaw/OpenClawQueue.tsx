import type { OpenClawChat, OpenClawOutboxAction } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { useState } from "react";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";

type Chat = typeof OpenClawChat.Type;
export function OpenClawQueue({
  chat,
  disabled,
  change,
  pending,
}: {
  chat: Chat;
  disabled: boolean;
  change: (op: typeof OpenClawOutboxAction.Type, sessionId?: string) => void;
  pending: (id: string, action: "steer" | "remove" | "dismiss") => void;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState<{ id: string; revision: number; text: string } | null>(
    null,
  );
  const outbox = chat.outbox ?? [],
    accepted = chat.pendingInputs ?? [];
  if (!outbox.length && !accepted.length) return null;
  return (
    <div
      aria-label={gt("Message queue")}
      className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-border p-2 text-xs"
    >
      {outbox.map((row, i) => {
        if (row.sessionId && row.sessionId !== chat.sessionId)
          return (
            <div className="flex items-center gap-1" key={row.sessionId + row.id}>
              <span>
                {gt("Previous session")} ·{" "}
                {row.text || row.attachments.map((file) => file.name).join(", ")}
              </span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={disabled}
                onClick={() =>
                  change(
                    { action: "remove", itemId: row.id, revision: row.revision },
                    row.sessionId,
                  )
                }
              >
                {gt("Remove")}
              </Button>
            </div>
          );
        const target = { itemId: row.id, revision: row.revision };
        const locked = disabled || row.state === "sending";
        return (
          <div key={row.id} className="flex min-w-0 flex-wrap items-center gap-1">
            <span className="text-muted-foreground">
              {row.state === "failed"
                ? gt("Failed")
                : row.state === "unknown"
                  ? gt("Delivery unconfirmed")
                  : row.state === "paused"
                    ? gt("Paused")
                    : row.state === "sending"
                      ? gt("Sending…")
                      : gt("Queued")}
            </span>
            {editing?.id === row.id ? (
              <>
                <Input
                  aria-label={gt("Edit queued message")}
                  value={editing.text}
                  onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                />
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
                <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(null)}>
                  {gt("Cancel")}
                </Button>
              </>
            ) : (
              <>
                <span className="min-w-12 flex-1 truncate">
                  {row.text || row.attachments.map((a) => a.name).join(", ")}
                </span>
                {row.state !== "unknown" && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={locked}
                    variant="ghost"
                    onClick={() =>
                      setEditing({ id: row.id, revision: row.revision, text: row.text })
                    }
                  >
                    {gt("Edit")}
                  </Button>
                )}
                {i > 0 && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={locked}
                    variant="ghost"
                    onClick={() => change({ ...target, action: "earlier" })}
                  >
                    {gt("Move up")}
                  </Button>
                )}
                {i < outbox.length - 1 && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={locked}
                    variant="ghost"
                    onClick={() => change({ ...target, action: "later" })}
                  >
                    {gt("Move down")}
                  </Button>
                )}
                {(row.state === "failed" || row.state === "unknown" || row.state === "paused") && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={locked}
                    variant="outline"
                    onClick={() => change({ ...target, action: "retry" })}
                  >
                    {row.state === "unknown"
                      ? gt("Check delivery")
                      : row.state === "paused"
                        ? gt("Resume")
                        : gt("Retry")}
                  </Button>
                )}
                {row.state === "queued" && chat.inputCapabilities?.steer && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={locked}
                    variant="outline"
                    onClick={() => change({ ...target, action: "sendNow" })}
                  >
                    {gt("Send now")}
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  disabled={locked}
                  variant="ghost"
                  onClick={() => change({ ...target, action: "remove" })}
                >
                  {gt("Remove")}
                </Button>
              </>
            )}
            {row.error && (
              <span role="status" className="basis-full text-destructive">
                {row.error}
              </span>
            )}
          </div>
        );
      })}
      {accepted.map((row) => (
        <div key={row.id} className="flex min-w-0 items-center gap-1">
          <span className="text-muted-foreground">
            {row.state === "queued"
              ? gt("Queued on Gateway")
              : row.state === "cancelled"
                ? gt("Cancelled")
                : gt("Interrupted")}
          </span>
          <span className="flex-1 truncate">{row.text}</span>
          {row.canSteer && chat.inputCapabilities?.steer && (
            <Button
              type="button"
              size="xs"
              disabled={disabled}
              variant="outline"
              onClick={() => pending(row.id, "steer")}
            >
              {gt("Send now")}
            </Button>
          )}
          {((row.state === "queued" && row.runId) ||
            (row.state !== "queued" && chat.inputCapabilities?.dismiss)) && (
            <Button
              type="button"
              size="xs"
              disabled={disabled}
              variant="ghost"
              onClick={() => pending(row.id, row.state === "queued" ? "remove" : "dismiss")}
            >
              {gt("Remove")}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

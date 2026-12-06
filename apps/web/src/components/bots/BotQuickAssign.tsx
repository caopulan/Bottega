import { offersBots } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ChatAttachment, EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";
import { randomUUID } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { CollaborationWorkerBar } from "./collaboration/CollaborationDirectorySection";
import { OpenClawSourceCards } from "./openclaw/OpenClawProjectWork";
import { Textarea } from "../ui/textarea";

export function BotSourceCards({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const q = useEnvironmentQuery(
    offersBots(config)
      ? serverEnvironment.botWorkSource({ environmentId, input: { threadId } })
      : null,
  );
  const gt = useGT();
  return (
    <>
      <CollaborationWorkerBar environmentId={environmentId} threadId={threadId} />
      <OpenClawSourceCards
        env={environmentId}
        threadId={threadId}
        enabled={offersBots(config) && config?.openClawBots === true}
      />
      {q.data?.items.length ? (
        <div className="mx-auto w-full max-w-3xl space-y-1 px-3">
          {q.data.items.map((i) => (
            <Link
              key={i.id}
              to="/bots"
              search={{ env: environmentId, bot: i.botId, item: i.id }}
              className="block truncate text-xs text-muted-foreground underline"
            >
              {gt("Bot work")} · {i.title} ·{" "}
              {
                {
                  queued: gt("Queued"),
                  running: gt("Running"),
                  waiting: gt("Waiting"),
                  needs_you: gt("Needs you"),
                  done: gt("Completed"),
                  cancelled: gt("Cancelled"),
                  stopping: gt("Stopping"),
                }[i.state]
              }
              {i.preview && <span className="ml-2 text-foreground">{i.preview}</span>}
            </Link>
          ))}
        </div>
      ) : null}
    </>
  );
}
export function BotQuickAssign(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  threadId: ThreadId;
  botId: string;
  name: string;
  initialText: string;
  files: ReadonlyArray<{ id: string; name: string }>;
  prepare: (ids: ReadonlySet<string>) => Promise<ReadonlyArray<ChatAttachment>>;
  close: () => void;
  sent: (ids: ReadonlySet<string>) => void;
}) {
  const gt = useGT(),
    [text, setText] = useState(props.initialText),
    [selected, setSelected] = useState(() => new Set(props.files.map((f) => f.id)));
  const [request, setRequest] = useState(randomUUID),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const project = useProjects().find(
    (p) => p.environmentId === props.environmentId && p.id === props.projectId,
  );
  const submit = useAtomCommand(serverEnvironment.botWorkSubmit),
    can = useAtomValue(serverEnvironment.botWorkSubmit.permissionAtom(props.environmentId));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) props.close();
      }}
    >
      <DialogPopup>
        <DialogTitle>{props.name}</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {gt("Project")} · {project?.title ?? props.projectId}
        </p>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim() || !can || busy) return;
            setBusy(true);
            try {
              const attachments = await props.prepare(selected);
              const r = await submit({
                environmentId: props.environmentId,
                input: {
                  botId: props.botId,
                  projectId: props.projectId,
                  sourceThreadId: props.threadId,
                  requestId: request,
                  instruction: text,
                  attachments,
                },
              });
              if (r._tag === "Success") props.sent(selected);
              else setError(String(squashAtomCommandFailure(r)));
            } catch (e) {
              setError(String(e));
            }
            setBusy(false);
          }}
        >
          <Textarea
            value={text}
            aria-label={gt("Assign work")}
            autoFocus
            onChange={(e) => {
              setText(e.target.value);
              setRequest(randomUUID());
            }}
          />
          {props.files.map((f) => (
            <Button
              key={f.id}
              type="button"
              variant={selected.has(f.id) ? "default" : "outline"}
              aria-pressed={selected.has(f.id)}
              onClick={() => {
                const next = new Set(selected);
                if (next.has(f.id)) next.delete(f.id);
                else next.add(f.id);
                setSelected(next);
                setRequest(randomUUID());
              }}
            >
              {f.name}
            </Button>
          ))}
          {error && <p role="alert">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={!can || busy || !text.trim()}>
              {gt("Assign")}
            </Button>
            <Button disabled={busy} type="button" variant="ghost" onClick={props.close}>
              {gt("Cancel")}
            </Button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

import { Link } from "@tanstack/react-router";
import {
  openClawAllows,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { randomUUID } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { Textarea } from "../../ui/textarea";
import {
  agentSearch,
  ClawNotice,
  type AgentTarget,
  useClawDirectory,
  useClawMutation,
} from "./shared";

export function OpenClawAssignDialog(
  props: AgentTarget & {
    name: string;
    projectId: ProjectId;
    threadId: ThreadId;
    initialText: string;
    hasAttachments: boolean;
    close: () => void;
    sent: () => void;
  },
) {
  const gt = useGT();
  const [text, setText] = useState(props.initialText);
  const [requestId, setRequestId] = useState(randomUUID);
  const action = useClawMutation(props.env, serverEnvironment.openClawAssign);
  const directory = useClawDirectory(props.env);
  const allowed =
    action.allowed &&
    directory.data?.bindingId === props.agent.bindingId &&
    directory.data.state === "ready" &&
    openClawAllows(directory.data.scopes, "chat");
  const project = useProjects().find(
    (p) => p.environmentId === props.env && p.id === props.projectId,
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !action.busy) props.close();
      }}
    >
      <DialogPopup>
        <DialogTitle>{gt("Assign to {name}", { name: props.name })}</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {gt("{project} · OpenClaw", { project: project?.title ?? props.projectId })}
        </p>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (allowed && text.trim())
              void action.submit(
                {
                  ...props.agent,
                  projectId: props.projectId,
                  sourceThreadId: props.threadId,
                  requestId,
                  instruction: text.trim(),
                },
                props.sent,
              );
          }}
        >
          <Textarea
            required
            autoFocus
            rows={3}
            maxLength={32000}
            aria-label={gt("Assign work")}
            value={text}
            disabled={action.busy}
            onChange={(e) => {
              setText(e.target.value);
              setRequestId(randomUUID());
            }}
          />
          {props.hasAttachments && (
            <ClawNotice
              message={gt(
                "This assignment sends your instructions and project location. Attachments stay in the project draft.",
              )}
            />
          )}
          <ClawNotice
            message={
              action.error ||
              directory.error ||
              (!allowed ? gt("This Gateway is not available for assignments.") : null)
            }
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={!allowed || action.busy || !text.trim()}>
              {gt("Assign")}
            </Button>
            <Button variant="ghost" disabled={action.busy} onClick={props.close}>
              {gt("Cancel")}
            </Button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

export function OpenClawSourceCards({
  env,
  threadId,
  enabled,
}: {
  env: EnvironmentId;
  threadId: ThreadId;
  enabled: boolean;
}) {
  const gt = useGT();
  const source = useEnvironmentQuery(
    enabled ? serverEnvironment.openClawSource({ environmentId: env, input: { threadId } }) : null,
  );
  if (!source.data?.items.length) return null;
  const names = {
    pending: gt("Queued"),
    running: gt("Running"),
    needs_you: gt("Needs you"),
    done: gt("Completed"),
    stopped: gt("Stopped"),
    failed: gt("Failed"),
    unavailable: gt("Unavailable"),
  };
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-1 px-3">
      {source.data.items.map((i) => (
        <Link
          key={i.id}
          to="/bots"
          search={agentSearch({ env, agent: i }, i.sessionKey)}
          className="flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-xs hover:bg-accent"
        >
          <span className="shrink-0 text-muted-foreground">OpenClaw</span>
          <span className="min-w-0 truncate">{i.title}</span>
          <span className="shrink-0 text-muted-foreground">{names[i.status]}</span>
          {i.preview && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{i.preview}</span>
          )}
        </Link>
      ))}
      <ClawNotice message={source.error} />
    </div>
  );
}

import type { CollaborationProposal, EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { ArrowUpRightIcon, PlayIcon, ShieldAlertIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { randomUUID } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { ClawNotice, ClawTime, useClawMutation } from "../openclaw/shared";

function ProposalDecisionCard(props: {
  readonly env: EnvironmentId;
  readonly proposal: CollaborationProposal;
  readonly hideWorkerLink?: boolean | undefined;
}) {
  const { env, proposal, hideWorkerLink } = props;
  const gt = useGT();
  const decide = useClawMutation(env, serverEnvironment.collaborationDecide);
  const [requestId, setRequestId] = useState(randomUUID);
  const workerShell = useQuietThreadShell({
    environmentId: env,
    threadId: proposal.workerThreadId,
  });
  const workerTitle = workerShell?.title?.trim() || proposal.workerThreadId;
  const shortWorkerId = proposal.workerThreadId.slice(0, 8);

  const submitDecision = (decision: "approve" | "reject") => {
    void decide.submit(
      {
        roomId: proposal.roomId,
        requestId,
        proposalId: proposal.id,
        workerThreadId: proposal.workerThreadId,
        instruction: proposal.instruction,
        decision,
      },
      () => setRequestId(randomUUID()),
    );
  };

  return (
    <article
      aria-label={gt("Proposed worker instruction from {bot}", { bot: proposal.memberName })}
      className="grid gap-2 rounded-lg border border-border bg-background p-3 shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge variant="warning" size="sm">
            {gt("Awaiting your confirmation")}
          </Badge>
          <span className="font-medium text-foreground">{proposal.memberName}</span>
          <span className="text-muted-foreground">→</span>
          <span className="truncate font-medium text-foreground">{workerTitle}</span>
          <code className="rounded bg-muted px-1 py-0.5 text-2xs text-muted-foreground">
            #{shortWorkerId}
          </code>
        </div>
        <div className="flex items-center gap-2 text-muted-foreground">
          <ClawTime at={proposal.createdAt} />
          {!hideWorkerLink && (
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: env, threadId: proposal.workerThreadId }}
              className="inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-2 hover:underline"
            >
              {gt("Open worker")}
              <ArrowUpRightIcon className="size-3" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-1">
        <span className="text-2xs font-medium text-muted-foreground">
          {gt("Instruction to run on worker")}
        </span>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border/80 bg-muted/40 p-2.5 font-mono text-xs text-foreground">
          {proposal.instruction}
        </pre>
      </div>

      <ClawNotice message={decide.error} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          <T>
            Starts a new turn on <Var>{workerTitle}</Var> only when you confirm.
          </T>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!decide.allowed || !decide.online || decide.busy}
            onClick={() => submitDecision("reject")}
          >
            <XIcon />
            {gt("Reject")}
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={!decide.allowed || !decide.online || decide.busy}
            onClick={() => submitDecision("approve")}
          >
            <PlayIcon />
            {gt("Confirm & run turn")}
          </Button>
        </div>
      </div>
    </article>
  );
}

export function CollaborationPendingProposals(props: {
  readonly env: EnvironmentId;
  readonly proposals: readonly CollaborationProposal[];
  readonly hideWorkerLink?: boolean | undefined;
}) {
  const gt = useGT();
  if (props.proposals.length === 0) return null;
  return (
    <section
      aria-label={gt("Pending worker instructions")}
      className="grid gap-2 rounded-xl border border-warning/35 bg-warning/5 p-2.5"
    >
      <div className="flex items-center gap-1.5 px-0.5 text-xs font-medium text-foreground">
        <ShieldAlertIcon className="size-3.5 shrink-0 text-warning-foreground" />
        <span>{gt("Bot proposals require your confirmation")}</span>
        <Badge variant="warning" size="sm">
          {props.proposals.length}
        </Badge>
      </div>
      <div className="grid max-h-72 gap-2 overflow-y-auto">
        {props.proposals.map((proposal) => (
          <ProposalDecisionCard
            key={proposal.id}
            env={props.env}
            proposal={proposal}
            hideWorkerLink={props.hideWorkerLink}
          />
        ))}
      </div>
    </section>
  );
}

export function CollaborationProposalHistory(props: {
  readonly env: EnvironmentId;
  readonly proposals: readonly CollaborationProposal[];
}) {
  const gt = useGT();
  if (props.proposals.length === 0) return null;
  const stateMeta = {
    pending: { label: gt("Pending"), variant: "warning" as const },
    approved: { label: gt("Confirmed & sent"), variant: "success" as const },
    rejected: { label: gt("Rejected"), variant: "secondary" as const },
    failed: { label: gt("Failed"), variant: "error" as const },
    cancelled: { label: gt("Cancelled"), variant: "outline" as const },
  };
  return (
    <details className="rounded-lg border border-border bg-background/60 p-2.5 text-xs">
      <summary className="cursor-pointer font-medium text-muted-foreground select-none">
        {gt("Proposal history ({count})", { count: props.proposals.length })}
      </summary>
      <div className="mt-2 grid gap-2 divide-y divide-border">
        {props.proposals.map((proposal) => {
          const meta = stateMeta[proposal.state];
          return (
            <div key={proposal.id} className="grid gap-1 pt-2 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <Badge variant={meta.variant} size="sm">
                    {meta.label}
                  </Badge>
                  <span className="font-medium text-foreground">{proposal.memberName}</span>
                </div>
                <ClawTime at={proposal.resolvedAt ?? proposal.createdAt} />
              </div>
              <p className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-2xs text-muted-foreground">
                {proposal.instruction}
              </p>
              {proposal.detail && (
                <p className="text-2xs text-destructive-foreground">{proposal.detail}</p>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

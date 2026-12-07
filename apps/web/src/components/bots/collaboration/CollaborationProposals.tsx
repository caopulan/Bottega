import type { CollaborationProposal } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { Badge } from "../../ui/badge";
import { ClawTime } from "../openclaw/shared";

export function CollaborationProposalHistory(props: {
  readonly proposals: readonly CollaborationProposal[];
}) {
  const gt = useGT();
  if (props.proposals.length === 0) return null;
  const stateMeta = {
    pending: { label: gt("Pending"), variant: "warning" as const },
    approved: { label: gt("Sent to worker"), variant: "success" as const },
    rejected: { label: gt("Rejected"), variant: "secondary" as const },
    failed: { label: gt("Failed"), variant: "error" as const },
    cancelled: { label: gt("Cancelled"), variant: "outline" as const },
  };
  return (
    <details className="rounded-lg border border-border bg-background/60 p-2.5 text-xs">
      <summary className="cursor-pointer font-medium text-muted-foreground select-none">
        {gt("Worker instruction history ({count})", { count: props.proposals.length })}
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

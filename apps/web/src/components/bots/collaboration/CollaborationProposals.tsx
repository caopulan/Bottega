import type { CollaborationProposal, EnvironmentId } from "@renaissancemind/contracts";
import { useState } from "react";
import { useGT } from "gt-react";
import { serverEnvironment } from "~/state/server";
import { randomUUID } from "~/lib/utils";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/textarea";
import { ClawTime, ClawNotice, useClawMutation } from "../openclaw/shared";

export function WorkerProposal({
  env,
  proposal,
  canDecide,
}: {
  env: EnvironmentId;
  proposal: CollaborationProposal;
  canDecide: boolean;
}) {
  const gt = useGT();
  const action = useClawMutation(env, serverEnvironment.collaborationDecide);
  const [edit, setEdit] = useState<string | null>(null);
  const [request, setRequest] = useState(randomUUID);
  const pending = proposal.state === "pending";
  const labels = {
    pending: gt("Pending"),
    approved: proposal.runId ? gt("Sent to worker") : gt("Sending…"),
    rejected: gt("Rejected"),
    failed: gt("Failed"),
    cancelled: gt("Cancelled"),
  };
  const decide = (decision: "approve" | "reject") =>
    void action.submit({
      roomId: proposal.roomId,
      proposalId: proposal.id,
      workerThreadId: proposal.workerThreadId,
      instruction: proposal.instruction,
      requestId: request + ":" + decision,
      decision,
      ...(decision === "approve" && edit !== null && { editedInstruction: edit.trim() }),
    });
  return (
    <section className="grid min-w-0 gap-2 rounded-xl border border-border bg-card/60 px-3.5 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{gt("Worker instruction")}</span>
        <span>· {proposal.memberName}</span>
        <Badge
          size="sm"
          variant={pending ? "warning" : proposal.state === "failed" ? "error" : "secondary"}
        >
          {labels[proposal.state]}
        </Badge>
        <span className="ml-auto">
          <ClawTime at={proposal.createdAt} />
        </span>
      </div>
      {edit !== null && pending ? (
        <Textarea
          aria-label={gt("Worker instruction")}
          value={edit}
          disabled={action.busy}
          onChange={(e) => {
            setEdit(e.target.value);
            setRequest(randomUUID());
          }}
        />
      ) : (
        <p className="whitespace-pre-wrap break-words">
          {proposal.dispatchedInstruction ?? proposal.instruction}
        </p>
      )}
      {pending && canDecide && action.allowed && (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="xs"
            disabled={!action.online || action.busy || !(edit ?? proposal.instruction).trim()}
            onClick={() => decide("approve")}
          >
            {gt("Send to worker")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              setEdit(edit === null ? proposal.instruction : null);
              setRequest(randomUUID());
            }}
          >
            {edit === null ? gt("Edit") : gt("Cancel edit")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={!action.online || action.busy}
            onClick={() => decide("reject")}
          >
            {gt("Dismiss")}
          </Button>
        </div>
      )}
      <ClawNotice message={action.error || proposal.detail} />
    </section>
  );
}

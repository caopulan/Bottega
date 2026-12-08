import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { ShieldCheckIcon } from "lucide-react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useNowSecond } from "~/hooks/useNowSecond";
import { Button } from "../../ui/button";

type Approval = typeof OpenClawApproval.Type;
type Decision = NonNullable<Approval["allowedDecisions"]>[number];

function ApprovalCountdown({ deadline }: { deadline: number }) {
  const gt = useGT();
  const now = useNowSecond();
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span className={seconds <= 15 ? "text-warning-foreground" : "text-muted-foreground"}>
      {seconds ? gt("Expires in {seconds}s", { seconds }) : gt("Expired")}
    </span>
  );
}

export function OpenClawApprovalCard({
  approval,
  disabled,
  onDecide,
}: {
  readonly approval: Approval;
  readonly disabled: boolean;
  readonly onDecide: (decision: Decision) => void;
}) {
  const gt = useGT();
  const expired = useDeadlinePassed(approval.expiresAtMs ?? null);
  const description = approval.description ?? approval.detail;
  const title =
    approval.title && approval.title !== approval.command
      ? approval.title
      : gt("Approval required");
  return (
    <section className="grid min-w-0 gap-2 rounded-xl border border-border bg-card p-3">
      <header className="flex items-center gap-2">
        <ShieldCheckIcon aria-hidden className="size-4 shrink-0 text-warning-foreground" />
        <h3 className="min-w-0 flex-1 break-words text-sm font-semibold">{title}</h3>
        {approval.expiresAtMs !== undefined && (
          <span className="shrink-0 text-xs tabular-nums">
            <ApprovalCountdown deadline={approval.expiresAtMs} />
          </span>
        )}
      </header>
      {description && (
        <p className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-sm">
          {description}
        </p>
      )}
      {approval.command && (
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-xs">
          {approval.command}
        </pre>
      )}
      {approval.cwd && (
        <p className="break-all text-xs text-muted-foreground">
          {gt("Working directory")} · {approval.cwd}
        </p>
      )}
      {approval.warning && (
        <p className="break-words text-sm font-medium text-warning-foreground">
          {approval.warning}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(approval.allowedDecisions ?? (["allow-once", "deny"] as const)).map((decision) => (
          <Button
            key={decision}
            size="sm"
            variant={decision === "allow-once" ? "default" : "outline"}
            disabled={disabled || expired}
            onClick={() => onDecide(decision)}
          >
            {decision === "allow-once"
              ? gt("Allow once")
              : decision === "allow-always"
                ? gt("Always allow")
                : gt("Deny")}
          </Button>
        ))}
      </div>
    </section>
  );
}

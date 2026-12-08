import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { FolderIcon, ShieldAlertIcon, TerminalIcon } from "lucide-react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useNowSecond } from "~/hooks/useNowSecond";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";

type Approval = typeof OpenClawApproval.Type;
type Decision = NonNullable<Approval["allowedDecisions"]>[number];

function ApprovalCountdown({ deadline }: { deadline: number }) {
  const gt = useGT();
  const now = useNowSecond();
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 font-medium text-xs tabular-nums",
        seconds <= 15
          ? "bg-warning/15 text-warning-foreground"
          : "bg-muted/70 text-muted-foreground",
      )}
    >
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
  const HeaderIcon = approval.command ? TerminalIcon : ShieldAlertIcon;

  return (
    <section className="grid min-w-0 gap-2.5 rounded-2xl border border-warning/30 bg-card/95 px-3.5 py-3 shadow-xs">
      <header className="flex min-w-0 items-center gap-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-warning/15 text-warning">
          <HeaderIcon aria-hidden className="size-3.5" />
        </span>
        <h3 className="min-w-0 flex-1 truncate font-medium text-sm text-foreground">{title}</h3>
        {approval.expiresAtMs !== undefined && (
          <ApprovalCountdown deadline={approval.expiresAtMs} />
        )}
      </header>
      {description && (
        <p className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere text-muted-foreground text-xs leading-relaxed">
          {description}
        </p>
      )}
      {approval.command && (
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border/70 bg-muted/60 px-3 py-2 font-mono text-xs leading-5 text-foreground select-text">
          {approval.command}
        </pre>
      )}
      {approval.cwd && (
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <FolderIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate font-mono">{approval.cwd}</span>
        </div>
      )}
      {approval.warning && (
        <p className="wrap-anywhere rounded-lg bg-warning/10 px-2.5 py-1.5 font-medium text-warning-foreground text-xs">
          {approval.warning}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
        {(approval.allowedDecisions ?? (["allow-once", "deny"] as const)).map((decision) => (
          <Button
            key={decision}
            size="xs"
            variant={
              decision === "allow-once"
                ? "default"
                : decision === "allow-always"
                  ? "secondary"
                  : "outline"
            }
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

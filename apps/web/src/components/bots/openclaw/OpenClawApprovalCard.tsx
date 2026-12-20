import { openClawApprovalDetails } from "@renaissancemind/client-runtime/openClawAttention";
import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { FolderIcon, ShieldAlertIcon, TerminalIcon } from "lucide-react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { OpenClawAttentionCard } from "./OpenClawAttentionCard";
import { Button } from "../../ui/button";

type Approval = typeof OpenClawApproval.Type;
type Decision = NonNullable<Approval["allowedDecisions"]>[number];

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
  const { command, description, context, decisions } = openClawApprovalDetails(approval);
  const title =
    approval.title && approval.title !== approval.command
      ? approval.title
      : gt("Approval required");
  const HeaderIcon = command ? TerminalIcon : ShieldAlertIcon;
  return (
    <OpenClawAttentionCard
      title={title}
      icon={<HeaderIcon />}
      variant={approval.severity === "critical" ? "error" : "warning"}
      expiresAtMs={approval.expiresAtMs}
      expired={expired}
    >
      {(context || approval.severity) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {approval.severity === "critical" ? (
            <strong className="text-destructive">{gt("Critical")}</strong>
          ) : approval.severity === "warning" ? (
            <strong className="text-warning-foreground">{gt("Warning")}</strong>
          ) : null}
          {context && <span className="wrap-anywhere font-mono">{context}</span>}
        </div>
      )}
      {description && (
        <p className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere text-muted-foreground text-xs leading-relaxed">
          {description}
        </p>
      )}
      {command && (
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border/70 bg-muted/60 px-3 py-2 font-mono text-xs leading-5 text-foreground select-text">
          {command}
        </pre>
      )}
      {approval.cwd && (
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <FolderIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="wrap-anywhere font-mono">{approval.cwd}</span>
        </div>
      )}
      {approval.warning && (
        <p className="wrap-anywhere rounded-lg bg-warning/10 px-2.5 py-1.5 font-medium text-warning-foreground text-xs">
          {approval.warning}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
        {decisions.map((decision) => (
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
    </OpenClawAttentionCard>
  );
}

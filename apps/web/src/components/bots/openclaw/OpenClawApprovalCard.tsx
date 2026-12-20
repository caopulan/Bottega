import {
  openClawApprovalDetails,
  type OpenClawDisclosure,
} from "@renaissancemind/client-runtime/openClawAttention";
import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { FolderIcon, ShieldIcon, TerminalIcon } from "lucide-react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";
import { OpenClawAttentionCard } from "./OpenClawAttentionCard";

type Approval = typeof OpenClawApproval.Type;
type Decision = NonNullable<Approval["allowedDecisions"]>[number];

export function OpenClawApprovalCard({
  approval,
  disabled,
  onDecide,
  disclosure,
}: {
  readonly disclosure: OpenClawDisclosure;
  readonly approval: Approval;
  readonly disabled: boolean;
  readonly onDecide: (decision: Decision) => void;
}) {
  const gt = useGT();
  const expired = useDeadlinePassed(approval.expiresAtMs ?? null);
  const { command, description, context, decisions, variant } = openClawApprovalDetails(approval);
  const title =
    approval.title && approval.title !== approval.command
      ? approval.title
      : gt("Approval required");
  const HeaderIcon = command ? TerminalIcon : ShieldIcon;
  return (
    <OpenClawAttentionCard
      disclosure={disclosure}
      title={title}
      icon={<HeaderIcon />}
      variant={variant}
      expiresAtMs={approval.expiresAtMs}
      expired={expired}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        {(context || approval.severity === "critical" || approval.severity === "warning") && (
          <div className="flex w-full flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {approval.severity === "critical" ? (
              <strong className="text-destructive">{gt("Critical")}</strong>
            ) : approval.severity === "warning" ? (
              <strong className="text-warning-foreground">{gt("Warning")}</strong>
            ) : null}
            {context && <span className="wrap-anywhere font-mono">{context}</span>}
          </div>
        )}
        {description && (
          <p
            className={cn(
              "min-w-0 whitespace-pre-wrap wrap-anywhere text-secondary-label text-sm leading-relaxed",
              !command && !context && variant === "default" && "ps-6.5",
            )}
          >
            {description}
          </p>
        )}
        {command && (
          <pre className="w-full whitespace-pre-wrap wrap-anywhere rounded-lg bg-muted/70 px-3 py-2 font-mono text-xs leading-5 text-foreground select-text">
            {command}
          </pre>
        )}
        {approval.cwd && (
          <div className="flex w-full min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <FolderIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="wrap-anywhere font-mono">{approval.cwd}</span>
          </div>
        )}
        {approval.warning && (
          <p className="w-full wrap-anywhere rounded-lg bg-warning/10 px-2.5 py-1.5 font-medium text-warning-foreground text-xs">
            {approval.warning}
          </p>
        )}
        <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {decisions.map((decision) => (
            <Button
              key={decision}
              size="sm-pill"
              variant={
                decision === "allow-once"
                  ? "default"
                  : decision === "allow-always"
                    ? "secondary"
                    : "ghost-muted"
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
      </div>
    </OpenClawAttentionCard>
  );
}

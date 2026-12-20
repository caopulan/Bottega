import {
  openClawApprovalDetails,
  type OpenClawDisclosure,
} from "@renaissancemind/client-runtime/openClawAttention";
import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { useDeadlinePassed } from "../../../lib/clock";
import { cn } from "../../../lib/cn";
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

  return (
    <OpenClawAttentionCard
      disclosure={disclosure}
      title={title}
      icon={command ? "terminal" : "exclamationmark.shield"}
      variant={variant}
      expired={expired}
      expiresAtMs={approval.expiresAtMs}
    >
      {approval.severity === "critical" ? (
        <AppText className="font-t3-semibold text-xs text-destructive">{gt("Critical")}</AppText>
      ) : approval.severity === "warning" ? (
        <AppText className="font-t3-semibold text-xs text-warning-foreground">
          {gt("Warning")}
        </AppText>
      ) : null}
      {context ? (
        <AppText selectable className="font-mono text-xs text-foreground-muted">
          {context}
        </AppText>
      ) : null}
      {description ? (
        <AppText
          selectable
          className={cn(
            "text-sm leading-relaxed text-foreground-secondary",
            !command && !context && variant === "default" && "ps-7 -mt-1",
          )}
        >
          {description}
        </AppText>
      ) : null}
      {command ? (
        <View className="rounded-lg bg-subtle px-3 py-2.5">
          <AppText selectable className="font-mono text-xs text-foreground">
            {command}
          </AppText>
        </View>
      ) : null}
      {approval.cwd ? (
        <View className="flex-row items-center gap-1.5">
          <SymbolView
            name="folder"
            size={13}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
          <AppText selectable className="min-w-0 flex-1 font-mono text-xs text-foreground-muted">
            {approval.cwd}
          </AppText>
        </View>
      ) : null}
      {approval.warning ? (
        <View className="rounded-xl bg-warning/15 px-3 py-2">
          <AppText className="font-t3-medium text-xs text-warning-foreground">
            {approval.warning}
          </AppText>
        </View>
      ) : null}
      <View className="flex-row flex-wrap justify-end gap-2 pt-0.5">
        {decisions.map((decision) => (
          <Button
            key={decision}
            size="compact"
            label={
              decision === "allow-once"
                ? gt("Allow once")
                : decision === "allow-always"
                  ? gt("Always allow")
                  : gt("Deny")
            }
            tone={
              decision === "allow-once"
                ? "primary"
                : decision === "allow-always"
                  ? "secondary"
                  : "text"
            }
            disabled={disabled || expired}
            onPress={() => onDecide(decision)}
          />
        ))}
      </View>
    </OpenClawAttentionCard>
  );
}

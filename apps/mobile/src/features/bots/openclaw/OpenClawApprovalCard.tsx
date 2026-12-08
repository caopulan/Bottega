import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import { useVisibleSecondClock } from "../../threads/use-visible-second-clock";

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
  const now = useVisibleSecondClock(approval.expiresAtMs !== undefined);
  const remaining =
    approval.expiresAtMs === undefined
      ? null
      : Math.max(0, Math.ceil((approval.expiresAtMs - now) / 1000));
  const description = approval.description ?? approval.detail;
  const title =
    approval.title && approval.title !== approval.command
      ? approval.title
      : gt("Approval required");
  return (
    <View className="min-w-0 gap-2 rounded-xl border border-border bg-subtle p-3">
      <View className="flex-row items-center gap-2">
        <SymbolView name="exclamationmark.shield" size={16} tintColorClassName="accent-primary" />
        <AppText className="min-w-0 flex-1 font-t3-semibold text-sm">{title}</AppText>
        {remaining !== null && (
          <AppText className="text-xs tabular-nums text-foreground-muted">
            {remaining ? gt("Expires in {seconds}s", { seconds: remaining }) : gt("Expired")}
          </AppText>
        )}
      </View>
      {description ? <AppText selectable>{description}</AppText> : null}
      {approval.command ? (
        <AppText selectable className="rounded-md bg-screen p-2 font-mono text-xs">
          {approval.command}
        </AppText>
      ) : null}
      {approval.cwd ? (
        <AppText selectable className="text-xs text-foreground-muted">
          {gt("Working directory")} · {approval.cwd}
        </AppText>
      ) : null}
      {approval.warning ? (
        <AppText className="font-t3-medium text-warning-foreground">{approval.warning}</AppText>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        {(approval.allowedDecisions ?? (["allow-once", "deny"] as const)).map((decision) => (
          <Button
            key={decision}
            label={
              decision === "allow-once"
                ? gt("Allow once")
                : decision === "allow-always"
                  ? gt("Always allow")
                  : gt("Deny")
            }
            tone={decision === "allow-once" ? "primary" : "secondary"}
            disabled={disabled || remaining === 0}
            onPress={() => onDecide(decision)}
          />
        ))}
      </View>
    </View>
  );
}

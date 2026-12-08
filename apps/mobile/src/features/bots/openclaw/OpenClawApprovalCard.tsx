import type { OpenClawApproval } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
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
    <View className="min-w-0 gap-2.5 rounded-2xl border border-warning/30 bg-grouped-card p-3.5">
      <View className="flex-row items-center gap-2.5">
        <View className="size-7 shrink-0 items-center justify-center rounded-lg bg-warning/15">
          <SymbolView
            name={approval.command ? "terminal" : "exclamationmark.shield"}
            size={15}
            tintColorClassName="accent-warning-foreground"
            type="monochrome"
          />
        </View>
        <AppText className="min-w-0 flex-1 font-t3-semibold text-sm text-foreground">
          {title}
        </AppText>
        {remaining !== null && (
          <View
            className={cn(
              "rounded-full px-2 py-0.5",
              remaining <= 15 ? "bg-warning/20" : "bg-subtle-strong",
            )}
          >
            <AppText
              className={cn(
                "font-t3-medium text-2xs tabular-nums",
                remaining <= 15 ? "text-warning-foreground" : "text-foreground-muted",
              )}
            >
              {remaining ? gt("Expires in {seconds}s", { seconds: remaining }) : gt("Expired")}
            </AppText>
          </View>
        )}
      </View>
      {description ? (
        <AppText selectable className="text-xs leading-relaxed text-foreground-muted">
          {description}
        </AppText>
      ) : null}
      {approval.command ? (
        <View className="rounded-xl border border-border-subtle bg-subtle px-3 py-2.5">
          <AppText selectable className="font-mono text-xs text-foreground">
            {approval.command}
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
          <AppText
            selectable
            numberOfLines={1}
            className="min-w-0 flex-1 font-mono text-xs text-foreground-muted"
          >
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
        {(approval.allowedDecisions ?? (["allow-once", "deny"] as const)).map((decision) => (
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
            tone={decision === "allow-once" ? "primary" : "secondary"}
            disabled={disabled || remaining === 0}
            onPress={() => onDecide(decision)}
          />
        ))}
      </View>
    </View>
  );
}

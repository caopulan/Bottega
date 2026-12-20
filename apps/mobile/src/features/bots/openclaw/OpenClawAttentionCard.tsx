import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { useVisibleSecondClock } from "../../threads/use-visible-second-clock";

function RequestCountdown({ deadline }: { deadline: number }) {
  const gt = useGT();
  const now = useVisibleSecondClock(true);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <View
      className={cn(
        "shrink rounded-full px-2 py-0.5",
        seconds <= 15 ? "bg-warning/20" : "bg-subtle-strong",
      )}
    >
      <AppText
        className={cn(
          "font-t3-medium text-2xs tabular-nums",
          seconds <= 15 ? "text-warning-foreground" : "text-foreground-muted",
        )}
      >
        {seconds ? gt("Expires in {seconds}s", { seconds }) : gt("Expired")}
      </AppText>
    </View>
  );
}

export function OpenClawAttentionCard({
  title,
  icon,
  variant = "default",
  expiresAtMs,
  expired,
  children,
}: {
  title: string;
  icon: AppSymbolName;
  variant?: "default" | "warning" | "error";
  expiresAtMs?: number | undefined;
  expired: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(true);
  return (
    <View
      className={cn(
        "min-w-0 gap-2.5 rounded-[20px] border bg-card-alt p-4",
        variant === "error"
          ? "border-destructive/40"
          : variant === "warning"
            ? "border-warning/30"
            : "border-border",
      )}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        className="min-h-9 flex-row items-center gap-2"
        hitSlop={4}
      >
        <SymbolView
          name={icon}
          size={18}
          tintColorClassName={
            variant === "error"
              ? "accent-destructive"
              : variant === "warning"
                ? "accent-warning-foreground"
                : "accent-icon-muted"
          }
          type="monochrome"
        />
        <AppText
          numberOfLines={expanded ? undefined : 1}
          className="min-w-0 flex-1 font-t3-semibold text-sm text-foreground"
        >
          {title}
        </AppText>
        {expired ? (
          <AppText className="text-2xs text-foreground-muted">{gt("Expired")}</AppText>
        ) : expiresAtMs !== undefined ? (
          <RequestCountdown deadline={expiresAtMs} />
        ) : null}
        <SymbolView
          name={expanded ? "chevron.up" : "chevron.down"}
          size={12}
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
      {expanded && children}
    </View>
  );
}

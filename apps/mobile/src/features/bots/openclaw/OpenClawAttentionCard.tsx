import {
  openClawCountdown,
  type OpenClawDisclosure,
} from "@renaissancemind/client-runtime/openClawAttention";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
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
    <View className="flex-row items-center gap-1">
      <SymbolView
        name="clock"
        size={13}
        tintColorClassName={seconds <= 15 ? "accent-warning-foreground" : "accent-icon-muted"}
      />
      <AppText
        accessibilityLabel={seconds ? gt("Expires in {seconds}s", { seconds }) : gt("Expired")}
        className={cn(
          "text-xs tabular-nums",
          seconds <= 15 ? "text-warning-foreground" : "text-foreground-muted",
        )}
      >
        {openClawCountdown(seconds)}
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
  disclosure: { expanded, divided, setExpanded },
  children,
}: {
  title: string;
  icon: AppSymbolName;
  variant?: "default" | "warning" | "error";
  expiresAtMs?: number | undefined;
  expired: boolean;
  disclosure: OpenClawDisclosure;
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <View className={cn("min-w-0", divided && "border-t border-border-subtle")}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        className="min-h-12 flex-row items-center gap-2.5 py-2.5 active:opacity-70"
      >
        <SymbolView
          name={icon}
          size={18}
          tintColorClassName={
            variant === "error"
              ? "accent-destructive"
              : variant === "warning"
                ? "accent-warning-foreground"
                : expanded
                  ? "accent-primary"
                  : "accent-icon-muted"
          }
          type="monochrome"
        />
        <AppText
          numberOfLines={expanded ? undefined : 1}
          className={cn(
            "min-w-0 flex-1 text-sm",
            expanded ? "font-t3-semibold" : "font-t3-medium text-foreground-secondary",
          )}
        >
          {title}
        </AppText>
        {expired ? (
          <AppText className="text-xs text-foreground-muted">{gt("Expired")}</AppText>
        ) : expiresAtMs !== undefined ? (
          <RequestCountdown deadline={expiresAtMs} />
        ) : null}
        <SymbolView
          name={expanded ? "chevron.up" : "chevron.down"}
          size={13}
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
      {expanded && <View className="min-w-0 gap-2.5 pb-3.5">{children}</View>}
    </View>
  );
}

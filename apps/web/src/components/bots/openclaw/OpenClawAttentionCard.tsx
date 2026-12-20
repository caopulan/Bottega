import { useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import { useNowSecond } from "~/hooks/useNowSecond";
import { cn } from "~/lib/utils";
import { ComposerBanner } from "../../chat/ComposerBanner";

function RequestCountdown({ deadline }: { deadline: number }) {
  const gt = useGT();
  const now = useNowSecond();
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 font-medium text-2xs tabular-nums",
        seconds <= 15
          ? "bg-warning/15 text-warning-foreground"
          : "bg-muted/70 text-muted-foreground",
      )}
    >
      {seconds ? gt("Expires in {seconds}s", { seconds }) : gt("Expired")}
    </span>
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
  icon: ReactNode;
  variant?: "default" | "warning" | "error";
  expiresAtMs?: number | undefined;
  expired: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(true);
  return (
    <ComposerBanner.Root detached variant={variant} density="comfortable" className="w-full">
      <ComposerBanner.Row
        render={<button type="button" aria-expanded={expanded} />}
        onClick={() => setExpanded(!expanded)}
      >
        <ComposerBanner.Icon
          className={cn(
            "[&>svg]:size-3.5",
            variant === "warning" && "text-warning",
            variant === "error" && "text-destructive",
          )}
        >
          {icon}
        </ComposerBanner.Icon>
        <ComposerBanner.Content>
          <span
            className={cn("font-medium text-foreground", expanded ? "wrap-anywhere" : "truncate")}
          >
            {title}
          </span>
        </ComposerBanner.Content>
        <ComposerBanner.Actions>
          {expired ? (
            <span className="text-muted-foreground">{gt("Expired")}</span>
          ) : (
            expiresAtMs !== undefined && <RequestCountdown deadline={expiresAtMs} />
          )}
          <ComposerBanner.ToggleIcon expanded={expanded} />
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      {expanded && (
        <ComposerBanner.Body className="grid gap-2.5 pe-3 pt-1.5 pb-2">
          {children}
        </ComposerBanner.Body>
      )}
    </ComposerBanner.Root>
  );
}

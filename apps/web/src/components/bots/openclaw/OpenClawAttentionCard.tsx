import {
  openClawCountdown,
  type OpenClawDisclosure,
} from "@renaissancemind/client-runtime/openClawAttention";
import { useGT } from "gt-react";
import { ChevronDownIcon, Clock3Icon } from "lucide-react";
import type { ReactNode } from "react";

import { useNowSecond } from "~/hooks/useNowSecond";
import { cn } from "~/lib/utils";
import { ComposerBanner } from "../../chat/ComposerBanner";

function RequestCountdown({ deadline }: { deadline: number }) {
  const gt = useGT();
  const now = useNowSecond();
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const label = seconds ? gt("Expires in {seconds}s", { seconds }) : gt("Expired");
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs tabular-nums",
        seconds <= 15 ? "text-warning-foreground" : "text-muted-foreground",
      )}
    >
      <Clock3Icon aria-hidden className="size-3.5" />
      <span aria-hidden>{openClawCountdown(seconds)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function revealExpandedRequest(row: HTMLDivElement | null) {
  const viewport = row?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
  if (!row || !viewport || viewport.scrollHeight <= viewport.clientHeight) return;
  const frame = viewport.getBoundingClientRect();
  const bounds = row.getBoundingClientRect();
  if (bounds.top >= frame.top && bounds.bottom <= frame.bottom) return;
  // Keep the surrounding transcript still, even when the request is taller than the drawer.
  const padding = Number.parseFloat(getComputedStyle(viewport).scrollPaddingTop) || 0;
  viewport.scrollTop += bounds.top - frame.top - padding;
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
  icon: ReactNode;
  variant?: "default" | "warning" | "error";
  expiresAtMs?: number | undefined;
  expired: boolean;
  disclosure: OpenClawDisclosure;
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <div
      ref={expanded ? revealExpandedRequest : undefined}
      className={cn("mx-3 min-w-0", divided && "border-t border-border/70")}
    >
      <ComposerBanner.Row
        render={<button type="button" aria-expanded={expanded} />}
        className="-mx-2 min-h-11 w-[calc(100%+1rem)] items-start gap-x-2 px-2 py-3 [--composer-banner-icon-column:--spacing(4.5)]"
        onClick={() => setExpanded(!expanded)}
      >
        <ComposerBanner.Icon
          className={cn(
            "h-5 [&>svg]:size-4.5",
            expanded && "text-primary",
            variant === "warning" && "text-warning-foreground",
            variant === "error" && "text-destructive",
          )}
        >
          {icon}
        </ComposerBanner.Icon>
        <ComposerBanner.Content>
          <span
            className={cn(
              expanded
                ? "font-semibold text-foreground wrap-anywhere"
                : "truncate text-secondary-label",
            )}
          >
            {title}
          </span>
        </ComposerBanner.Content>
        <ComposerBanner.Actions className="h-5 flex-nowrap gap-3 text-muted-foreground">
          {expired ? (
            <span className="text-xs">{gt("Expired")}</span>
          ) : (
            expiresAtMs !== undefined && <RequestCountdown deadline={expiresAtMs} />
          )}
          <ChevronDownIcon aria-hidden className={cn("size-4", expanded && "rotate-180")} />
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      {expanded && (
        <ComposerBanner.Body className="grid gap-2 ps-0 pb-3 sm:ps-0">
          {children}
        </ComposerBanner.Body>
      )}
    </div>
  );
}

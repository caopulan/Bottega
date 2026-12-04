import type { BotAppearance } from "@t3tools/contracts";
import { cn } from "~/lib/utils";
import { botMascots } from "./botMascots";

export function BotAvatarTile({
  name,
  appearance,
  className,
}: {
  name: string;
  appearance?: BotAppearance | undefined;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-xs font-semibold text-foreground",
        className,
      )}
      style={appearance ? { backgroundColor: appearance.color } : undefined}
    >
      {appearance ? (
        <img
          src={botMascots[appearance.mascot]}
          alt=""
          draggable={false}
          className="size-full object-contain"
        />
      ) : (
        (Array.from(name.trim())[0]?.toUpperCase() ?? "?")
      )}
    </span>
  );
}

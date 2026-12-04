// Adapted from Orca's BotPanelHeader; host status and settings come from the selected T3 environment.
import { BotAvatarTile } from "./BotAvatarTile";
import { SettingsIcon, PanelRightCloseIcon } from "lucide-react";
import { useGT } from "gt-react";
import { Button } from "../../ui/button";
import type { BotProfile } from "@t3tools/contracts";
export function BotPanelHeader({
  bot,
  host,
  onSettings,
  onClose,
}: {
  bot: BotProfile;
  host: string;
  onSettings: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  return (
    <div className="flex items-center gap-2.5 px-2 pb-1 pt-1 @max-[284px]:gap-1.5">
      <span className="relative shrink-0">
        <BotAvatarTile
          name={bot.name}
          appearance={bot.appearance}
          className="size-9 rounded-lg text-base"
        />
        {bot.needsYou > 0 && (
          <span
            aria-label={gt("Needs you")}
            className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-warning ring-2 ring-background"
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm leading-5 font-semibold">{bot.name}</div>
        <div className="truncate text-xs text-muted-foreground">
          {bot.lifecycle === "paused"
            ? gt("Paused")
            : bot.lifecycle === "archived"
              ? gt("Archived")
              : host}
        </div>
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={gt("Bot settings")} onClick={onSettings}>
        <SettingsIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={gt("Close bot details")} onClick={onClose}>
        <PanelRightCloseIcon />
      </Button>
    </div>
  );
}

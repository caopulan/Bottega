import { pickableBotMascots } from "@t3tools/client-runtime/botCreation";
import { BOT_TILE_COLORS, type BotAppearance } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CheckIcon, PencilIcon } from "lucide-react";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { BotAvatarTile } from "./BotAvatarTile";

export function BotPicturePicker({
  name,
  appearance,
  onChange,
}: {
  name: string;
  appearance: BotAppearance;
  onChange: (a: BotAppearance) => void;
}) {
  const gt = useGT();
  return (
    <Popover>
      <PopoverTrigger
        type="button"
        aria-label={gt("Change bot picture")}
        className="relative shrink-0"
      >
        <BotAvatarTile name={name} appearance={appearance} className="size-16 rounded-2xl" />
        <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full border border-border bg-background shadow-sm">
          <PencilIcon className="size-3" />
        </span>
      </PopoverTrigger>
      <PopoverPopup align="start" width="sm" padding="compact">
        <div className="grid grid-cols-5 gap-1" role="group" aria-label={gt("Bot picture")}>
          {pickableBotMascots.map((mascot) => (
            <button
              key={mascot}
              type="button"
              aria-label={mascot}
              aria-pressed={mascot === appearance.mascot}
              className="rounded-md p-0.5 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-ring"
              onClick={() => onChange({ ...appearance, mascot })}
            >
              <BotAvatarTile
                name={name}
                appearance={{ ...appearance, mascot }}
                className="size-9"
              />
            </button>
          ))}
        </div>
        <div
          className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2"
          role="group"
          aria-label={gt("Background color")}
        >
          {BOT_TILE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={color === appearance.color}
              className="flex size-6 items-center justify-center rounded-full border border-border"
              style={{ backgroundColor: color }}
              onClick={() => onChange({ ...appearance, color })}
            >
              {color === appearance.color && (
                <CheckIcon className="size-3.5 rounded-full bg-background text-foreground" />
              )}
            </button>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

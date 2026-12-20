import { textDirection } from "~/textDirection";
import { cn } from "~/lib/utils";
import { CheckboxMark } from "../ui/checkbox";
import { Kbd } from "../ui/kbd";

export function PendingInputOption({
  label,
  description,
  align = "text-start",
  shortcut,
  multiple,
  compact = false,
  isSelected,
  disabled,
  onSelect,
}: {
  label: string;
  description?: string | null | undefined;
  align?: string;
  shortcut?: number | undefined;
  multiple?: boolean | undefined;
  compact?: boolean;
  isSelected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const className = cn(
    align,
    "group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-2 sm:ps-1.5 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25",
    isSelected ? "text-foreground" : "text-foreground/70 hover:bg-muted/30",
    compact && [
      "items-center rounded-lg px-2.5 py-2 sm:ps-2.5",
      isSelected ? "bg-primary/7" : "text-foreground hover:bg-muted/60",
    ],
    disabled && "opacity-50 cursor-not-allowed",
    !disabled && "cursor-pointer",
  );
  // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
  const content = (
    <>
      <span className="pointer-events-none flex h-5 shrink-0 items-center">
        {multiple ? (
          <CheckboxMark checked={isSelected} variant="contrast" />
        ) : (
          <OptionRadio checked={isSelected} />
        )}
      </span>
      <div
        className={cn(
          "min-w-0 flex-1 flex gap-0.5",
          compact ? "flex-wrap items-baseline gap-x-2" : "flex-col",
        )}
      >
        <span className="text-sm font-medium wrap-anywhere" dir={textDirection(label)}>
          {label}
        </span>
        {description && description !== label ? (
          <span
            className={cn("text-secondary-label wrap-anywhere", compact ? "text-xs" : "text-2xs")}
            dir={textDirection(description)}
          >
            {description}
          </span>
        ) : null}
      </div>
      {shortcut !== undefined ? (
        <span className="flex h-5 w-7 shrink-0 items-center justify-center sm:w-6">
          <Kbd>{shortcut}</Kbd>
        </span>
      ) : null}
    </>
  );

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      disabled={disabled}
      onClick={onSelect}
      className={className}
    >
      {content}
    </button>
  );
}

// Drawn with ui/radio-group's look instead of using its Radio: Radio only checks inside a
// RadioGroup, whose arrow keys select options and would trip the single-select auto-advance.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-foreground/55 bg-background not-dark:bg-clip-padding sm:size-4 dark:bg-input/32",
        checked ? "shadow-none" : "shadow-xs/5",
      )}
    >
      {checked ? (
        <span className="-inset-px absolute flex items-center justify-center rounded-full bg-primary before:size-2 before:rounded-full before:bg-primary-foreground sm:before:size-1.5" />
      ) : null}
    </span>
  );
}

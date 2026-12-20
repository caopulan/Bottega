import { textDirection, type TextDirection } from "@renaissancemind/shared/textDirection";
import { Pressable, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

export function proseDirectionStyle(text: string, setDirection: TextDirection | undefined) {
  const direction = textDirection(text);
  return {
    ...(direction ? { direction, writingDirection: direction } : null),
    textAlign: (direction === "rtl") === (setDirection === "rtl") ? "left" : "right",
  } as const;
}

export function PendingInputOption({
  label,
  description,
  setDirection,
  multiple,
  compact = false,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  description?: string | null | undefined;
  setDirection?: TextDirection | undefined;
  multiple?: boolean | undefined;
  compact?: boolean;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked: selected, disabled: disabled }}
      disabled={disabled}
      className={cn(
        compact
          ? [
              "min-h-11 w-full flex-row items-center gap-2.5 rounded-lg px-2.5 py-2 active:bg-subtle",
              selected && "bg-primary/10",
            ]
          : [
              "min-h-12 w-full rounded-2xl border px-3.5 py-3",
              selected ? "border-primary bg-primary/10" : "border-border bg-input",
            ],
      )}
      onPress={onSelect}
    >
      {compact &&
        (multiple ? (
          <View
            className={cn(
              "size-4.5 items-center justify-center rounded border",
              selected ? "border-primary bg-primary" : "border-icon-muted",
            )}
          >
            {selected && (
              <SymbolView
                name="checkmark"
                size={13}
                tintColorClassName="accent-primary-foreground"
              />
            )}
          </View>
        ) : (
          <SymbolView
            name={selected ? "circle.inset.filled" : "circle"}
            size={18}
            tintColorClassName={selected ? "accent-primary" : "accent-icon-muted"}
          />
        ))}
      <View
        className={cn(
          "min-w-0 flex-1 gap-0.5",
          compact && "flex-row flex-wrap items-baseline gap-x-2",
        )}
      >
        <Text
          className={cn(
            compact ? "shrink font-t3-medium text-sm" : "font-t3-bold text-sm",
            selected ? "text-foreground" : "text-foreground-secondary",
          )}
          style={proseDirectionStyle(label, setDirection)}
        >
          {label}
        </Text>
        {description ? (
          <Text
            className={cn(
              "font-sans leading-5 text-foreground-muted",
              compact ? "shrink text-xs" : "text-sm",
            )}
            style={proseDirectionStyle(description, setDirection)}
          >
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

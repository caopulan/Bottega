import { textDirection, type TextDirection } from "@renaissancemind/shared/textDirection";
import { Pressable, View } from "react-native";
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
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  description?: string | null | undefined;
  setDirection?: TextDirection | undefined;
  multiple?: boolean | undefined;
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
        "min-h-12 w-full rounded-2xl border px-3.5 py-3",
        selected ? "border-primary bg-primary/10" : "border-border bg-input",
      )}
      onPress={onSelect}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          className={cn(
            "font-t3-bold text-sm",
            selected ? "text-foreground" : "text-foreground-secondary",
          )}
          style={proseDirectionStyle(label, setDirection)}
        >
          {label}
        </Text>
        {description ? (
          <Text
            className="font-sans text-sm leading-5 text-foreground-muted"
            style={proseDirectionStyle(description, setDirection)}
          >
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

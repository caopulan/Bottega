import {
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolSection,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react-native";
import { ScrollView, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";

export function useOpenClawToolLabels() {
  const gt = useGT();
  return {
    usage: gt("Usage"),
    plugins: gt("Plugins"),
    automations: gt("Automations"),
    memory: gt("Memory", { $context: "bot long-term memory" }),
    skills: gt("Skills"),
    sessions: gt("Sessions"),
  };
}

export function OpenClawToolLinks({
  selected,
  onSelect,
}: {
  selected: OpenClawToolSection;
  onSelect: (section: OpenClawToolSection) => void;
}) {
  const labels = useOpenClawToolLabels();
  return (
    <View className="shrink-0 border-b border-border">
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        accessibilityRole="tablist"
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="items-stretch px-1"
      >
        {OPENCLAW_TOOL_SECTIONS.map((section) => (
          <RowPressable
            key={section}
            accessibilityRole="tab"
            accessibilityLabel={labels[section]}
            accessibilityState={{ selected: selected === section }}
            onPress={() => onSelect(section)}
            className={cn(
              "min-h-[44px] min-w-[44px] items-center justify-center border-b-2 border-transparent px-2 android:min-h-[48px]",
              selected === section && "border-foreground",
            )}
          >
            <AppText
              numberOfLines={1}
              className={cn(
                "text-sm text-foreground-muted",
                selected === section && "font-t3-semibold text-foreground",
              )}
            >
              {labels[section]}
            </AppText>
          </RowPressable>
        ))}
      </ScrollView>
    </View>
  );
}

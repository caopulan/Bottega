import {
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolSection,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";

export function useOpenClawToolLabels() {
  const gt = useGT();
  return {
    sessions: gt("Conversations"),
    memory: gt("Memory", { $context: "bot long-term memory" }),
    automations: gt("Scheduled tasks"),
    skills: gt("Skills"),
  };
}
const icons = {
  sessions: "bubble.left.and.bubble.right",
  memory: "brain",
  automations: "clock",
  skills: "wrench.and.screwdriver",
} satisfies Record<OpenClawToolSection, AppSymbolName>;

export function OpenClawToolLinks({
  onSelect,
  compact = false,
  drawer = false,
  selected,
}: {
  onSelect: (section: OpenClawToolSection) => void;
  compact?: boolean;
  drawer?: boolean;
  selected?: OpenClawToolSection | undefined;
}) {
  const labels = useOpenClawToolLabels();
  return (
    <View className="gap-0.5">
      {OPENCLAW_TOOL_SECTIONS.filter((section) => !compact || section !== "sessions").map(
        (section) =>
          compact ? (
            <RowPressable
              key={section}
              accessibilityRole="button"
              accessibilityLabel={labels[section]}
              accessibilityState={{ selected: selected === section }}
              onPress={() => onSelect(section)}
              className={cn(
                "min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2",
                selected === section && "bg-thread-selected",
              )}
              interactionClassName={drawer ? "bg-thread-hover" : "bg-row-hover"}
            >
              <SymbolView
                name={icons[section]}
                size={14}
                tintColorClassName={
                  drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted"
                }
              />
              <AppText
                className={cn("flex-1 text-sm", drawer && "text-drawer-foreground")}
                numberOfLines={1}
              >
                {labels[section]}
              </AppText>
            </RowPressable>
          ) : (
            <ListActionRow
              key={section}
              label={labels[section]}
              icon={icons[section]}
              onPress={() => onSelect(section)}
            />
          ),
      )}
    </View>
  );
}

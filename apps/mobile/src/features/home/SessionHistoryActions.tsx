import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

export function SessionHistoryActions(props: {
  readonly onShowMore?: (() => void) | undefined;
  readonly onCollapse?: (() => void) | undefined;
  readonly sidebar?: boolean;
}) {
  const gt = useGT();
  if (!props.onShowMore && !props.onCollapse) return null;
  const textClass = props.sidebar ? "text-drawer-foreground-muted" : "text-foreground-muted";
  return (
    <View className="ml-10 flex-row items-center gap-3">
      {props.onShowMore && (
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] min-w-[44px] justify-center"
          onPress={props.onShowMore}
        >
          <AppText className={cn("text-xs", textClass)}>{gt("Show more")}</AppText>
        </Pressable>
      )}
      {props.onCollapse && (
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] min-w-[44px] justify-center"
          onPress={props.onCollapse}
        >
          <AppText className={cn("text-xs", textClass)}>{gt("Show fewer")}</AppText>
        </Pressable>
      )}
    </View>
  );
}

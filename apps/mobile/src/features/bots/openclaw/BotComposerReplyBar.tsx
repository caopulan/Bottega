import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";

export function BotComposerReplyBar({
  author,
  preview,
  onReveal,
  onCancel,
}: {
  readonly author?: string | undefined;
  readonly preview: string;
  readonly onReveal?: (() => void) | undefined;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const content = (
    <>
      <View className="my-0.5 w-0.5 self-stretch rounded-full bg-primary" />
      <SymbolView
        name="arrow.uturn.backward"
        size={12}
        tintColorClassName="accent-primary"
        type="monochrome"
      />
      {author ? (
        <AppText numberOfLines={1} className="shrink-0 font-t3-semibold text-xs text-foreground">
          {author}
        </AppText>
      ) : null}
      {author ? <AppText className="text-xs text-foreground-muted">·</AppText> : null}
      <AppText numberOfLines={1} className="min-w-0 flex-1 text-xs text-foreground-muted">
        {preview || gt("Earlier message")}
      </AppText>
    </>
  );

  return (
    <View className="mx-3 mt-0.5 flex-row items-center gap-1 border-b border-separator pl-1">
      {onReveal ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Jump to quoted message")}
          onPress={onReveal}
          className="min-h-[40px] min-w-0 flex-1 flex-row items-center gap-1.5 py-1 active:opacity-70"
        >
          {content}
        </Pressable>
      ) : (
        <View className="min-h-[40px] min-w-0 flex-1 flex-row items-center gap-1.5 py-1">
          {content}
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt("Cancel reply")}
        hitSlop={6}
        onPress={onCancel}
        className="min-h-[44px] min-w-[44px] items-center justify-center rounded-full active:opacity-70"
      >
        <SymbolView
          name="xmark"
          size={12}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      </Pressable>
    </View>
  );
}

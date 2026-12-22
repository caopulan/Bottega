import { botPresenceText, type BotPresence } from "@renaissancemind/client-runtime/botWork";
import { useGT, useMessages } from "gt-react-native";
import type { ReactNode } from "react";
import { ScrollView } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";

export function BotStatusStrip({
  bots,
}: {
  bots: readonly {
    id: string;
    name: string;
    status: BotPresence;
    roleLabel?: string | undefined;
    avatar?: ReactNode;
    selected?: boolean;
    mention?: () => void;
  }[];
}) {
  const gt = useGT();
  const messages = useMessages();
  if (!bots.length) return null;
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      className="grow-0"
      contentContainerClassName="items-center gap-1"
    >
      {bots.map((bot) => {
        const statusText = messages(botPresenceText[bot.status]);
        const badge = bot.status === "idle" ? bot.roleLabel : statusText;
        return (
          <RowPressable
            key={bot.id}
            accessibilityRole={bot.mention ? "button" : undefined}
            accessibilityLabel={
              bot.mention
                ? gt("Mention {bot}: {status}", {
                    bot: bot.name,
                    status: badge ?? statusText,
                  })
                : undefined
            }
            accessibilityState={{ selected: bot.selected, disabled: !bot.mention }}
            disabled={!bot.mention}
            className={cn(
              "min-h-11 flex-row items-center gap-1.5 rounded-lg px-2 android:min-h-[48px]",
              bot.selected && "bg-secondary",
            )}
            onPress={bot.mention}
          >
            {bot.avatar ?? (
              <SymbolView name="robot" size={15} tintColorClassName="accent-foreground-muted" />
            )}
            <AppText numberOfLines={1} className="max-w-28 text-xs font-t3-medium">
              {bot.name}
            </AppText>
            {badge ? (
              <AppText
                className={cn(
                  "text-xs text-foreground-muted",
                  bot.status === "running" && "text-primary-text",
                )}
              >
                {badge}
              </AppText>
            ) : null}
          </RowPressable>
        );
      })}
    </ScrollView>
  );
}

import type { MenuAction } from "@react-native-menu/menu";
import type { EnvironmentThreadShell } from "@renaissancemind/client-runtime/state/shell";
import type { SnoozePresetSetting } from "@renaissancemind/contracts/settings";
import { useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import * as Dialog from "../../components/ui/Dialog";
import { Menu } from "../../components/ui/Menu";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { useNowAfter } from "../../lib/clock";
import { useThreadListActions } from "../home/useThreadListActions";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
import {
  resolveThreadListV2SnoozeGateExpiryMs,
  resolveThreadListV2SnoozeMenuSelection,
  resolveThreadListV2SnoozePresets,
  threadTitleActions,
} from "./threadListV2";
import { useThreadListNow } from "./use-thread-list-now";

export function ThreadTitleMenu({
  thread,
  presets,
  children,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly presets: readonly SnoozePresetSetting[] | undefined;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const triage = useThreadListActions();
  const [customFor, setCustomFor] = useState<string | null>(null);
  const threadKey = scopedThreadKey(thread.environmentId, thread.id);
  const listNow = useThreadListNow([thread]);
  const deadline = resolveThreadListV2SnoozeGateExpiryMs(thread, {
    now: thread.latestUserMessageAt ?? "",
  });
  const gateNow = useNowAfter(deadline === null ? null : deadline + 1);
  const now = new Date(Math.max(Date.parse(listNow), gateNow)).toISOString();
  const menu = threadTitleActions(thread, now);
  if (customFor !== null && (threadKey !== customFor || !menu?.snooze)) setCustomFor(null);
  if (!menu) return children;
  const choices = resolveThreadListV2SnoozePresets(
    { secondary: menu.snooze ? "snooze" : null, now, presets },
    m,
  );
  const actions: MenuAction[] = [
    menu.pin === "pinThread"
      ? { id: menu.pin, title: gt("Pin", { $context: "verb, thread action" }), image: "pin" }
      : {
          id: menu.pin,
          title: gt("Unpin", { $context: "verb, thread action" }),
          image: "pin.slash",
        },
  ];
  if (menu.snooze) {
    actions.push({
      id: "snooze",
      title: gt("Snooze until"),
      image: "clock",
      subactions: [
        ...choices.map((choice) => ({
          id: "snooze:" + choice.id,
          title: choice.label,
          subtitle: choice.whenLabel,
        })),
        { id: "snooze:custom", title: gt("Custom…", { $context: "custom snooze time" }) },
      ],
    });
  }
  actions.push(
    menu.primary === "unsnoozeThread"
      ? { id: menu.primary, title: gt("Wake thread"), image: "clock" }
      : menu.primary === "unsettleThread"
        ? {
            id: menu.primary,
            title: gt("Un-settle", { $context: "verb, thread action" }),
            image: "arrow.uturn.backward",
          }
        : {
            id: menu.primary,
            title: gt("Settle", { $context: "verb, thread action" }),
            image: "checkmark",
          },
  );
  const snooze = (until: string) => {
    setCustomFor(null);
    void triage.snoozeThread(thread, until);
  };
  return (
    <>
      <Menu
        key={threadKey}
        accessible
        accessibilityRole="button"
        accessibilityLabel={thread.title}
        className="min-w-0 shrink"
        actions={actions}
        onPressAction={({ nativeEvent: { event } }) => {
          if (event === menu.pin) void triage[menu.pin](thread);
          else if (event === menu.primary) void triage[menu.primary](thread);
          else if (menu.snooze) {
            if (event === "snooze:custom") {
              setCustomFor(threadKey);
              return;
            }
            const selection = resolveThreadListV2SnoozeMenuSelection({
              event,
              displayedPresets: choices,
              now: new Date(),
              presets,
            });
            if (selection._tag === "selected") snooze(selection.preset.snoozedUntil);
            else if (selection._tag === "expired")
              Dialog.alert(
                gt("Could not snooze thread"),
                gt("That snooze time has passed. Choose another time."),
              );
          }
        }}
      >
        <View className="min-w-0 shrink flex-row items-center gap-1">
          {children}
          <SymbolView name="chevron.down" size={10} tintColorClassName="accent-foreground-muted" />
        </View>
      </Menu>
      {customFor === threadKey && menu.snooze ? (
        <CustomSnoozeSheet onClose={() => setCustomFor(null)} onSnooze={snooze} />
      ) : null}
    </>
  );
}

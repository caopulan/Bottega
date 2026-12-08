import {
  openClawQueuedInputs,
  openClawTurnControls,
} from "@renaissancemind/client-runtime/openClawChat";
import type { OpenClawChat, OpenClawOutboxAction } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";

export function OpenClawQueue({
  chat,
  disabled,
  change,
  pending,
}: {
  chat: typeof OpenClawChat.Type;
  disabled: boolean;
  change: (op: typeof OpenClawOutboxAction.Type, sessionId?: string) => void;
  pending: (id: string, action: "steer" | "remove") => void;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState<{ id: string; revision: number; text: string } | null>(
    null,
  );
  const outbox = chat.outbox ?? [];
  const accepted = openClawQueuedInputs(chat);
  const { canSteer } = openClawTurnControls(chat);
  const totalCount = outbox.length + accepted.length;
  if (totalCount === 0) return null;

  return (
    <View className="overflow-hidden rounded-2xl border border-border-subtle bg-grouped-card">
      <View className="flex-row items-center justify-between border-b border-border-subtle px-3.5 py-2">
        <View className="flex-row items-center gap-1.5">
          <SymbolView name="clock" size={13} tintColorClassName="accent-icon-muted" />
          <AppText className="font-t3-medium text-xs text-foreground-muted">{gt("Queued")}</AppText>
        </View>
        <View className="rounded-full bg-subtle-strong px-2 py-0.5">
          <AppText className="font-t3-semibold text-2xs tabular-nums text-foreground-muted">
            {totalCount}
          </AppText>
        </View>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" className="max-h-40">
        {outbox.map((row, i) => {
          const isLastRow = i === outbox.length - 1 && accepted.length === 0;
          const summary = row.text || row.attachments.map((file) => file.name).join(", ");
          if (row.sessionId && row.sessionId !== chat.sessionId) {
            return (
              <View
                key={row.sessionId + row.id}
                className={cn(
                  "flex-row items-center gap-2 px-3.5 py-2.5",
                  !isLastRow && "border-b border-border-subtle",
                )}
              >
                <View className="min-w-0 flex-1">
                  <AppText className="text-2xs text-foreground-muted">
                    {gt("Previous session")}
                  </AppText>
                  <AppText className="text-sm text-foreground" numberOfLines={2}>
                    {summary}
                  </AppText>
                </View>
                <Button
                  size="compact"
                  label={gt("Remove")}
                  disabled={disabled}
                  onPress={() =>
                    change(
                      { action: "remove", itemId: row.id, revision: row.revision },
                      row.sessionId,
                    )
                  }
                />
              </View>
            );
          }

          const actions = [
            ...(row.state !== "unknown"
              ? [{ id: "edit" as const, title: gt("Edit"), image: "pencil" }]
              : []),
            ...(i > 0 ? [{ id: "earlier" as const, title: gt("Move up"), image: "arrow.up" }] : []),
            ...(i < outbox.length - 1
              ? [{ id: "later" as const, title: gt("Move down"), image: "arrow.down" }]
              : []),
            ...((row.state === "queued" && canSteer) ||
            (!chat.active && (row.state === "queued" || row.state === "paused"))
              ? [{ id: "sendNow" as const, title: gt("Send now"), image: "paperplane" }]
              : []),
            ...(row.state === "failed" || row.state === "unknown"
              ? [
                  {
                    id: "retry" as const,
                    title: row.state === "unknown" ? gt("Check delivery") : gt("Retry"),
                    image: "arrow.clockwise",
                  },
                ]
              : []),
            {
              id: "remove" as const,
              title: gt("Remove"),
              image: "trash",
              attributes: { destructive: true },
            },
          ];

          if (editing?.id === row.id) {
            return (
              <View
                key={row.id}
                className={cn(
                  "flex-row items-center gap-2 px-3.5 py-2",
                  !isLastRow && "border-b border-border-subtle",
                )}
              >
                <AppTextInput
                  className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-subtle px-2.5 py-1.5 text-sm text-foreground"
                  value={editing.text}
                  onChangeText={(text) => setEditing({ ...editing, text })}
                />
                <Button
                  size="compact"
                  tone="primary"
                  label={gt("Save")}
                  disabled={disabled || (!editing.text.trim() && !row.attachments.length)}
                  onPress={() => {
                    change({
                      action: "edit",
                      itemId: row.id,
                      revision: editing.revision,
                      text: editing.text,
                    });
                    setEditing(null);
                  }}
                />
                <Button size="compact" label={gt("Cancel")} onPress={() => setEditing(null)} />
              </View>
            );
          }

          const statusText =
            row.state === "unknown"
              ? gt("Delivery unconfirmed")
              : row.state === "failed"
                ? gt("Failed")
                : row.state === "paused"
                  ? gt("Paused")
                  : row.state === "sending"
                    ? gt("Sending…")
                    : null;

          return (
            <Menu
              key={row.id}
              actions={actions}
              onPressAction={(e) => {
                if (disabled || row.state === "sending") return;
                const action = actions.find((a) => a.id === e.nativeEvent.event)?.id;
                if (action === "edit")
                  setEditing({ id: row.id, revision: row.revision, text: row.text });
                else if (action) change({ action, itemId: row.id, revision: row.revision });
              }}
            >
              <Pressable
                disabled={disabled}
                accessibilityRole="button"
                className={cn(
                  "min-h-[44px] flex-row items-center gap-2.5 px-3.5 py-2.5 active:bg-subtle",
                  !isLastRow && "border-b border-border-subtle",
                )}
              >
                <View className="min-w-0 flex-1 gap-0.5">
                  {statusText ? (
                    <AppText
                      className={cn(
                        "font-t3-medium text-2xs",
                        row.state === "failed"
                          ? "text-danger-foreground"
                          : row.state === "unknown"
                            ? "text-warning-foreground"
                            : "text-foreground-muted",
                      )}
                    >
                      {statusText}
                    </AppText>
                  ) : null}
                  <AppText numberOfLines={2} className="text-sm text-foreground">
                    {summary}
                  </AppText>
                  {row.error ? (
                    <AppText className="text-xs text-danger-foreground">{row.error}</AppText>
                  ) : null}
                </View>
                <SymbolView
                  name="ellipsis.circle"
                  size={17}
                  tintColorClassName="accent-icon-muted"
                  type="monochrome"
                />
              </Pressable>
            </Menu>
          );
        })}

        {accepted.map((row, index) => (
          <View
            key={row.id}
            className={cn(
              "min-h-[44px] flex-row items-center gap-2 px-3.5 py-2.5",
              index < accepted.length - 1 && "border-b border-border-subtle",
            )}
          >
            <AppText numberOfLines={2} className="min-w-0 flex-1 text-sm text-foreground">
              {row.text}
            </AppText>
            {row.canSteer && canSteer && (
              <Button
                size="compact"
                label={gt("Send now")}
                disabled={disabled}
                onPress={() => pending(row.id, "steer")}
              />
            )}
            {row.runId && (
              <Button
                size="compact"
                label={gt("Remove")}
                disabled={disabled}
                onPress={() => pending(row.id, "remove")}
              />
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

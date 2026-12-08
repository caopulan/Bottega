import type { OpenClawChat, OpenClawOutboxAction } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { Button } from "../../../components/ui/Button";

export function OpenClawQueue({
  chat,
  disabled,
  change,
  pending,
}: {
  chat: typeof OpenClawChat.Type;
  disabled: boolean;
  change: (op: typeof OpenClawOutboxAction.Type, sessionId?: string) => void;
  pending: (id: string, action: "steer" | "remove" | "dismiss") => void;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState<{ id: string; revision: number; text: string } | null>(
    null,
  );
  const outbox = chat.outbox ?? [],
    accepted = chat.pendingInputs ?? [];
  if (!outbox.length && !accepted.length) return null;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="max-h-36 rounded-lg border border-border px-2"
    >
      {outbox.map((row, i) => {
        if (row.sessionId && row.sessionId !== chat.sessionId)
          return (
            <View className="flex-row items-center gap-1" key={row.sessionId + row.id}>
              <AppText className="flex-1" numberOfLines={2}>
                {gt("Previous session")} ·{" "}
                {row.text || row.attachments.map((file) => file.name).join(", ")}
              </AppText>
              <Button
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
        const actions = [
          ...(row.state !== "unknown" ? [{ id: "edit" as const, title: gt("Edit") }] : []),
          ...(i > 0 ? [{ id: "earlier" as const, title: gt("Move up") }] : []),
          ...(i < outbox.length - 1 ? [{ id: "later" as const, title: gt("Move down") }] : []),
          ...(row.state === "queued" && chat.inputCapabilities?.steer
            ? [{ id: "sendNow" as const, title: gt("Send now") }]
            : []),
          ...(row.state === "failed" || row.state === "unknown" || row.state === "paused"
            ? [
                {
                  id: "retry" as const,
                  title:
                    row.state === "unknown"
                      ? gt("Check delivery")
                      : row.state === "paused"
                        ? gt("Resume")
                        : gt("Retry"),
                },
              ]
            : []),
          { id: "remove" as const, title: gt("Remove") },
        ];
        if (editing?.id === row.id)
          return (
            <View key={row.id} className="flex-row items-center gap-1">
              <AppTextInput
                className="flex-1"
                value={editing.text}
                onChangeText={(text) => setEditing({ ...editing, text })}
              />
              <Button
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
              <Button label={gt("Cancel")} onPress={() => setEditing(null)} />
            </View>
          );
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
              className="min-h-10 justify-center"
            >
              <AppText numberOfLines={2}>
                {row.state === "unknown"
                  ? gt("Delivery unconfirmed")
                  : row.state === "failed"
                    ? gt("Failed")
                    : row.state === "paused"
                      ? gt("Paused")
                      : row.state === "sending"
                        ? gt("Sending…")
                        : gt("Queued")}{" "}
                · {row.text || row.attachments.map((a) => a.name).join(", ")} ⋯
              </AppText>
              {row.error && <AppText className="text-xs text-destructive">{row.error}</AppText>}
            </Pressable>
          </Menu>
        );
      })}
      {accepted.map((row) => (
        <View key={row.id} className="flex-row items-center gap-1">
          <AppText numberOfLines={2} className="flex-1">
            {row.state === "queued"
              ? gt("Queued on Gateway")
              : row.state === "cancelled"
                ? gt("Cancelled")
                : gt("Interrupted")}{" "}
            · {row.text}
          </AppText>
          {row.canSteer && chat.inputCapabilities?.steer && (
            <Button
              label={gt("Send now")}
              disabled={disabled}
              onPress={() => pending(row.id, "steer")}
            />
          )}
          {((row.state === "queued" && row.runId) ||
            (row.state !== "queued" && chat.inputCapabilities?.dismiss)) && (
            <Button
              label={gt("Remove")}
              disabled={disabled}
              onPress={() => pending(row.id, row.state === "queued" ? "remove" : "dismiss")}
            />
          )}
        </View>
      ))}
    </ScrollView>
  );
}

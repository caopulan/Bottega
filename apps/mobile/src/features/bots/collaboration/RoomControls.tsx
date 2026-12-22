import { useAtomValue } from "@effect/atom-react";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useGT } from "gt-react-native";
import { roomReplyOptions, roomReplyValue } from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationProposal,
  CollaborationRoom,
  CollaborationSettings,
  CollaborationReplies,
  EnvironmentId,
} from "@renaissancemind/contracts";
import { Sheet } from "../../../components/ui/Sheet";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { IconButton } from "../../../components/ui/IconButton";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { Menu } from "../../../components/ui/Menu";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { uuidv4 } from "../../../lib/uuid";
import { serverEnvironment } from "../../../state/server";
import { Field, Notice, useOpenClawCommand } from "../openclaw/controls";

type Members = readonly { agent: CollaborationAgentRef; name: string }[];

export function RoomRepliesPicker({
  members,
  value,
  change,
  disabled,
}: {
  members: Members;
  value: CollaborationReplies;
  change: (value: CollaborationReplies) => void;
  disabled?: boolean;
}) {
  const gt = useGT();
  const opts = roomReplyOptions(members, {
    all: gt("All bots"),
    mentions: gt("Only mentioned bots"),
    lead: (name) => gt("Lead: {name}", { name }),
  });
  const selected = roomReplyValue(value);
  const label = opts.find((o) => o.value === selected)?.label ?? gt("Who replies");
  return (
    <Menu
      accessibilityLabel={gt("Who replies")}
      actions={opts.map((o) => ({
        id: o.value,
        title: o.label,
        state: o.value === selected ? "on" : "off",
        attributes: { disabled: !!disabled },
      }))}
      onPressAction={({ nativeEvent }) => {
        const match = opts.find((o) => o.value === nativeEvent.event);
        if (match && !disabled) change(match.replies);
      }}
    >
      <View className="min-h-11 flex-row items-center justify-between rounded-lg bg-surface px-3">
        <AppText className="text-sm font-t3-medium">{label}</AppText>
        <AppText className="text-xs text-foreground-muted">▾</AppText>
      </View>
    </Menu>
  );
}

export function RoomSettingsSheet({
  env,
  room,
  canCommand,
  open,
  onClose,
  children,
}: {
  env: EnvironmentId;
  room: CollaborationRoom;
  canCommand: boolean;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const cmd = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  const [draft, setDraft] = useState<{
    version: number;
    purpose: string;
    context: string;
  } | null>(null);
  const canEdit = canCommand && !room.archived;
  const currentDraft =
    draft && room.settingsVersion !== undefined && draft.version === room.settingsVersion
      ? draft
      : null;
  const purpose = currentDraft?.purpose ?? room.settings?.purpose ?? "";
  const context = currentDraft?.context ?? room.settings?.context ?? "";
  const disabled = !canEdit || !cmd.online || cmd.busy;

  const commitSettings = (overrides?: Partial<CollaborationSettings>) => {
    if (
      !canEdit ||
      !cmd.online ||
      cmd.busy ||
      !room.settings ||
      room.settingsVersion === undefined
    ) {
      return;
    }
    const nextSettings: CollaborationSettings = {
      ...room.settings,
      purpose,
      context,
      ...overrides,
    };
    if (
      nextSettings.purpose === room.settings.purpose &&
      nextSettings.context === room.settings.context &&
      nextSettings.autoDispatch === room.settings.autoDispatch &&
      roomReplyValue(nextSettings.replies) === roomReplyValue(room.settings.replies)
    ) {
      return;
    }
    void cmd.run({
      kind: "configure",
      roomId: room.id,
      settings: nextSettings,
      expectedVersion: room.settingsVersion,
      requestId: uuidv4(),
    });
  };

  return (
    <Sheet
      title={gt("Room settings")}
      open={open}
      onClose={() => {
        commitSettings();
        onClose();
      }}
    >
      <ScreenScrollView
        className="flex-1"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerClassName="gap-4 px-4 py-4 pb-8"
      >
        {children}
        {canEdit && room.settings && room.settingsVersion !== undefined ? (
          <View className="gap-3 border-t border-border pt-4">
            <View className="gap-1">
              <AppText className="text-xs font-t3-medium text-foreground-muted">
                {gt("Who replies")}
              </AppText>
              <RoomRepliesPicker
                members={room.members}
                value={room.settings.replies}
                disabled={disabled}
                change={(replies) => commitSettings({ replies })}
              />
            </View>
            {room.workerThreadId ? (
              <View className="min-h-11 flex-row items-center justify-between gap-2 rounded-lg bg-surface px-3">
                <AppText className="text-sm font-t3-medium">{gt("Auto-send to worker")}</AppText>
                <ThemedSwitch
                  accessibilityLabel={gt("Auto-send to worker")}
                  value={room.settings.autoDispatch}
                  disabled={disabled}
                  onValueChange={(autoDispatch) => commitSettings({ autoDispatch })}
                />
              </View>
            ) : null}
            <Field
              label={gt("Room goal")}
              placeholder={gt("Optional objective for bots in this room")}
              value={purpose}
              maxLength={500}
              editable={!disabled}
              onChangeText={(nextPurpose) =>
                setDraft({
                  version: room.settingsVersion!,
                  purpose: nextPurpose,
                  context,
                })
              }
              onBlur={() => commitSettings()}
            />
            <Field
              label={gt("Shared background")}
              placeholder={gt("Optional constraints, links, or notes")}
              multiline
              value={context}
              maxLength={2400}
              editable={!disabled}
              onChangeText={(nextContext) =>
                setDraft({
                  version: room.settingsVersion!,
                  purpose,
                  context: nextContext,
                })
              }
              onBlur={() => commitSettings()}
            />
            <Notice text={cmd.error} />
          </View>
        ) : null}
      </ScreenScrollView>
    </Sheet>
  );
}

export function RoomStopButton({ env, roomId }: { env: EnvironmentId; roomId: string }) {
  const gt = useGT();
  const cmd = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  return (
    <>
      <Notice text={cmd.error} />
      <IconButton
        icon="stop.fill"
        accessibilityLabel={gt("Stop room")}
        disabled={!cmd.online || cmd.busy}
        onPress={() => void cmd.run({ kind: "stop", roomId, requestId: uuidv4() })}
      />
    </>
  );
}

export function WorkerProposal({
  env,
  proposal,
  canDecide,
}: {
  env: EnvironmentId;
  proposal: CollaborationProposal;
  canDecide: boolean;
}) {
  const gt = useGT();
  const cmd = useOpenClawCommand(env, serverEnvironment.collaborationDecide);
  const allowed = useAtomValue(serverEnvironment.collaborationDecide.permissionAtom(env));
  const [edit, setEdit] = useState<string | null>(null);
  const [request, setRequest] = useState(uuidv4);
  const labels = {
    pending: gt("Pending"),
    approved: proposal.runId ? gt("Sent to worker") : gt("Sending…"),
    rejected: gt("Rejected"),
    cancelled: gt("Cancelled"),
    failed: gt("Failed"),
  };
  const decide = (decision: "approve" | "reject") =>
    void cmd.run({
      roomId: proposal.roomId,
      proposalId: proposal.id,
      workerThreadId: proposal.workerThreadId,
      instruction: proposal.instruction,
      requestId: request + ":" + decision,
      decision,
      ...(decision === "approve" && edit !== null && { editedInstruction: edit.trim() }),
    });
  return (
    <View className="gap-2 rounded-xl border border-border bg-grouped-card px-3.5 py-2.5">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <AppText className="text-xs font-t3-medium text-foreground">
          {gt("Worker instruction")} · {proposal.memberName}
        </AppText>
        <AppText className="text-xs text-foreground-muted">{labels[proposal.state]}</AppText>
      </View>
      {edit !== null && proposal.state === "pending" ? (
        <Field
          multiline
          label={gt("Worker instruction")}
          value={edit}
          onChangeText={(v) => {
            setEdit(v);
            setRequest(uuidv4());
          }}
        />
      ) : (
        <AppText selectable>{proposal.dispatchedInstruction ?? proposal.instruction}</AppText>
      )}
      {proposal.state === "pending" && canDecide && allowed && (
        <View className="flex-row flex-wrap gap-1">
          <Button
            label={gt("Send to worker")}
            tone="primary"
            disabled={cmd.busy || !cmd.online || !(edit ?? proposal.instruction).trim()}
            onPress={() => decide("approve")}
          />
          <Button
            label={edit === null ? gt("Edit") : gt("Cancel edit")}
            disabled={cmd.busy}
            onPress={() => {
              setEdit(edit === null ? proposal.instruction : null);
              setRequest(uuidv4());
            }}
          />
          <Button
            label={gt("Dismiss")}
            disabled={cmd.busy || !cmd.online}
            onPress={() => decide("reject")}
          />
        </View>
      )}
      <Notice text={cmd.error || proposal.detail} />
    </View>
  );
}

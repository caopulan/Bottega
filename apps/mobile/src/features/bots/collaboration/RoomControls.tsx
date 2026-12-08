import { useState } from "react";
import { View } from "react-native";
import { useGT } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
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
import { Menu } from "../../../components/ui/Menu";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { uuidv4 } from "../../../lib/uuid";
import { serverEnvironment } from "../../../state/server";
import { Field, Notice, useOpenClawCommand } from "../openclaw/controls";

type Members = readonly { agent: CollaborationAgentRef; name: string }[];
function Replies({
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
      <View className="min-h-11 flex-row items-center rounded-lg bg-surface px-3">
        <AppText className="text-sm font-t3-medium">{label} ▾</AppText>
      </View>
    </Menu>
  );
}
export function RoomSettingsFields({
  members,
  settings,
  onChange,
}: {
  members: Members;
  settings: CollaborationSettings;
  onChange: (settings: CollaborationSettings) => void;
}) {
  const gt = useGT();
  return (
    <View className="gap-2">
      <Field
        label={gt("Room goal")}
        value={settings.purpose}
        maxLength={500}
        onChangeText={(purpose) => onChange({ ...settings, purpose })}
      />
      <Field
        label={gt("Shared background")}
        multiline
        value={settings.context}
        maxLength={2400}
        onChangeText={(context) => onChange({ ...settings, context })}
      />
      <Replies
        members={members}
        value={settings.replies}
        change={(replies) => onChange({ ...settings, replies })}
      />
    </View>
  );
}
export function RoomControls({
  env,
  room,
  canStop,
}: {
  env: EnvironmentId;
  room: CollaborationRoom;
  canStop: boolean;
}) {
  const gt = useGT();
  const cmd = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  const allowed = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const [edit, setEdit] = useState<{ value: CollaborationSettings; version: number } | null>(null);
  if (!room.settings || room.settingsVersion === undefined || room.archived) return null;
  const current = room.settings,
    version = room.settingsVersion;
  const disabled = !allowed || !cmd.online || cmd.busy;
  const save = (settings: CollaborationSettings, expectedVersion: number, done?: () => void) =>
    void cmd.run(
      { kind: "configure", roomId: room.id, settings, expectedVersion, requestId: uuidv4() },
      done,
    );
  return (
    <View className="gap-1">
      <View className="flex-row items-center flex-wrap gap-1">
        <Replies
          members={room.members}
          value={current.replies}
          disabled={disabled}
          change={(replies) => save({ ...current, replies }, version)}
        />
        {allowed && (
          <Button
            icon="slider.horizontal.3"
            label={gt("Room settings")}
            onPress={() => setEdit(edit ? null : { value: current, version })}
          />
        )}
        {room.workerThreadId && (
          <Button
            label={current.autoDispatch ? gt("Auto-send: on") : gt("Auto-send: off")}
            disabled={disabled}
            onPress={() => save({ ...current, autoDispatch: !current.autoDispatch }, version)}
          />
        )}
        {allowed && canStop && (
          <Button
            label={gt("Stop room")}
            disabled={disabled}
            icon="stop.fill"
            onPress={() => void cmd.run({ kind: "stop", roomId: room.id, requestId: uuidv4() })}
          />
        )}
      </View>
      {edit && (
        <Sheet title={gt("Room settings")} dismissDisabled={cmd.busy} onClose={() => setEdit(null)}>
          <View className="gap-2">
            <RoomSettingsFields
              members={room.members}
              settings={edit.value}
              onChange={(value) => setEdit({ ...edit, value })}
            />
            <View className="flex-row gap-2">
              <Button label={gt("Cancel")} onPress={() => setEdit(null)} />
              <Button
                label={gt("Save")}
                tone="primary"
                disabled={disabled}
                onPress={() => save(edit.value, edit.version, () => setEdit(null))}
              />
            </View>
            <Notice text={cmd.error} />
          </View>
        </Sheet>
      )}
      <Notice text={cmd.error} />
    </View>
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
    <View className="gap-2 rounded-lg border border-border p-3">
      <AppText className="text-xs font-t3-medium text-foreground-muted">
        {gt("Worker instruction")} · {proposal.memberName} · {labels[proposal.state]}
      </AppText>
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

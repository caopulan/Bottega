import { roomReplyOptions, roomReplyValue } from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationReplies,
  CollaborationRoom,
  CollaborationSettings,
  EnvironmentId,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { SettingsIcon, SquareIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { randomUUID } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Switch } from "../../ui/switch";
import { Textarea } from "../../ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { BotSelect } from "../BotSelect";
import { ClawNotice, useClawMutation } from "../openclaw/shared";

type Members = readonly { agent: CollaborationAgentRef; name: string }[];
function ReplyPicker({
  members,
  value,
  onChange,
}: {
  members: Members;
  value: CollaborationReplies;
  onChange: (value: CollaborationReplies) => void;
}) {
  const gt = useGT();
  const options = roomReplyOptions(members, {
    all: gt("All bots"),
    mentions: gt("Only mentioned bots"),
    lead: (name) => gt("Lead: {name}", { name }),
  });
  return (
    <BotSelect
      label={gt("Who replies")}
      options={options}
      value={roomReplyValue(value)}
      onChange={(key) => {
        const option = options.find((item) => item.value === key);
        if (option) onChange(option.replies);
      }}
    />
  );
}
export function RoomSettingsFields({
  members,
  settings,
  onChange,
}: {
  members: Members;
  settings: CollaborationSettings;
  onChange: (value: CollaborationSettings) => void;
}) {
  const gt = useGT();
  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">
        {gt("Room goal")}
        <Input
          maxLength={500}
          value={settings.purpose}
          onChange={(e) => onChange({ ...settings, purpose: e.target.value })}
        />
      </label>
      <label className="grid gap-1 text-sm">
        {gt("Shared background")}
        <Textarea
          rows={2}
          maxLength={2400}
          value={settings.context}
          onChange={(e) => onChange({ ...settings, context: e.target.value })}
        />
      </label>
      <div className="grid gap-1 text-sm">
        {gt("Who replies")}
        <ReplyPicker
          members={members}
          value={settings.replies}
          onChange={(replies) => onChange({ ...settings, replies })}
        />
      </div>
    </div>
  );
}
export function RoomSettingsButton({
  env,
  room,
  children,
}: {
  env: EnvironmentId;
  room: CollaborationRoom;
  children: ReactNode;
}) {
  const gt = useGT();
  const action = useClawMutation(env, serverEnvironment.collaborationCommand);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ value: CollaborationSettings; version: number } | null>(
    null,
  );
  const canEdit = action.allowed && !room.archived;
  const edit =
    canEdit && room.settings && room.settingsVersion !== undefined
      ? (draft ?? { value: room.settings, version: room.settingsVersion })
      : null;
  const disabled = !canEdit || !action.online || action.busy;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && action.busy) return;
        setOpen(next);
        if (next) setDraft(null);
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt("Room settings")}
                />
              }
            />
          }
        >
          <SettingsIcon />
        </TooltipTrigger>
        <TooltipPopup>{gt("Room settings")}</TooltipPopup>
      </Tooltip>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("Room settings")}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-5">
            {children}
            {edit ? (
              <fieldset disabled={disabled} className="grid gap-3 border-t border-border pt-4">
                <RoomSettingsFields
                  members={room.members}
                  settings={edit.value}
                  onChange={(value) => setDraft({ ...edit, value })}
                />
                {room.workerThreadId ? (
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={edit.value.autoDispatch}
                      onCheckedChange={(autoDispatch) =>
                        setDraft({ ...edit, value: { ...edit.value, autoDispatch } })
                      }
                    />
                    {gt("Auto-send to worker")}
                  </label>
                ) : null}
                <ClawNotice message={action.error} />
              </fieldset>
            ) : null}
          </div>
        </DialogPanel>
        {edit ? (
          <DialogFooter>
            <Button variant="ghost" disabled={action.busy} onClick={() => setOpen(false)}>
              {gt("Cancel")}
            </Button>
            <Button
              disabled={disabled}
              onClick={() =>
                void action.submit(
                  {
                    kind: "configure",
                    roomId: room.id,
                    requestId: randomUUID(),
                    settings: edit.value,
                    expectedVersion: edit.version,
                  },
                  () => setOpen(false),
                )
              }
            >
              {gt("Save")}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

export function RoomStopButton({ env, roomId }: { env: EnvironmentId; roomId: string }) {
  const gt = useGT();
  const action = useClawMutation(env, serverEnvironment.collaborationCommand);
  if (!action.allowed) return null;
  return (
    <div className="flex items-center gap-2">
      <ClawNotice message={action.error} />
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={!action.online || action.busy}
        onClick={() => void action.submit({ kind: "stop", roomId, requestId: randomUUID() })}
      >
        <SquareIcon />
        {gt("Stop room")}
      </Button>
    </div>
  );
}

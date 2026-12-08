import { roomReplyOptions, roomReplyValue } from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationReplies,
  CollaborationRoom,
  CollaborationSettings,
  EnvironmentId,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { SlidersHorizontalIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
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
  const action = useClawMutation(env, serverEnvironment.collaborationCommand);
  const [edit, setEdit] = useState<{ value: CollaborationSettings; version: number } | null>(null);
  const current = room.settings;
  if (!current || room.settingsVersion === undefined || room.archived) return null;
  const disabled = !action.allowed || !action.online || action.busy;
  const save = (settings: CollaborationSettings, version: number, done?: () => void) =>
    void action.submit(
      {
        kind: "configure",
        roomId: room.id,
        requestId: randomUUID(),
        settings,
        expectedVersion: version,
      },
      done,
    );
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {action.allowed ? (
        <fieldset disabled={disabled} className="flex min-w-0 flex-wrap items-center gap-1">
          <ReplyPicker
            members={room.members}
            value={current.replies}
            onChange={(replies) => save({ ...current, replies }, room.settingsVersion!)}
          />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt("Room settings")}
                  onClick={() => setEdit({ value: current, version: room.settingsVersion! })}
                />
              }
            >
              <SlidersHorizontalIcon />
            </TooltipTrigger>
            <TooltipPopup>{gt("Room settings")}</TooltipPopup>
          </Tooltip>
        </fieldset>
      ) : null}
      {room.workerThreadId && (
        <label className="inline-flex items-center gap-1 text-muted-foreground">
          <Switch
            checked={current.autoDispatch}
            disabled={disabled}
            onCheckedChange={(checked) =>
              save({ ...current, autoDispatch: checked }, room.settingsVersion!)
            }
          />
          {gt("Auto-send to worker")}
        </label>
      )}
      {canStop && action.allowed && (
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          onClick={() =>
            void action.submit({ kind: "stop", roomId: room.id, requestId: randomUUID() })
          }
        >
          <SquareIcon />
          {gt("Stop room")}
        </Button>
      )}
      <ClawNotice message={action.error} />
      {edit && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !action.busy) setEdit(null);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>{gt("Room settings")}</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <div className="grid gap-3">
                <RoomSettingsFields
                  members={room.members}
                  settings={edit.value}
                  onChange={(value) => setEdit({ ...edit, value })}
                />
                <ClawNotice message={action.error} />
              </div>
            </DialogPanel>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setEdit(null)}>
                {gt("Cancel")}
              </Button>
              <Button
                disabled={disabled}
                onClick={() => save(edit.value, edit.version, () => setEdit(null))}
              >
                {gt("Save")}
              </Button>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      )}
    </div>
  );
}

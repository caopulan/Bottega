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

export function RoomReplyPicker({
  members,
  value,
  disabled,
  onChange,
}: {
  members: Members;
  value: CollaborationReplies;
  disabled?: boolean | undefined;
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
      disabled={disabled}
      onChange={(key) => {
        const option = options.find((item) => item.value === key);
        if (option) onChange(option.replies);
      }}
    />
  );
}

export function RoomSettingsButton({
  env,
  room,
  footer,
  children,
}: {
  env: EnvironmentId;
  room: CollaborationRoom;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const gt = useGT();
  const action = useClawMutation(env, serverEnvironment.collaborationCommand);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{
    version: number;
    purpose: string;
    context: string;
  } | null>(null);
  const canEdit = action.allowed && !room.archived;
  const currentDraft =
    draft && room.settingsVersion !== undefined && draft.version === room.settingsVersion
      ? draft
      : null;
  const purpose = currentDraft?.purpose ?? room.settings?.purpose ?? "";
  const context = currentDraft?.context ?? room.settings?.context ?? "";
  const disabled = !canEdit || !action.online || action.busy;

  const commitSettings = (overrides?: Partial<CollaborationSettings>) => {
    if (
      !canEdit ||
      !action.online ||
      action.busy ||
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
    void action.submit({
      kind: "configure",
      roomId: room.id,
      requestId: randomUUID(),
      settings: nextSettings,
      expectedVersion: room.settingsVersion,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          commitSettings();
        } else {
          setDraft(null);
        }
        setOpen(next);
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
          <div className="grid gap-4">
            {children}
            {canEdit && room.settings && room.settingsVersion !== undefined ? (
              <fieldset disabled={disabled} className="grid gap-3 border-t border-border pt-3.5">
                <div className="grid gap-1 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">
                    {gt("Who replies")}
                  </span>
                  <RoomReplyPicker
                    members={room.members}
                    value={room.settings.replies}
                    disabled={disabled}
                    onChange={(replies) => commitSettings({ replies })}
                  />
                </div>
                {room.workerThreadId ? (
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                    <span>{gt("Auto-send to worker")}</span>
                    <Switch
                      checked={room.settings.autoDispatch}
                      onCheckedChange={(autoDispatch) => commitSettings({ autoDispatch })}
                    />
                  </label>
                ) : null}
                <label className="grid gap-1 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">
                    {gt("Room goal")}
                  </span>
                  <Input
                    maxLength={500}
                    placeholder={gt("Optional objective for bots in this room")}
                    value={purpose}
                    onChange={(e) =>
                      setDraft({
                        version: room.settingsVersion!,
                        purpose: e.target.value,
                        context,
                      })
                    }
                    onBlur={() => commitSettings()}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">
                    {gt("Shared background")}
                  </span>
                  <Textarea
                    rows={2}
                    maxLength={2400}
                    placeholder={gt("Optional constraints, links, or notes")}
                    value={context}
                    onChange={(e) =>
                      setDraft({
                        version: room.settingsVersion!,
                        purpose,
                        context: e.target.value,
                      })
                    }
                    onBlur={() => commitSettings()}
                  />
                </label>
                <ClawNotice message={action.error} />
              </fieldset>
            ) : null}
            {footer ? <div className="border-t border-border pt-3.5">{footer}</div> : null}
          </div>
        </DialogPanel>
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

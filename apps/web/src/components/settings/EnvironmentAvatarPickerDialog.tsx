import { useAtomValue } from "@effect/atom-react";
import {
  AuthSettingsWriteScope,
  type EnvironmentAvatar,
  type EnvironmentId,
  withEnvironmentAvatar,
} from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { CircleSlashIcon, ImageIcon, UploadIcon } from "lucide-react";
import { useRef, useState } from "react";

import { persistClientSettingsUpdate } from "../../hooks/useSettings";
import { encodeProjectIconImageFile, PROJECT_ICON_IMAGE_ACCEPT } from "../../lib/projectGroupImage";
import { cn } from "../../lib/utils";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../EnvironmentAvatar";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { MenuItem } from "../ui/menu";

export function EnvironmentAvatarMenuItem(props: {
  environmentId: EnvironmentId;
  onOpen: () => void;
}) {
  const avatar = useEnvironmentAvatar(props.environmentId);
  return (
    <MenuItem onClick={props.onOpen}>
      {avatar ? <EnvironmentAvatarIcon avatar={avatar} className="size-4" /> : <ImageIcon />}
      <T>Environment avatar</T>
    </MenuItem>
  );
}

export function EnvironmentAvatarPickerDialog(props: {
  environmentId: EnvironmentId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:w-72">
        <EnvironmentAvatarPickerBody
          environmentId={props.environmentId}
          onClose={() => props.onOpenChange(false)}
        />
      </DialogPopup>
    </Dialog>
  );
}

function EnvironmentAvatarPickerBody(props: { environmentId: EnvironmentId; onClose: () => void }) {
  const gt = useGT();
  const current = useEnvironmentAvatar(props.environmentId);
  const serverConfig = useAtomValue(environmentServerConfigsAtom).get(props.environmentId) ?? null;
  const connectedIds = useConnectedEnvironmentIds();
  const canWriteServerSettings = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const updateServerSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });
  const canSyncToServer =
    connectedIds.includes(props.environmentId) &&
    serverConfig?.environment.capabilities.environmentAvatar === true &&
    canWriteServerSettings;
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function select(avatar: EnvironmentAvatar | null) {
    if (canSyncToServer) {
      const result = await updateServerSettings({
        environmentId: props.environmentId,
        input: { patch: { environmentAvatar: avatar } },
      });
      if (AsyncResult.isFailure(result)) {
        throw new Error("Could not save the environment avatar.");
      }
      await persistClientSettingsUpdate((settings) => {
        if (!Object.hasOwn(settings.environmentAvatars, props.environmentId)) return settings;
        return {
          ...settings,
          environmentAvatars: withEnvironmentAvatar(
            settings.environmentAvatars,
            props.environmentId,
            null,
          ),
        };
      });
      props.onClose();
      return;
    }
    await persistClientSettingsUpdate((settings) => ({
      ...settings,
      environmentAvatars: withEnvironmentAvatar(
        settings.environmentAvatars,
        props.environmentId,
        avatar,
      ),
    }));
    props.onClose();
  }

  async function save(avatar: EnvironmentAvatar | null) {
    setBusy(true);
    setError(null);
    try {
      await select(avatar);
    } catch {
      setError(gt("Could not save the environment avatar."));
    }
    setBusy(false);
  }

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      await select({ kind: "image", dataUrl: await encodeProjectIconImageFile(file) });
    } catch {
      setError(gt("Could not save the environment avatar."));
    }
    setBusy(false);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Environment avatar</T>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={current === null}
            disabled={busy}
            className={cn(
              "flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-sm hover:bg-accent",
              current === null && "border-primary bg-primary/5",
            )}
            onClick={() => void save(null)}
          >
            <CircleSlashIcon className="size-6 text-muted-foreground" />
            <T>None</T>
          </button>
          <button
            type="button"
            aria-pressed={current?.kind === "windows"}
            disabled={busy}
            className={cn(
              "flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-sm hover:bg-accent",
              current?.kind === "windows" && "border-primary bg-primary/5",
            )}
            onClick={() => void save({ kind: "windows" })}
          >
            <EnvironmentAvatarIcon avatar={{ kind: "windows" }} className="size-6" />
            Windows
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={PROJECT_ICON_IMAGE_ACCEPT}
          className="hidden"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void upload(file);
          }}
        />
        <Button
          variant="outline"
          className="w-full"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {current?.kind === "image" ? (
            <EnvironmentAvatarIcon avatar={current} className="size-4" />
          ) : (
            <UploadIcon />
          )}
          {current?.kind === "image" ? <T>Replace image</T> : <T>Upload image</T>}
        </Button>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </DialogPanel>
    </>
  );
}

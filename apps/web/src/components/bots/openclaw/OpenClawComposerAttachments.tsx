import { useAtom } from "@effect/atom-react";
import {
  openClawAttachmentDraft,
  type OpenClawAttachmentChoice,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  type EnvironmentId,
  isProviderSendTurnSupportedImageMimeType,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { PaperclipIcon, XIcon } from "lucide-react";
import { type ClipboardEvent, type DragEvent, useRef, useState } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { ComposerFileAttachment, ComposerImageAttachment } from "~/composerDraftStore";
import {
  awaitAttachmentUploads,
  getUploadedAttachments,
  releaseAttachmentUpload,
  startAttachmentUpload,
  readAttachmentUpload,
} from "~/lib/attachmentUploadQueue";
import { prepareImageForAttachment, isHeicImageFile } from "~/lib/imageCompression";
import { randomUUID } from "~/lib/utils";
import {
  composerFileAttachmentMimeType,
  normalizeComposerImageFileMimeType,
} from "../../chat/composerAttachmentFiles";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { Spinner } from "../../ui/spinner";

export function useOpenClawAttachments(
  env: EnvironmentId,
  draftKey: string,
  enabled = true,
  onChange?: () => void,
  limits?: { maxAttachmentBytes?: number; maxImageBytes?: number },
) {
  const gt = useGT();
  const maximum = Math.min(
    PROVIDER_SEND_TURN_MAX_FILE_BYTES,
    limits?.maxAttachmentBytes ?? PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  );
  const atom = openClawAttachmentDraft(JSON.stringify([env, draftKey]));
  const [rows, change] = useAtom(atom);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<OpenClawAttachmentChoice | null>(null);
  const remove = (row: OpenClawAttachmentChoice) => {
    change({ kind: "remove", id: row.id });
    releaseAttachmentUpload(row.id);
    if (row.preview) URL.revokeObjectURL(row.preview);
  };
  const add = async (source: File) => {
    if (!enabled) return;
    if (appAtomRegistry.get(atom).length >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS) {
      setError(
        gt("You can attach up to {max} attachments per message.", {
          max: PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
        }),
      );
      return;
    }
    setError("");
    onChange?.();
    const id = randomUUID();
    const raw = normalizeComposerImageFileMimeType(source);
    const image = isProviderSendTurnSupportedImageMimeType(raw.type) || isHeicImageFile(raw);
    const choice = { id, name: raw.name, ...(image ? { preview: URL.createObjectURL(raw) } : {}) };
    change({ kind: "add", row: { ...choice, state: "uploading" } });
    const fail = (error: string) =>
      change({ kind: "replace", row: { ...choice, state: "failed", error } });
    try {
      if (!raw.size || raw.size > (image ? PROVIDER_SEND_TURN_MAX_FILE_BYTES : maximum))
        return fail(gt("Unsupported attachment size"));
      const prepared = image
        ? await prepareImageForAttachment(
            raw,
            Math.min(limits?.maxImageBytes ?? maximum, PROVIDER_SEND_TURN_MAX_IMAGE_BYTES),
          )
        : null;
      if (prepared && !prepared.ok) return fail(gt("Could not prepare image"));
      if (!appAtomRegistry.get(atom).some((row) => row.id === id)) return;
      const file = prepared?.ok ? prepared.file : raw;
      const common = {
        id,
        name: file.name,
        mimeType: composerFileAttachmentMimeType(file),
        sizeBytes: file.size,
        file,
      };
      const staged: ComposerFileAttachment | ComposerImageAttachment = image
        ? { ...common, type: "image", previewUrl: choice.preview ?? "" }
        : { ...common, type: "file" };
      startAttachmentUpload({ environmentId: env, image: staged });
      await awaitAttachmentUploads([id]);
      if (!appAtomRegistry.get(atom).some((row) => row.id === id)) return;
      const [attachment] = getUploadedAttachments({ environmentId: env, images: [staged] }) ?? [];
      if (!attachment) {
        const upload = readAttachmentUpload(id);
        return fail(upload?.status === "failed" ? upload.reason : gt("Upload failed"));
      }
      const finalPreview = image && file !== raw ? URL.createObjectURL(file) : choice.preview;
      if (choice.preview && finalPreview !== choice.preview) URL.revokeObjectURL(choice.preview);
      change({
        kind: "replace",
        row: {
          ...choice,
          ...(finalPreview ? { preview: finalPreview } : {}),
          state: "ready",
          attachment,
        },
      });
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : gt("Upload failed"));
    }
  };
  const paste = (event: ClipboardEvent<HTMLElement>) => {
    if (!enabled || !event.clipboardData.files.length) return;
    event.preventDefault();
    for (const file of Array.from(event.clipboardData.files)) void add(file);
  };
  const dragOver = (event: DragEvent<HTMLElement>) => {
    if (enabled && event.dataTransfer.types.includes("Files")) event.preventDefault();
  };
  const drop = (event: DragEvent<HTMLElement>) => {
    if (!enabled || !event.dataTransfer.files.length) return;
    event.preventDefault();
    for (const file of Array.from(event.dataTransfer.files)) void add(file);
  };
  return {
    attachments: rows.flatMap((row) => (row.state === "ready" ? [row.attachment] : [])),
    busy: rows.some((row) => row.state !== "ready"),
    clear: () => rows.forEach(remove),
    paste,
    dragOver,
    drop,
    controls: (
      <>
        <input
          type="file"
          multiple
          ref={input}
          hidden
          onChange={(event) => {
            for (const file of Array.from(event.currentTarget.files ?? [])) void add(file);
            event.currentTarget.value = "";
          }}
        />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={!enabled}
          aria-label={gt("Attach files")}
          title={gt("Attach files")}
          onClick={() => input.current?.click()}
        >
          <PaperclipIcon />
        </Button>
        {rows.map((row) => (
          <div
            key={row.id}
            className="inline-flex min-w-0 max-w-64 items-center gap-1 rounded-md bg-secondary px-1 text-xs"
          >
            {row.preview && (
              <button
                type="button"
                aria-label={gt("Preview {name}", { name: row.name })}
                onClick={() => setPreview(row)}
              >
                <img className="size-9 rounded object-cover" alt={row.name} src={row.preview} />
              </button>
            )}
            <span className="truncate">{row.name}</span>
            {row.state === "uploading" && <Spinner size="sm" />}
            {row.state === "failed" && (
              <span role="alert" className="text-destructive">
                {row.error}
              </span>
            )}
            <Button
              type="button"
              disabled={!enabled}
              size="icon-xs"
              variant="ghost"
              aria-label={gt("Remove {name}", { name: row.name })}
              onClick={() => {
                onChange?.();
                remove(row);
              }}
            >
              <XIcon />
            </Button>
          </div>
        ))}
        {error && (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
        {preview?.preview && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setPreview(null);
            }}
          >
            <DialogPopup variant="media">
              <DialogTitle>{preview.name}</DialogTitle>
              <img
                src={preview.preview}
                alt={preview.name}
                className="max-h-[76dvh] max-w-full object-contain"
              />
            </DialogPopup>
          </Dialog>
        )}
      </>
    ),
  };
}

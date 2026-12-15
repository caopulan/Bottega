import { useAtom } from "@effect/atom-react";
import {
  openClawAttachmentDraft,
  type OpenClawAttachmentChoice,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  type ChatAttachment,
  type EnvironmentId,
  isProviderSendTurnSupportedImageMimeType,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
} from "@renaissancemind/contracts";
import { T, useGT } from "gt-react";
import { CircleAlertIcon, FileIcon, PaperclipIcon, XIcon } from "lucide-react";
import { type ClipboardEvent, type DragEvent, useRef, useState } from "react";
import type { ComposerFileAttachment, ComposerImageAttachment } from "~/composerDraftStore";
import {
  awaitAttachmentUploads,
  getUploadedAttachments,
  readAttachmentUpload,
  releaseAttachmentUpload,
  startAttachmentUpload,
} from "~/lib/attachmentUploadQueue";
import { isHeicImageFile, prepareImageForAttachment } from "~/lib/imageCompression";
import { cn, randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { ComposerAttachInput } from "../../chat/ComposerAttachmentStrip";
import {
  composerFileAttachmentMimeType,
  normalizeComposerImageFileMimeType,
} from "../../chat/composerAttachmentFiles";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { Spinner } from "../../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";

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
    const fail = (reason: string) =>
      change({ kind: "replace", row: { ...choice, state: "failed", error: reason } });
    if (!raw.size || raw.size > (image ? PROVIDER_SEND_TURN_MAX_FILE_BYTES : maximum)) {
      fail(gt("Unsupported attachment size"));
      return;
    }
    const prepared = image
      ? await prepareImageForAttachment(
          raw,
          Math.min(limits?.maxImageBytes ?? maximum, PROVIDER_SEND_TURN_MAX_IMAGE_BYTES),
        ).catch(() => ({ ok: false as const }))
      : null;
    if (prepared && !prepared.ok) {
      fail(gt("Could not prepare image"));
      return;
    }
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
      fail(upload?.status === "failed" ? upload.reason : gt("Upload failed"));
      return;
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

  const imageRows = rows.filter((row) => Boolean(row.preview));
  const fileRows = rows.filter((row) => !row.preview);

  const take = () => {
    const current = appAtomRegistry.get(atom);
    if (!current.length) {
      return { attachments: [] as readonly ChatAttachment[], release: () => {} };
    }
    change({ kind: "clear" });
    let released = false;
    return {
      attachments: current.flatMap((row) => (row.state === "ready" ? [row.attachment] : [])),
      release: () => {
        if (released) return;
        released = true;
        for (const row of current) {
          releaseAttachmentUpload(row.id);
          if (row.preview) URL.revokeObjectURL(row.preview);
        }
      },
    };
  };

  return {
    attachments: rows.flatMap((row) => (row.state === "ready" ? [row.attachment] : [])),
    hasRows: rows.length > 0,
    busy: rows.some((row) => row.state !== "ready"),
    error,
    clearError: () => setError(""),
    clear: () => rows.forEach(remove),
    take,
    paste,
    dragOver,
    drop,
    strip:
      rows.length > 0 ? (
        <div className="flex flex-col gap-2 px-1 pb-2">
          {imageRows.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {imageRows.map((row) => (
                <div
                  key={row.id}
                  className={cn(
                    "group/attachment relative size-16 shrink-0 overflow-hidden rounded-lg border bg-background",
                    row.state === "failed" ? "border-destructive/70" : "border-border/80",
                  )}
                >
                  <button
                    type="button"
                    className="size-full cursor-zoom-in"
                    aria-label={gt("Preview {name}", { name: row.name })}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => setPreview(row)}
                  >
                    <img className="size-full object-cover" alt={row.name} src={row.preview} />
                  </button>
                  {row.state === "uploading" ? (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/60">
                      <Spinner size="sm" />
                    </div>
                  ) : null}
                  {row.state === "failed" ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span
                            role="alert"
                            className="absolute bottom-1 left-1 flex size-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground"
                          />
                        }
                      >
                        <CircleAlertIcon className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipPopup>{row.error}</TooltipPopup>
                    </Tooltip>
                  ) : null}
                  <Button
                    type="button"
                    variant="media-close"
                    size="icon-xs"
                    disabled={!enabled}
                    className="absolute top-1 right-1"
                    aria-label={gt("Remove {name}", { name: row.name })}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange?.();
                      remove(row);
                    }}
                  >
                    <XIcon />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
          {fileRows.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {fileRows.map((row) => (
                <div
                  key={row.id}
                  className={cn(
                    "inline-flex h-8 max-w-64 min-w-0 items-center gap-1.5 rounded-lg border bg-muted/40 ps-2.5 pe-1 text-xs",
                    row.state === "failed" ? "border-destructive/60" : "border-border/80",
                  )}
                >
                  <FileIcon
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
                  {row.state === "uploading" ? <Spinner size="sm" /> : null}
                  {row.state === "failed" ? (
                    <span role="alert" className="truncate text-destructive">
                      {row.error}
                    </span>
                  ) : null}
                  <Button
                    type="button"
                    disabled={!enabled}
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Remove {name}", { name: row.name })}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange?.();
                      remove(row);
                    }}
                  >
                    <XIcon />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null,
    attachButton: (
      <>
        <ComposerAttachInput
          ref={input}
          onPickFiles={(files) => {
            for (const file of files) void add(file);
          }}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={!enabled}
                aria-label={gt("Attach files")}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => input.current?.click()}
              />
            }
          >
            <PaperclipIcon className="translate-y-px" />
          </TooltipTrigger>
          <TooltipPopup>
            <T>Attach files</T>
          </TooltipPopup>
        </Tooltip>
        {preview?.preview ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setPreview(null);
            }}
          >
            <DialogPopup variant="media">
              <DialogTitle className="sr-only">{preview.name}</DialogTitle>
              <img
                src={preview.preview}
                alt={preview.name}
                className="max-h-[76dvh] max-w-full object-contain"
              />
            </DialogPopup>
          </Dialog>
        ) : null}
      </>
    ),
  };
}

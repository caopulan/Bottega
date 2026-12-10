import { openClawAttachmentDraft } from "@renaissancemind/client-runtime/openClawChat";
import {
  type EnvironmentId,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";

import {
  prepareTurnAttachments,
  releasePendingAttachmentUploads,
  uploadComposerAttachment,
} from "../../../lib/attachmentUpload";
import {
  isComposerImageAttachment,
  removePersistedComposerAttachmentFile,
  type DraftComposerAttachment,
} from "../../../lib/composerImages";
import { appAtomRegistry } from "../../../state/atom-registry";

export async function uploadOpenClawDraftFile(
  env: EnvironmentId,
  draft: DraftComposerAttachment,
  maxBytes: number,
  sizeError: string,
  uploadError: string,
) {
  if (draft.sizeBytes > maxBytes) throw new Error(sizeError);
  const result = await Effect.runPromise(
    prepareTurnAttachments({
      environmentId: env,
      attachments: [draft],
      supportsImageUploads: true,
      uploadAttachment: (file) => uploadComposerAttachment(env, file),
    }),
  );
  const attachment = result.status === "ready" ? result.attachments[0] : undefined;
  if (!attachment || "dataUrl" in attachment || !attachment.id) throw new Error(uploadError);
  return attachment;
}

export async function enqueueOpenClawAttachmentUpload(input: {
  readonly env: EnvironmentId;
  readonly draftKey: string;
  readonly draft: DraftComposerAttachment;
  readonly limits?: { readonly maxAttachmentBytes?: number; readonly maxImageBytes?: number };
  readonly onLimitReached?: (max: number) => void;
  readonly onChange?: () => void;
  readonly sizeError: string;
  readonly uploadError: string;
  readonly removeNonImageFileAfterUpload?: boolean;
}): Promise<{ readonly status: "queued" | "skipped-limit" }> {
  const atom = openClawAttachmentDraft(JSON.stringify([input.env, input.draftKey]));
  if (appAtomRegistry.get(atom).length >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS) {
    input.onLimitReached?.(PROVIDER_SEND_TURN_MAX_ATTACHMENTS);
    return { status: "skipped-limit" };
  }
  const maximum = Math.min(
    PROVIDER_SEND_TURN_MAX_FILE_BYTES,
    input.limits?.maxAttachmentBytes ?? PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  );
  input.onChange?.();
  const uri =
    input.draft.fileUri ?? (input.draft.type === "image" ? input.draft.previewUri : undefined);
  const row = {
    id: input.draft.id,
    name: input.draft.name,
    ...(uri && isComposerImageAttachment(input.draft) ? { preview: uri } : {}),
  };
  appAtomRegistry.set(atom, { kind: "add", row: { ...row, state: "uploading" } });
  const maxBytes = isComposerImageAttachment(input.draft)
    ? (input.limits?.maxImageBytes ?? maximum)
    : maximum;
  await uploadOpenClawDraftFile(
    input.env,
    input.draft,
    maxBytes,
    input.sizeError,
    input.uploadError,
  )
    .then((attachment) => {
      if (appAtomRegistry.get(atom).some((item) => item.id === row.id)) {
        appAtomRegistry.set(atom, { kind: "replace", row: { ...row, state: "ready", attachment } });
        return;
      }
      return releasePendingAttachmentUploads(input.env, [attachment.id]);
    })
    .catch((cause: unknown) => {
      appAtomRegistry.set(atom, {
        kind: "replace",
        row: {
          ...row,
          state: "failed",
          error: cause instanceof Error ? cause.message : input.uploadError,
        },
      });
    })
    .finally(() => {
      if (input.removeNonImageFileAfterUpload !== false && uri && !row.preview) {
        void removePersistedComposerAttachmentFile(uri).catch(() => undefined);
      }
    });
  return { status: "queued" };
}

import { useAtom } from "@effect/atom-react";
import {
  openClawAttachmentDraft,
  type OpenClawAttachmentChoice,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  type EnvironmentId,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Image, Pressable, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { Sheet } from "../../../components/ui/Sheet";
import { appAtomRegistry } from "../../../state/atom-registry";
import {
  prepareTurnAttachments,
  releasePendingAttachmentUploads,
  uploadComposerAttachment,
} from "../../../lib/attachmentUpload";
import {
  convertPastedImagesToAttachments,
  isComposerImageAttachment,
  pickComposerFiles,
  pickComposerMedia,
  removePersistedComposerAttachmentFile,
  type DraftComposerAttachment,
} from "../../../lib/composerImages";

const loadCameraPicker = () => import("expo-image-picker");

async function uploadDraftFile(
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
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<OpenClawAttachmentChoice | null>(null);
  const remove = (row: OpenClawAttachmentChoice) => {
    change({ kind: "remove", id: row.id });
    if (row.state === "ready")
      void releasePendingAttachmentUploads(env, [row.attachment.id]).catch(() => undefined);
    if (row.preview) void removePersistedComposerAttachmentFile(row.preview).catch(() => undefined);
  };
  const upload = async (draft: DraftComposerAttachment) => {
    if (appAtomRegistry.get(atom).length >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS) {
      setError(
        gt("You can attach up to {max} attachments per message.", {
          max: PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
        }),
      );
      return;
    }
    onChange?.();
    const uri = draft.fileUri ?? (draft.type === "image" ? draft.previewUri : undefined);
    const row = {
      id: draft.id,
      name: draft.name,
      ...(uri && isComposerImageAttachment(draft) ? { preview: uri } : {}),
    };
    change({ kind: "add", row: { ...row, state: "uploading" } });
    const maxBytes = isComposerImageAttachment(draft)
      ? (limits?.maxImageBytes ?? maximum)
      : maximum;
    await uploadDraftFile(
      env,
      draft,
      maxBytes,
      gt("Unsupported attachment size"),
      gt("Upload failed"),
    )
      .then((attachment) => {
        if (appAtomRegistry.get(atom).some((item) => item.id === row.id)) {
          change({ kind: "replace", row: { ...row, state: "ready", attachment } });
          return;
        }
        return releasePendingAttachmentUploads(env, [attachment.id]);
      })
      .catch((cause: unknown) => {
        change({
          kind: "replace",
          row: {
            ...row,
            state: "failed",
            error: cause instanceof Error ? cause.message : gt("Upload failed"),
          },
        });
      })
      .finally(() => {
        if (uri && !row.preview)
          void removePersistedComposerAttachmentFile(uri).catch(() => undefined);
      });
  };
  const pick = async (kind: string) => {
    if (!enabled) return;
    setError("");
    try {
      const existingCount = appAtomRegistry.get(atom).length;
      if (kind === "camera") {
        const picker = await loadCameraPicker();
        if (!(await picker.requestCameraPermissionsAsync()).granted) {
          setError(gt("Camera access is required to take a photo."));
          return;
        }
        const result = await picker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 });
        if (result.canceled) return;
        const photos = await convertPastedImagesToAttachments({
          uris: result.assets.map((asset) => asset.uri),
          existingCount,
        });
        if (photos.error) setError(photos.error);
        await Promise.all(photos.attachments.map(upload));
      } else if (kind === "files") {
        const result = await pickComposerFiles({
          existingCount,
          maxBytes: maximum,
        });
        if (result.error) setError(result.error);
        await Promise.all(result.files.map(upload));
      } else {
        const result = await pickComposerMedia({
          existingCount,
          maxVideoBytes: maximum,
        });
        if (result.error) setError(result.error);
        await Promise.all(result.attachments.map(upload));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : gt("Upload failed"));
    }
  };
  return {
    attachments: rows.flatMap((row) => (row.state === "ready" ? [row.attachment] : [])),
    busy: rows.some((row) => row.state !== "ready"),
    clear: () => rows.forEach(remove),
    controls: (
      <>
        <Menu
          actions={[
            { id: "photos", title: gt("Photo library") },
            { id: "camera", title: gt("Take photo") },
            { id: "files", title: gt("Files") },
          ]}
          onPressAction={(event) => void pick(event.nativeEvent.event)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Attach files")}
            disabled={!enabled}
            className="size-11 items-center justify-center"
          >
            <SymbolView name="paperclip" size={18} tintColorClassName="accent-foreground-muted" />
          </Pressable>
        </Menu>
        {rows.map((row) => (
          <View
            key={row.id}
            className="max-w-60 flex-row items-center gap-1 rounded-lg bg-muted px-1"
          >
            {row.preview && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt("Preview {name}", { name: row.name })}
                onPress={() => setPreview(row)}
              >
                <Image source={{ uri: row.preview }} className="size-10 rounded" />
              </Pressable>
            )}
            <AppText className="max-w-24 text-xs" numberOfLines={1}>
              {row.name}
            </AppText>
            {row.state === "uploading" && <AppText className="text-xs">{gt("Uploading…")}</AppText>}
            {row.state === "failed" && (
              <AppText className="text-xs text-destructive">{row.error}</AppText>
            )}
            <Pressable
              disabled={!enabled}
              accessibilityLabel={gt("Remove {name}", { name: row.name })}
              accessibilityRole="button"
              className="size-9 items-center justify-center"
              onPress={() => {
                onChange?.();
                remove(row);
              }}
            >
              <SymbolView name="xmark" size={13} tintColorClassName="accent-foreground-muted" />
            </Pressable>
          </View>
        ))}
        {error && (
          <AppText accessibilityLiveRegion="polite" className="text-xs text-destructive">
            {error}
          </AppText>
        )}
        {preview?.preview && (
          <Sheet title={preview.name} onClose={() => setPreview(null)}>
            <Image resizeMode="contain" source={{ uri: preview.preview }} className="h-80 w-full" />
          </Sheet>
        )}
      </>
    ),
  };
}

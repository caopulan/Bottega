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
import { Image, Pressable, ScrollView, View } from "react-native";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { Sheet } from "../../../components/ui/Sheet";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import {
  prepareTurnAttachments,
  releasePendingAttachmentUploads,
  uploadComposerAttachment,
} from "../../../lib/attachmentUpload";
import { cn } from "../../../lib/cn";
import {
  convertPastedImagesToAttachments,
  isComposerImageAttachment,
  pickComposerFiles,
  pickComposerMedia,
  removePersistedComposerAttachmentFile,
  type DraftComposerAttachment,
} from "../../../lib/composerImages";
import { appAtomRegistry } from "../../../state/atom-registry";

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
  const { scale } = useAndroidControlSizing();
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
    hasRows: rows.length > 0,
    busy: rows.some((row) => row.state !== "ready"),
    error,
    clearError: () => setError(""),
    clear: () => rows.forEach(remove),
    strip:
      rows.length > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="items-center gap-2 px-3 pt-1.5 pb-1"
        >
          {rows.map((row) =>
            row.preview ? (
              <View
                key={row.id}
                className={cn(
                  "relative size-16 overflow-hidden rounded-xl border bg-subtle",
                  row.state === "failed" ? "border-danger" : "border-border-subtle",
                )}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt("Preview {name}", { name: row.name })}
                  className="size-full"
                  onPress={() => setPreview(row)}
                >
                  <Image source={{ uri: row.preview }} className="size-full" resizeMode="cover" />
                </Pressable>
                {row.state === "uploading" ? (
                  <View
                    pointerEvents="none"
                    className="absolute inset-0 items-center justify-center bg-screen/60"
                  >
                    <AppActivityIndicator size="small" colorClassName="accent-foreground" />
                  </View>
                ) : null}
                {row.state === "failed" ? (
                  <View
                    pointerEvents="none"
                    className="absolute bottom-1 left-1 size-5 items-center justify-center rounded-full bg-danger"
                  >
                    <SymbolView
                      name="exclamationmark.triangle"
                      size={11}
                      tintColorClassName="accent-danger-foreground"
                      type="monochrome"
                    />
                  </View>
                ) : null}
                <Pressable
                  disabled={!enabled}
                  accessibilityLabel={gt("Remove {name}", { name: row.name })}
                  accessibilityRole="button"
                  hitSlop={6}
                  className="absolute top-1 right-1 size-5 items-center justify-center rounded-full bg-screen/80"
                  onPress={() => {
                    onChange?.();
                    remove(row);
                  }}
                >
                  <SymbolView
                    name="xmark"
                    size={10}
                    weight="bold"
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                </Pressable>
              </View>
            ) : (
              <View
                key={row.id}
                className={cn(
                  "h-10 max-w-56 flex-row items-center gap-2 rounded-xl border bg-subtle pr-1 pl-3",
                  row.state === "failed" ? "border-danger" : "border-border-subtle",
                )}
              >
                <SymbolView
                  name="doc"
                  size={15}
                  tintColorClassName={
                    row.state === "failed" ? "accent-danger-foreground" : "accent-icon-muted"
                  }
                  type="monochrome"
                />
                <View className="min-w-0 shrink">
                  <AppText className="font-t3-medium text-xs text-foreground" numberOfLines={1}>
                    {row.name}
                  </AppText>
                  {row.state === "failed" && (
                    <AppText className="text-2xs text-danger-foreground" numberOfLines={1}>
                      {row.error}
                    </AppText>
                  )}
                </View>
                {row.state === "uploading" ? (
                  <AppActivityIndicator size="small" colorClassName="accent-foreground-muted" />
                ) : null}
                <Pressable
                  disabled={!enabled}
                  accessibilityLabel={gt("Remove {name}", { name: row.name })}
                  accessibilityRole="button"
                  className="size-8 items-center justify-center"
                  onPress={() => {
                    onChange?.();
                    remove(row);
                  }}
                >
                  <SymbolView
                    name="xmark"
                    size={12}
                    tintColorClassName="accent-icon-muted"
                    type="monochrome"
                  />
                </Pressable>
              </View>
            ),
          )}
        </ScrollView>
      ) : null,
    attachButton: (
      <>
        <Menu
          accessible
          accessibilityRole="button"
          accessibilityLabel={gt("Attach files")}
          actions={[
            { id: "photos", title: gt("Photo library"), image: "photo" },
            { id: "camera", title: gt("Take photo"), image: "camera" },
            { id: "files", title: gt("Files"), image: "doc" },
          ]}
          onPressAction={(event) => void pick(event.nativeEvent.event)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Attach files")}
            accessibilityState={{ disabled: !enabled }}
            disabled={!enabled}
            className="size-[44px] shrink-0 items-center justify-center rounded-full active:opacity-70 disabled:opacity-50"
          >
            <SymbolView
              name="plus"
              size={Math.round(20 * scale)}
              weight="regular"
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          </Pressable>
        </Menu>
        {preview?.preview && (
          <Sheet title={preview.name} onClose={() => setPreview(null)}>
            <View className="p-4">
              <Image
                resizeMode="contain"
                source={{ uri: preview.preview }}
                className="h-80 w-full rounded-xl"
              />
            </View>
          </Sheet>
        )}
      </>
    ),
  };
}

import {
  AssetWorkspaceAssetNotFoundError,
  AuthOrchestrationReadScope,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { msg, useGT } from "gt-react-native";
import * as Dialog from "./Dialog";
import { useContext, useEffect, useEffectEvent, useState, type ComponentType } from "react";

import { loadLocalAttachmentPreview } from "../../lib/localAttachmentPreview";
import {
  downloadAndShareAttachment,
  nativeViewerErrorMessage,
  shareLocalAttachment,
} from "../../lib/attachmentDownload";
import { usePreviewPresentation } from "../../lib/previewPresentation";
import { m } from "../../i18n/messages";
import { resolveAssetForPreview } from "../../state/assets";
import { readEnvironmentScope } from "../../state/session";
import { assetContentCacheKey } from "../../lib/assetImageSource";
import { openPreviewFile } from "../../lib/previewFileCache";
import {
  filePreviewGallery,
  filePreviewKey,
  filePreviewName,
  filePreviewSourceIdentifier,
} from "../../lib/filePreviewGallery";
import { FilePreviewGallery } from "./FilePreviewGallery";
import type { MediaActionsSource } from "../../lib/mediaActionsSource";
import type {
  FilePreviewItem,
  FilePreviewModalProps,
  FilePreviewSource,
  FilePreviewViewerProps,
} from "./FilePreviewModal.types";

interface FilePreviewSessionOptions {
  /** Opens before every image resolves; the viewer takes later URLs as they arrive. */
  readonly progressiveGallery: boolean;
  readonly Viewer: ComponentType<FilePreviewViewerProps>;
}

class PreviewResolutionError extends Schema.TaggedError<PreviewResolutionError>()(
  "PreviewResolutionError",
  { cause: Schema.Defect(), fallbackMessage: Schema.String },
) {
  override get message(): string {
    return this.fallbackMessage;
  }
}

const isPreviewResolutionError = Schema.is(PreviewResolutionError);
const isAssetNotFoundError = Schema.is(AssetWorkspaceAssetNotFoundError);

function remotePreviewFailureMessage(error: unknown): string {
  if (!isAssetNotFoundError(error)) {
    return m(
      msg("Reconnect to this environment and try again. The file may have been moved or deleted."),
    );
  }
  const path = error.checkedPath ?? ("path" in error.resource ? error.resource.path : undefined);
  return path ? m(msg("The file was not found at {path}.", { path })) : error.message;
}

interface ResolvedPreviewUri {
  readonly uri: string;
  readonly dispose?: () => void;
}

async function resolvePreviewUri(
  item: FilePreviewItem,
  signal: AbortSignal,
  downloadOnMiss: boolean,
): Promise<ResolvedPreviewUri | null> {
  if ("uri" in item) return { uri: item.uri };
  if ("attachment" in item) {
    return loadLocalAttachmentPreview(item.attachment, signal).catch((error: unknown) => {
      throw new PreviewResolutionError({
        cause: error,
        fallbackMessage: m(msg("Attach the file again and retry.")),
      });
    });
  }
  const authorize = async () => {
    const asset = await resolveAssetForPreview(item.environmentId, item.resource, signal);
    if (!asset) throw new Error(m(msg("Reconnect to this environment and try again.")));
    return asset;
  };
  try {
    const canReadCachedAttachment =
      item.resource._tag === "attachment" &&
      readEnvironmentScope(item.environmentId, AuthOrchestrationReadScope);
    const asset = canReadCachedAttachment ? null : await authorize();
    const isStreamingMedia = /^(audio|video)\//i.test(item.mimeType ?? "");
    const key = isStreamingMedia
      ? undefined
      : assetContentCacheKey(item.environmentId, item.resource, asset?.fileRevision);
    const url = async () => (asset ?? (await authorize())).url;
    const file =
      key === undefined
        ? { uri: await url() }
        : await openPreviewFile({
            key,
            environmentId: item.environmentId,
            image: item.kind === "image",
            url,
            name: filePreviewName(item),
            mimeType: item.mimeType ?? "application/octet-stream",
            signal,
            downloadOnMiss,
          });
    return file === null || !item.srcFragment
      ? file
      : { ...file, uri: file.uri + item.srcFragment };
  } catch (cause) {
    throw new PreviewResolutionError({
      cause,
      fallbackMessage: remotePreviewFailureMessage(cause),
    });
  }
}

// Shares from the unresolved item so remote URLs refresh and draft files take their own lease.
function pdfActionsSource(item: FilePreviewItem): MediaActionsSource {
  const metadata = {
    name: filePreviewName(item),
    mimeType: item.mimeType ?? "application/pdf",
    ...(item.sourceIdentifier ? { sourceIdentifier: item.sourceIdentifier } : {}),
  };
  if ("uri" in item) return { ...metadata, uri: item.uri };
  if ("attachment" in item) return { ...metadata, attachment: item.attachment };
  return { ...metadata, environmentId: item.environmentId, resource: item.resource };
}

function ResolvedFilePreview(
  props: FilePreviewSessionOptions & {
    readonly source: FilePreviewSource;
    readonly onRequestClose: () => void;
    readonly onOpenError?: (error: unknown) => void;
    readonly onPresent: (isFinished: () => boolean) => void;
  },
) {
  const gt = useGT();
  const { progressiveGallery, Viewer } = props;
  // Freeze the group at opening; streaming messages and URL refreshes must not reopen the viewer.
  const [items] = useState(() => filePreviewGallery(props.source, []));
  const selectedKey = filePreviewKey(props.source);
  const selectedIndex = items.findIndex((item) => filePreviewKey(item) === selectedKey);
  // Undefined while resolving, null once it cannot be.
  const [uris, setUris] = useState<readonly (string | null | undefined)[]>(() =>
    items.map((item) => ("uri" in item ? item.uri : undefined)),
  );
  const onResolutionError = useEffectEvent((error: PreviewResolutionError) => {
    if (props.onOpenError) props.onOpenError(error.cause);
    else Dialog.alert(gt("Could not open preview"), error.fallbackMessage);
    props.onRequestClose();
  });
  // Resolves once per presentation and holds local file leases until it closes.
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- resolves preview files and holds their local file leases until the preview closes
  useEffect(() => {
    const controller = new AbortController();
    const leases: (() => void)[] = [];
    const settle = (index: number, uri: string | null) =>
      setUris((current) => current.map((value, at) => (at === index ? uri : value)));
    const resolveItem = (item: FilePreviewItem, index: number) => {
      if ("uri" in item) return;
      // Android waits for every source before opening. A cold sibling must not hold it up
      // while it downloads; its viewer reads the URL when that page is needed.
      void resolvePreviewUri(
        item,
        controller.signal,
        progressiveGallery || items.length === 1,
      ).then(
        (resolved) => {
          if (controller.signal.aborted) return resolved?.dispose?.();
          if (resolved?.dispose) leases.push(resolved.dispose);
          settle(index, resolved?.uri ?? null);
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          if (index !== selectedIndex) return settle(index, null);
          controller.abort();
          onResolutionError(
            isPreviewResolutionError(error)
              ? error
              : new PreviewResolutionError({ cause: error, fallbackMessage: m(msg("Try again.")) }),
          );
        },
      );
    };
    resolveItem(items[selectedIndex]!, selectedIndex);
    items.forEach((item, index) => {
      if (index !== selectedIndex) resolveItem(item, index);
    });
    return () => {
      controller.abort();
      for (const dispose of leases) dispose();
    };
  }, [items, selectedIndex, progressiveGallery]);
  const selected = { ...items[selectedIndex]!, name: filePreviewName(items[selectedIndex]!) };
  if (selected.kind === "image") {
    // A viewer that resets image gestures when its sources change waits for every image.
    if (!progressiveGallery && uris.some((uri) => uri === undefined)) return null;
    const images = items.map((item, index) => {
      const uri = uris[index];
      return {
        ...item,
        name: filePreviewName(item),
        sourceIdentifier: filePreviewSourceIdentifier(item),
        ...(uri ? { uri } : uri === null ? { failed: true } : {}),
      };
    });
    return (
      <Viewer
        source={{ kind: "image", images, selectedIndex }}
        onRequestClose={props.onRequestClose}
        onPresent={props.onPresent}
        {...(props.onOpenError ? { onOpenError: props.onOpenError } : {})}
      />
    );
  }
  const uri = uris[selectedIndex];
  if (!uri) return null;
  const onOpenError = (error: unknown) => {
    if (props.onOpenError) return props.onOpenError(error);
    Dialog.alert(gt("Could not open preview"), nativeViewerErrorMessage(error), [
      { text: gt("Cancel"), style: "cancel" },
      ...(selected.kind === "document" || selected.kind === "pdf"
        ? [
            {
              text: gt("Save or share"),
              onPress: () => {
                const input = {
                  attachment: {
                    name: selected.name,
                    mimeType:
                      selected.mimeType ??
                      (selected.kind === "pdf" ? "application/pdf" : "application/octet-stream"),
                  },
                  signal: new AbortController().signal,
                };
                const sharing = /^(file|content):/.test(uri)
                  ? shareLocalAttachment({ ...input, uri })
                  : downloadAndShareAttachment({ ...input, url: uri });
                void sharing.catch(() =>
                  Dialog.alert(gt("Could not share file"), gt("Please try again.")),
                );
              },
            },
          ]
        : []),
    ]);
  };
  const actionsSource =
    selected.kind === "pdf" ? (selected.actionsSource ?? pdfActionsSource(selected)) : undefined;
  return (
    <Viewer
      source={{
        ...selected,
        kind: selected.kind,
        uri,
        ...(actionsSource ? { actionsSource } : {}),
      }}
      onRequestClose={props.onRequestClose}
      onOpenError={onOpenError}
      onPresent={props.onPresent}
    />
  );
}

/**
 * The part of FilePreviewModal both platforms share: it resolves sources, freezes the gallery
 * at opening and closes with its screen. Each platform's FilePreviewModal passes its viewer.
 */
export function FilePreviewSession(props: FilePreviewModalProps & FilePreviewSessionOptions) {
  const group = useContext(FilePreviewGallery);
  const source =
    props.source === null
      ? null
      : { ...props.source, gallery: filePreviewGallery(props.source, group) };
  usePreviewPresentation(source && filePreviewKey(source), props.onRequestClose);
  // A tap can land after the native viewer closed but before its close reached the caller, which
  // still holds the same item; that tap only opens a new viewer under a new key.
  // Only a viewer that presented and has since closed reopens; one still resolving never does.
  const [opening, setOpening] = useState<{
    readonly source: FilePreviewModalProps["source"];
    readonly count: number;
    readonly presented: { readonly isFinished: () => boolean } | null;
  }>({ source: props.source, count: 0, presented: null });
  if (opening.source !== props.source) {
    const sameItem =
      opening.source !== null &&
      props.source !== null &&
      filePreviewKey(opening.source) === filePreviewKey(props.source);
    const reopened = sameItem && opening.presented?.isFinished() === true;
    setOpening({
      source: props.source,
      count: opening.count + (reopened ? 1 : 0),
      presented: sameItem && !reopened ? opening.presented : null,
    });
  }
  const { count } = opening;
  const onPresent = (isFinished: () => boolean) =>
    setOpening((current) =>
      current.count === count && current.presented === null
        ? { ...current, presented: { isFinished } }
        : current,
    );

  if (!source) return null;
  return (
    <ResolvedFilePreview
      key={`${opening.count}:${filePreviewKey(source)}`}
      source={source}
      onRequestClose={props.onRequestClose}
      progressiveGallery={props.progressiveGallery}
      Viewer={props.Viewer}
      onPresent={onPresent}
      {...(props.onOpenError ? { onOpenError: props.onOpenError } : {})}
    />
  );
}

import { formatBytes } from "~/lib/formatBytes";
import { useAtomValue } from "@effect/atom-react";
import {
  botMediaKey,
  resolveBotMedia,
  type BotAttachmentTarget,
  type BotMediaPart,
  type BotDisplayMedia,
  type BotMediaSource,
} from "@renaissancemind/client-runtime/openClawTranscript";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import {
  AudioLinesIcon,
  FileIcon,
  FileWarningIcon,
  GlobeIcon,
  ImageIcon,
  Maximize2Icon,
  VideoIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { resolveAssetUrl } from "~/assets/assetUrls";
import { assetEnvironment } from "~/state/assets";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { useAtomCommand } from "~/state/use-atom-command";
import { serverEnvironment } from "~/state/server";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeIntersection } from "~/lib/observeIntersection";
import { ensureLocalApi } from "~/localApi";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { ExpandedImageDialog } from "../../chat/ExpandedImageDialog";
import type { ExpandedImagePreview } from "../../chat/ExpandedImagePreview";
import { AttachmentFilePreview } from "../../files/AttachmentFilePreview";
import { HtmlRenderDocument } from "../../files/BrowserDocumentFrame";

const mediaIcons = {
  image: ImageIcon,
  audio: AudioLinesIcon,
  video: VideoIcon,
  file: FileIcon,
  attachment_error: FileWarningIcon,
};
const noPermission = Atom.make(false);

function FileLabel({ part }: { part: BotMediaPart }) {
  const Icon = mediaIcons[part.type];
  return (
    <>
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 truncate">{part.name}</span>
      {part.sizeBytes !== undefined && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatBytes(part.sizeBytes)}
        </span>
      )}
    </>
  );
}

type Load = (part: BotMediaPart) => Promise<BotMediaSource | null>;

function isInlineHtmlPart(part: BotMediaPart): boolean {
  return (
    part.type === "file" &&
    part.reference?.kind !== "external" &&
    (part.mimeType?.toLowerCase().includes("text/html") === true || /\.html?$/iu.test(part.name))
  );
}

function MediaTile({
  part,
  load,
  available,
  offline,
  open,
}: {
  part: BotMediaPart;
  load: Load;
  available: boolean;
  offline: boolean;
  open: (source: BotMediaSource) => void;
}) {
  const gt = useGT();
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  const [source, setSource] = useState<BotMediaSource | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [htmlHeight, setHtmlHeight] = useState(280);
  const element = useRef<HTMLDivElement>(null);
  const htmlDoc = isInlineHtmlPart(part);
  const media = part.type === "image" || part.type === "video" || part.type === "audio" || htmlDoc;
  const getSource = useStableCallback(() => load(part));
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- sign media when it approaches the scroll viewport
  useEffect(() => {
    if (!media || visible || !element.current || !available) return;
    return observeIntersection(
      element.current,
      (entry) => {
        if (entry.isIntersecting) setVisible(true);
      },
      { rootMargin: "120px" },
    );
  }, [media, visible, available]);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- resolve the signed or external resource for this mounted identity
  useEffect(() => {
    if (!visible || !available || !media) return;
    let current = true;
    void getSource().then(
      (value) => {
        if (current) {
          setSource(value);
          setFailed(!value);
        }
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [visible, media, available, getSource]);
  const show = (preview = true) => {
    if (!available || busy) return;
    setBusy(true);
    return Promise.resolve()
      .then(getSource)
      .then((file) => {
        if (!file) {
          setFailed(true);
          return;
        }
        setSource(file);
        setFailed(false);
        if (preview) open(file);
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  const error = () => {
    setSource(null);
    setFailed(true);
  };
  const inline = available && source && !failed && media;
  return (
    <div ref={element} className="min-w-0">
      {inline && part.type === "image" ? (
        <button
          type="button"
          onClick={() => void show()}
          aria-label={gt("Open {name}", { name: part.name })}
          className="block w-full overflow-hidden rounded-lg border border-border bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <img
            alt={part.name}
            src={source.url}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={error}
            className="mx-auto max-h-64 min-h-16 w-auto max-w-full object-contain"
          />
        </button>
      ) : inline && part.type === "audio" ? (
        <audio
          aria-label={part.name}
          controls
          preload="metadata"
          src={source.url}
          onError={error}
          className="w-full max-w-lg"
        />
      ) : inline && part.type === "video" ? (
        <video
          aria-label={part.name}
          controls
          playsInline
          preload="metadata"
          src={source.url}
          onError={error}
          className="max-h-80 w-full rounded-lg bg-black"
        />
      ) : inline && htmlDoc && !source.external ? (
        <div className="overflow-hidden rounded-xl border border-border/75 bg-card">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/35 px-3 py-1.5 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground/90">
              <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{part.name}</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={gt("Open {name}", { name: part.name })}
              onClick={() => void show()}
            >
              <Maximize2Icon className="size-3" />
            </Button>
          </div>
          <div style={{ height: Math.max(140, Math.min(480, htmlHeight)) }}>
            <HtmlRenderDocument
              src={source.url}
              title={part.name}
              className="block size-full"
              containScroll
              onContentHeight={(measured) => setHtmlHeight(measured)}
            />
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={!available || busy}
          onClick={() => void show(!media || !failed)}
          className="max-w-full"
          title={part.name}
        >
          <FileLabel part={part} />
        </Button>
      )}
      {failed && (
        <div role="status" className="text-xs text-destructive">
          {gt("Could not open preview")}
        </div>
      )}
      {!available && part.reference && (
        <div className="text-xs text-muted-foreground">
          {offline ? gt("Reconnect to this environment and try again.") : gt("Limited permissions")}
        </div>
      )}
    </div>
  );
}

function MediaGroup({
  parts,
  target,
}: {
  parts: readonly BotDisplayMedia[];
  target?: BotAttachmentTarget | undefined;
}) {
  const gt = useGT();
  const env = target?.environmentId ?? parts.find((p) => p.reference?.kind === "upload")?.reference;
  const environmentId =
    typeof env === "string" ? env : env?.kind === "upload" ? env.environmentId : null;
  const base = useEnvironmentHttpBaseUrl(environmentId);
  const allowed = useAtomValue(
    target
      ? serverEnvironment.openClawPanelRequest.permissionAtom(target.environmentId, {
          method: "artifacts.download",
        })
      : noPermission,
  );
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const createUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const [preview, setPreview] = useState<ExpandedImagePreview | null>(null);
  const [document, setDocument] = useState<{ file: BotMediaSource; part: BotMediaPart } | null>(
    null,
  );
  const [error, setError] = useState(false);
  const load = useStableCallback((part: BotMediaPart) =>
    resolveBotMedia(
      part,
      target,
      base,
      async (destination, input) => {
        if (!allowed) return null;
        const res = await request({ environmentId: destination.environmentId, input });
        return res._tag === "Success" ? res.value : null;
      },
      async (envId, resource) => {
        if (!base || environmentId !== envId) return null;
        const res = await createUrl({ environmentId: envId, input: { resource } });
        return res._tag === "Success" ? resolveAssetUrl(base, res.value.relativeUrl) : null;
      },
    ),
  );
  const open = async (part: BotMediaPart, index: number, source: BotMediaSource) => {
    setError(false);
    if (part.type === "image") {
      const images = await Promise.all(
        parts.map(async (item, i) => {
          const file = i === index ? source : await load(item).catch(() => null);
          return {
            name: item.name,
            src: file?.url ?? null,
            ...(file && { mimeType: file.mimeType, originalUrl: file.url }),
          };
        }),
      );
      setPreview({ images, index });
    } else if (part.type === "file" && source.external) {
      await ensureLocalApi().shell.openExternal(source.url);
    } else if (part.type === "file") setDocument({ file: source, part });
  };
  return (
    <>
      <div className={parts.length > 1 ? "grid max-w-xl grid-cols-2 gap-1.5" : "max-w-xl"}>
        {parts.map((part, i) => (
          <MediaTile
            key={botMediaKey(part, target) + part.key}
            part={part}
            offline={!base}
            available={
              !!part.reference &&
              (part.reference.kind === "external" ||
                (!!base && (part.reference.kind === "upload" || allowed)))
            }
            load={load}
            open={(source) => void open(part, i, source).catch(() => setError(true))}
          />
        ))}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {gt("Could not open preview")}
        </p>
      )}
      {preview && <ExpandedImageDialog preview={preview} onClose={() => setPreview(null)} />}
      {document && (
        <Dialog
          open
          onOpenChange={(shown) => {
            if (!shown) setDocument(null);
          }}
        >
          <DialogPopup className="w-[min(94vw,64rem)] max-w-none" showCloseButton={false}>
            <DialogTitle className="sr-only">{document.file.name}</DialogTitle>
            <div className="flex h-[min(74vh,52rem)] min-h-0 flex-col overflow-hidden rounded-lg">
              <AttachmentFilePreview
                name={document.file.name}
                mimeType={document.file.mimeType}
                sizeBytes={document.part.sizeBytes ?? 0}
                signedSource={{
                  url: document.file.url,
                  refresh: async () => (await load(document.part))?.url ?? null,
                }}
                onClose={() => setDocument(null)}
              />
            </div>
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}

export function OpenClawMediaGroup({
  parts,
  target,
}: {
  parts: readonly BotDisplayMedia[];
  target?: BotAttachmentTarget | undefined;
}) {
  if (
    !parts.some(
      (p) =>
        p.reference && (p.reference.kind === "external" || p.reference.kind === "upload" || target),
    )
  )
    return parts.map((part) => (
      <div
        key={part.key}
        className="flex min-w-0 items-center gap-2 py-1 text-sm text-muted-foreground"
      >
        <FileLabel part={part} />
      </div>
    ));
  return (
    <MediaGroup
      key={JSON.stringify([target, parts.map((p) => p.reference)])}
      parts={parts}
      target={target}
    />
  );
}

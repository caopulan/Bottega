import { formatBytes } from "~/lib/formatBytes";
import { useAtomValue } from "@effect/atom-react";
import {
  botMediaKey,
  openClawToolFile,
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
  FolderOpenIcon,
  GlobeIcon,
  ImageIcon,
  LayoutGridIcon,
  Maximize2Icon,
  VideoIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useRenderedAppearance } from "~/hooks/useTheme";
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
  widget: LayoutGridIcon,
  attachment_error: FileWarningIcon,
};
const noPermission = Atom.make(false);

function composeOpenClawWidgetHtml(
  rawHtml: string,
  appearance: "light" | "dark",
  frameToken: string,
  allowScripts: boolean,
): string {
  const themeStyle = `<style id="bottega-widget-theme">:root{color-scheme:${appearance};--bg:${appearance === "dark" ? "#141416" : "#ffffff"};--fg:${appearance === "dark" ? "#f2f2f4" : "#18181b"};--muted:${appearance === "dark" ? "#a1a1aa" : "#71717a"};--border:${appearance === "dark" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)"};}html,body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:transparent;color:var(--fg);}</style>`;
  const heightScript = allowScripts
    ? `<script>(function(){var token=${JSON.stringify(frameToken)};var post=function(){var h=Math.ceil(Math.max(document.documentElement?document.documentElement.scrollHeight:0,document.body?document.body.scrollHeight:0));if(h>0)parent.postMessage({type:"bottega:openclaw-widget-height",token:token,height:h},"*");};if(typeof ResizeObserver!=="undefined"){new ResizeObserver(post).observe(document.documentElement);}window.addEventListener("load",post);setTimeout(post,30);})();</script>`
    : "";
  if (/<\/head>/iu.test(rawHtml)) {
    return rawHtml.replace(/<\/head>/iu, `${themeStyle}</head>`) + heightScript;
  }
  return `<!doctype html><html><head><meta charset="utf-8">${themeStyle}</head><body>${rawHtml}${heightScript}</body></html>`;
}

function WidgetTile({
  part,
  target,
  available,
  offline,
}: {
  part: BotMediaPart;
  target?: BotAttachmentTarget | undefined;
  available: boolean;
  offline: boolean;
}) {
  const gt = useGT();
  const appearance = useRenderedAppearance();
  const frameToken = useId();
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  const [doc, setDoc] = useState<{ html: string; embedSandbox: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState(() =>
    Math.max(140, Math.min(600, part.preferredHeight ?? 280)),
  );
  const element = useRef<HTMLDivElement>(null);
  const docId = part.reference?.kind === "canvas" ? part.reference.docId : null;

  const loadWidget = useStableCallback(async () => {
    if (!target || !docId) return null;
    const res = await request({
      environmentId: target.environmentId,
      input: {
        bindingId: target.bindingId,
        agentId: target.agentId,
        fileSession: target.sessionKey,
        method: "canvas.document.view",
        params: { docId },
      },
    });
    if (res._tag !== "Success" || !res.value || typeof res.value !== "object") return null;
    const record = res.value as Record<string, unknown>;
    if (typeof record.html !== "string") return null;
    return {
      html: record.html,
      embedSandbox: typeof record.embedSandbox === "string" ? record.embedSandbox : "scripts",
    };
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- load inline widget HTML when the card approaches the viewport
  useEffect(() => {
    if (visible || !element.current || !available || !docId) return;
    return observeIntersection(
      element.current,
      (entry) => {
        if (entry.isIntersecting) setVisible(true);
      },
      { rootMargin: "160px" },
    );
  }, [visible, available, docId]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- fetch canvas document view for this mounted widget identity
  useEffect(() => {
    if (!visible || !available || !docId) return;
    let current = true;
    void loadWidget().then(
      (value) => {
        if (current) {
          setDoc(value);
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
  }, [visible, available, docId, loadWidget]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- receive measured content height from the sandboxed widget iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.data || typeof event.data !== "object") return;
      const data = event.data as Record<string, unknown>;
      if (
        data.type === "bottega:openclaw-widget-height" &&
        data.token === frameToken &&
        typeof data.height === "number" &&
        Number.isFinite(data.height)
      ) {
        setHeight(Math.max(120, Math.min(640, Math.round(data.height))));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameToken]);

  const allowScripts = doc?.embedSandbox !== "strict";
  const srcDoc = doc
    ? composeOpenClawWidgetHtml(doc.html, appearance, frameToken, allowScripts)
    : null;

  return (
    <div ref={element} className="min-w-0">
      {available && srcDoc && !failed ? (
        <div className="overflow-hidden rounded-xl border border-border/75 bg-card shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/35 px-3 py-1.5 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground/90">
              <LayoutGridIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{part.name}</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={gt("Open {name}", { name: part.name })}
              onClick={() => setExpanded(true)}
            >
              <Maximize2Icon className="size-3" />
            </Button>
          </div>
          <div style={{ height }}>
            <iframe
              title={part.name}
              srcDoc={srcDoc}
              sandbox={allowScripts ? "allow-scripts" : ""}
              className="block size-full border-0"
            />
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <FileLabel part={part} />
          {available && !failed ? <span>{gt("Loading…")}</span> : null}
        </div>
      )}
      {failed ? (
        <div role="status" className="mt-1 text-xs text-destructive">
          {gt("Could not open preview")}
        </div>
      ) : null}
      {!available && part.reference ? (
        <div className="mt-1 text-xs text-muted-foreground">
          {offline ? gt("Reconnect to this environment and try again.") : gt("Limited permissions")}
        </div>
      ) : null}
      {expanded && srcDoc ? (
        <Dialog
          open
          onOpenChange={(shown) => {
            if (!shown) setExpanded(false);
          }}
        >
          <DialogPopup className="w-[min(94vw,68rem)] max-w-none" showCloseButton={false}>
            <DialogTitle className="sr-only">{part.name}</DialogTitle>
            <div className="flex h-[min(78vh,56rem)] min-h-0 flex-col overflow-hidden rounded-lg bg-card">
              <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2">
                <span className="truncate text-sm font-medium">{part.name}</span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setExpanded(false)}
                >
                  {gt("Close")}
                </Button>
              </div>
              <iframe
                title={part.name}
                srcDoc={srcDoc}
                sandbox={allowScripts ? "allow-scripts" : ""}
                className="min-h-0 flex-1 border-0"
              />
            </div>
          </DialogPopup>
        </Dialog>
      ) : null}
    </div>
  );
}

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
        {parts.map((part, i) =>
          part.type === "widget" && part.reference?.kind === "canvas" ? (
            <WidgetTile
              key={botMediaKey(part, target) + part.key}
              part={part}
              target={target}
              offline={!base}
              available={!!base && allowed}
            />
          ) : (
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
          ),
        )}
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

export function OpenClawSessionFilePreviewDialog({
  target,
  relativePath,
  onOpenFilesPanel,
  onClose,
}: {
  target: BotAttachmentTarget;
  relativePath: string;
  onOpenFilesPanel?: (() => void) | undefined;
  onClose: () => void;
}) {
  const gt = useGT();
  const base = useEnvironmentHttpBaseUrl(target.environmentId);
  const allowed = useAtomValue(
    serverEnvironment.openClawPanelRequest.permissionAtom(target.environmentId, {
      method: "sessions.files.download",
    }),
  );
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [source, setSource] = useState<BotMediaSource | null>(null);
  const [failed, setFailed] = useState(false);

  const loadFile = useStableCallback(async (pathToLoad: string) => {
    const filePart = openClawToolFile(pathToLoad);
    if (!filePart || !allowed || !base) return null;
    return resolveBotMedia(
      filePart,
      target,
      base,
      async (destination, input) => {
        const res = await request({ environmentId: destination.environmentId, input });
        return res._tag === "Success" ? res.value : null;
      },
      async () => null,
    );
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- load signed session file URL when the preview dialog opens
  useEffect(() => {
    let current = true;
    void loadFile(relativePath).then(
      (file) => {
        if (current) {
          setSource(file);
          setFailed(!file);
        }
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [relativePath, loadFile]);

  return (
    <Dialog
      open
      onOpenChange={(shown) => {
        if (!shown) onClose();
      }}
    >
      <DialogPopup className="w-[min(94vw,64rem)] max-w-none" showCloseButton={false}>
        <DialogTitle className="sr-only">{relativePath}</DialogTitle>
        <div className="flex h-[min(74vh,52rem)] min-h-0 flex-col overflow-hidden rounded-lg">
          {source ? (
            <AttachmentFilePreview
              name={source.name}
              mimeType={source.mimeType}
              sizeBytes={0}
              signedSource={{
                url: source.url,
                refresh: async () => (await loadFile(relativePath))?.url ?? null,
              }}
              onClose={onClose}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-mono text-xs text-muted-foreground">{relativePath}</p>
              <p role="status" className="text-sm text-muted-foreground">
                {failed ? gt("Could not open preview") : gt("Loading…")}
              </p>
              <div className="flex items-center gap-2">
                {onOpenFilesPanel ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onOpenFilesPanel();
                    }}
                  >
                    <FolderOpenIcon />
                    {gt("Open Files panel")}
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                  {gt("Close")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogPopup>
    </Dialog>
  );
}

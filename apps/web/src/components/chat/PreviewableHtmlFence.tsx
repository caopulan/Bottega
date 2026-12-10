import { useGT } from "gt-react";
import { CodeIcon, EyeIcon, Maximize2Icon } from "lucide-react";
import { use, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogPopup, DialogTitle } from "../ui/dialog";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { findRevealRef, MarkdownFindContext } from "./markdownFindContext";

const MIN_FRAME_HEIGHT = 120;
const MAX_INLINE_HEIGHT = 520;
const DEFAULT_FRAME_HEIGHT = 280;

function isVisualHtmlSnippet(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return false;
  if (/^(?:<!doctype\s+html|<html\b|<svg\b)/iu.test(trimmed)) return true;
  if (/<(?:style|canvas|svg|table|iframe|chart)\b/iu.test(trimmed)) return true;
  const lineCount = trimmed.split(/\r?\n/u).length;
  return lineCount >= 4 && /<(?:div|section|article|main|header|figure|form)\b/iu.test(trimmed);
}

function buildSandboxedHtmlSrcDoc(code: string, frameId: string, theme: "light" | "dark"): string {
  const dark = theme === "dark";
  const resizeScript = `<script>(function(){var id=${JSON.stringify(frameId)};var last=0;function post(){var body=document.body,doc=document.documentElement;if(!body||!doc)return;var h=Math.ceil(Math.max(body.scrollHeight,body.offsetHeight,doc.scrollHeight,doc.offsetHeight));if(h>0&&Math.abs(h-last)>1){last=h;parent.postMessage({type:"bottega:html-fence-height",id:id,height:h},"*");}}if(typeof ResizeObserver!=="undefined"){var ro=new ResizeObserver(post);if(document.documentElement)ro.observe(document.documentElement);window.addEventListener("DOMContentLoaded",function(){if(document.body)ro.observe(document.body);post();});}window.addEventListener("load",post);setTimeout(post,60);})();</script>`;

  if (/^(?:<!doctype\s+html|<html\b)/iu.test(code.trim())) {
    if (/<\/body>/iu.test(code)) {
      return code.replace(/<\/body>/iu, `${resizeScript}</body>`);
    }
    return `${code}\n${resizeScript}`;
  }

  const baseCss = `html{color-scheme:${theme};font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.5;color:${dark ? "#e5e7eb" : "#111827"};background:transparent;}body{margin:0;padding:12px;box-sizing:border-box;}*,*::before,*::after{box-sizing:inherit;}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${baseCss}</style></head><body>${code}${resizeScript}</body></html>`;
}

function SandboxedHtmlFrame({
  code,
  title,
  theme,
  fullscreen = false,
}: {
  code: string;
  title: string;
  theme: "light" | "dark";
  fullscreen?: boolean;
}) {
  const frameId = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState(DEFAULT_FRAME_HEIGHT);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- listens for height reports from the sandboxed opaque-origin iframe
  useEffect(() => {
    if (fullscreen) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data;
      if (
        typeof data !== "object" ||
        data === null ||
        !("type" in data) ||
        data.type !== "bottega:html-fence-height" ||
        !("id" in data) ||
        data.id !== frameId ||
        !("height" in data) ||
        typeof data.height !== "number" ||
        !Number.isFinite(data.height)
      ) {
        return;
      }
      const clamped = Math.max(
        MIN_FRAME_HEIGHT,
        Math.min(MAX_INLINE_HEIGHT, Math.ceil(data.height)),
      );
      setMeasuredHeight(clamped);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameId, fullscreen]);

  const srcDoc = buildSandboxedHtmlSrcDoc(code, frameId, theme);

  return (
    <iframe
      ref={iframeRef}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      className={
        fullscreen ? "block size-full border-0 bg-background" : "block w-full border-0 bg-card/40"
      }
      style={fullscreen ? undefined : { height: measuredHeight }}
    />
  );
}

export function PreviewableHtmlFence({
  code,
  language,
  fenceTitle,
  theme,
  isStreaming,
  children,
}: {
  code: string;
  language: string;
  fenceTitle: string | null;
  theme: "light" | "dark";
  isStreaming: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const [choice, setChoice] = useState<boolean | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const searching = use(MarkdownFindContext);
  const revealSource = () => setChoice(false);
  const sourceRevealRef = findRevealRef(revealSource);
  const defaultPreview = isVisualHtmlSnippet(code);
  const showPreview = !isStreaming && code.trim().length > 0 && (choice ?? defaultPreview);
  const toggleLabel = showPreview ? gt("Show HTML source") : gt("Preview HTML");
  const title = fenceTitle || gt("HTML preview");

  return (
    <>
      <MarkdownCodeBlock
        code={code}
        language={language}
        fenceTitle={fenceTitle}
        theme={theme}
        isStreaming={isStreaming}
        canWrap={!showPreview}
        viewToggle={
          isStreaming ? null : (
            <>
              {showPreview ? (
                <SharedTooltipTrigger
                  label={gt("Open full screen")}
                  render={
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon-xs"
                      onClick={() => setFullscreen(true)}
                      aria-label={gt("Open full screen")}
                    />
                  }
                >
                  <Maximize2Icon className="size-3" />
                </SharedTooltipTrigger>
              ) : null}
              <SharedTooltipTrigger
                label={toggleLabel}
                render={
                  <Button
                    type="button"
                    variant="ghost-muted"
                    size="icon-xs"
                    onClick={() => setChoice(!showPreview)}
                    aria-label={toggleLabel}
                    aria-pressed={showPreview}
                  />
                }
              >
                {showPreview ? <CodeIcon className="size-3" /> : <EyeIcon className="size-3" />}
              </SharedTooltipTrigger>
            </>
          )
        }
      >
        {showPreview ? (
          <div className="border-t border-border/50 bg-background/60">
            <SandboxedHtmlFrame code={code} title={title} theme={theme} />
            {searching ? (
              <pre ref={sourceRevealRef} hidden aria-hidden>
                {code}
              </pre>
            ) : null}
          </div>
        ) : (
          children
        )}
      </MarkdownCodeBlock>
      {fullscreen ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setFullscreen(false);
          }}
        >
          <DialogPopup className="w-[min(94vw,72rem)] max-w-none" showCloseButton={false}>
            <div className="flex h-[min(84vh,56rem)] min-h-0 flex-col overflow-hidden rounded-lg">
              <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2">
                <div className="min-w-0 flex-1 truncate">
                  <DialogTitle>{title}</DialogTitle>
                </div>
                <DialogClose render={<Button type="button" size="xs" variant="ghost" />}>
                  {gt("Close")}
                </DialogClose>
              </div>
              <div className="min-h-0 flex-1">
                <SandboxedHtmlFrame code={code} title={title} theme={theme} fullscreen />
              </div>
            </div>
          </DialogPopup>
        </Dialog>
      ) : null}
    </>
  );
}

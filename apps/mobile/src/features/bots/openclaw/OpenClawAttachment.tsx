import { formatBytes } from "../../../lib/formatBytes";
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
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import { useCallback, useEffect, useState, type ComponentRef } from "react";
import { Modal, Pressable, View } from "react-native";
import { WebView } from "react-native-webview";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { FilePreviewModal, type FilePreviewSource } from "../../../components/ui/FilePreviewModal";
import { MediaVideoPlayer } from "../../../components/MediaVideoPlayer";
import { AudioFilePreview } from "../../files/AudioFilePreview";
import { tryOpenWebLink } from "../../../lib/openExternalUrl";
import { useStableCallback } from "../../../lib/useStableCallback";
import { refreshAssetUrl } from "../../../state/assets";
import { serverEnvironment } from "../../../state/server";
import { usePreparedConnection } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import type { BotTranscriptViewport } from "./useBotTranscriptViewport";

const noPermission = Atom.make(false);
const mediaIcons = {
  image: "photo",
  audio: "headphones",
  video: "play",
  file: "doc",
  widget: "square.grid.2x2",
  attachment_error: "exclamationmark.triangle",
} as const;
type Load = (part: BotMediaPart) => Promise<BotMediaSource | null>;

function FileLabel({ part }: { part: BotMediaPart }) {
  return (
    <>
      <SymbolView
        name={mediaIcons[part.type]}
        size={16}
        tintColorClassName="accent-foreground-muted"
      />
      <AppText numberOfLines={2} className="min-w-0 shrink text-sm">
        {part.name}
      </AppText>
      {part.sizeBytes !== undefined && (
        <AppText className="text-xs text-foreground-muted">{formatBytes(part.sizeBytes)}</AppText>
      )}
    </>
  );
}

function composeMobileWidgetHtml(rawHtml: string, dark: boolean): string {
  const themeStyle = `<style id="bottega-widget-theme">:root{color-scheme:${dark ? "dark" : "light"};--bg:${dark ? "#141416" : "#ffffff"};--fg:${dark ? "#f2f2f4" : "#18181b"};--muted:${dark ? "#a1a1aa" : "#71717a"};--border:${dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)"};}html,body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:transparent;color:var(--fg);}</style>`;
  if (/<\/head>/iu.test(rawHtml)) {
    return rawHtml.replace(/<\/head>/iu, `${themeStyle}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${themeStyle}</head><body>${rawHtml}</body></html>`;
}

function WidgetTile({
  part,
  target,
  viewport,
  available,
  offline,
}: {
  part: BotMediaPart;
  target?: BotAttachmentTarget | undefined;
  viewport?: BotTranscriptViewport | undefined;
  available: boolean;
  offline: boolean;
}) {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
  const dark = themeAppearance === "dark";
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [visible, setVisible] = useState(!viewport);
  const [doc, setDoc] = useState<{ html: string; embedSandbox: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const docId = part.reference?.kind === "canvas" ? part.reference.docId : null;
  const preferredHeight = Math.max(160, Math.min(420, part.preferredHeight ?? 240));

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

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- load inline widget HTML after the native scroll viewport reaches its tile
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

  const observe = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      if (node && viewport && !visible && available && docId)
        return viewport.observe(node, () => setVisible(true));
    },
    [viewport, visible, available, docId],
  );

  const allowScripts = doc?.embedSandbox !== "strict";
  const html = doc ? composeMobileWidgetHtml(doc.html, dark) : null;

  return (
    <View
      ref={observe}
      collapsable={false}
      onLayout={viewport ? () => viewport.refresh() : undefined}
      className="min-w-0 flex-1 gap-1"
    >
      {available && html && !failed ? (
        <View className="overflow-hidden rounded-xl border border-border bg-grouped-card">
          <View className="flex-row items-center justify-between border-b border-separator px-3 py-1.5">
            <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
              <SymbolView
                name="square.grid.2x2"
                size={13}
                tintColorClassName="accent-foreground-muted"
              />
              <AppText numberOfLines={1} className="min-w-0 shrink font-t3-medium text-xs">
                {part.name}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Open {name}", { name: part.name })}
              hitSlop={8}
              onPress={() => setFullscreen(true)}
              className="min-h-[32px] min-w-[32px] items-center justify-center rounded-md active:bg-subtle-strong"
            >
              <SymbolView
                name="arrow.up.left.and.arrow.down.right"
                size={13}
                tintColorClassName="accent-foreground-muted"
              />
            </Pressable>
          </View>
          <View style={{ height: preferredHeight }}>
            <WebView
              originWhitelist={["about:*"]}
              source={{ html }}
              javaScriptEnabled={allowScripts}
              domStorageEnabled={false}
              sharedCookiesEnabled={false}
              thirdPartyCookiesEnabled={false}
              scrollEnabled
              nestedScrollEnabled
              style={{ flex: 1, backgroundColor: "transparent" }}
              onShouldStartLoadWithRequest={(req) =>
                req.url === "about:blank" || req.url.startsWith("about:")
              }
            />
          </View>
        </View>
      ) : (
        <View className="min-h-[44px] flex-row items-center gap-2 rounded-lg border border-border px-3 py-2">
          <FileLabel part={part} />
        </View>
      )}
      {failed ? (
        <AppText className="text-xs text-destructive">{gt("Could not open preview")}</AppText>
      ) : null}
      {!available && part.reference ? (
        <AppText className="text-xs text-foreground-muted">
          {offline ? gt("Reconnect to this environment and try again.") : gt("Limited permissions")}
        </AppText>
      ) : null}
      {fullscreen && html ? (
        <Modal
          visible
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setFullscreen(false)}
        >
          <View className="flex-1 bg-screen">
            <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
              <AppText numberOfLines={1} className="min-w-0 flex-1 font-t3-semibold text-base">
                {part.name}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt("Close")}
                onPress={() => setFullscreen(false)}
                className="min-h-[36px] justify-center px-2"
              >
                <AppText className="font-t3-medium text-sm text-md-link">{gt("Close")}</AppText>
              </Pressable>
            </View>
            <WebView
              originWhitelist={["about:*"]}
              source={{ html }}
              javaScriptEnabled={allowScripts}
              domStorageEnabled={false}
              sharedCookiesEnabled={false}
              thirdPartyCookiesEnabled={false}
              style={{ flex: 1 }}
              onShouldStartLoadWithRequest={(req) =>
                req.url === "about:blank" || req.url.startsWith("about:")
              }
            />
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

function MediaTile({
  part,
  viewport,
  load,
  available,
  offline,
  open,
}: {
  part: BotMediaPart;
  viewport?: BotTranscriptViewport | undefined;
  load: Load;
  available: boolean;
  offline: boolean;
  open: (source: BotMediaSource) => void;
}) {
  const gt = useGT();
  const [visible, setVisible] = useState(!viewport);
  const [source, setSource] = useState<BotMediaSource | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const media = part.type === "image" || part.type === "video" || part.type === "audio";
  const getSource = useStableCallback(() => load(part));
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- resolve media after the native scroll viewport reaches its tile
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
  }, [available, visible, media, getSource]);
  const observe = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      if (node && viewport && media && !visible && available)
        return viewport.observe(node, () => setVisible(true));
    },
    [viewport, media, visible, available],
  );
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
  const inline = available && source && media && !failed;
  return (
    <View
      ref={observe}
      collapsable={false}
      onLayout={viewport ? () => viewport.refresh() : undefined}
      className="min-w-0 flex-1 gap-1"
    >
      {inline && part.type === "image" ? (
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={gt("Open {name}", { name: part.name })}
          onPress={() => void show()}
          className="overflow-hidden rounded-xl border border-border bg-subtle active:opacity-80"
        >
          <Image
            source={{ uri: source.url }}
            recyclingKey={source.url}
            contentFit="contain"
            cachePolicy="memory-disk"
            style={{ width: "100%", height: 155 }}
            onError={() => setFailed(true)}
          />
        </Pressable>
      ) : inline && part.type === "audio" ? (
        <AudioFilePreview uri={source.url} onRetry={() => void show(false)} />
      ) : inline && part.type === "video" ? (
        <MediaVideoPlayer
          uri={source.url}
          name={source.name}
          thumbnailKey={source.url}
          resolvePlaybackUri={async () => (await getSource())?.url ?? null}
          actionsSource={{ uri: source.url, name: source.name, mimeType: source.mimeType }}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Open {name}", { name: part.name })}
          accessibilityState={{ disabled: !available || busy, busy }}
          disabled={!available || busy}
          onPress={() => void show(!media || !failed)}
          className="min-h-[44px] min-w-0 self-start flex-row items-center gap-2 rounded-lg border border-border px-3 py-2 active:bg-subtle-strong android:min-h-[48px]"
        >
          <FileLabel part={part} />
        </Pressable>
      )}
      {failed && (
        <AppText className="text-xs text-destructive">{gt("Could not open preview")}</AppText>
      )}
      {!available && part.reference && (
        <AppText className="text-xs text-foreground-muted">
          {offline ? gt("Reconnect to this environment and try again.") : gt("Limited permissions")}
        </AppText>
      )}
    </View>
  );
}

function MediaGroup({ parts, target, viewport }: GroupProps) {
  const gt = useGT();
  const env = target?.environmentId ?? parts.find((p) => p.reference?.kind === "upload")?.reference;
  const environmentId =
    typeof env === "string" ? env : env?.kind === "upload" ? env.environmentId : null;
  const prepared = usePreparedConnection(environmentId);
  const base = Option.isSome(prepared) ? prepared.value.httpBaseUrl : null;
  const allowed = useAtomValue(
    target
      ? serverEnvironment.openClawPanelRequest.permissionAtom(target.environmentId, {
          method: "artifacts.download",
        })
      : noPermission,
  );
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [preview, setPreview] = useState<FilePreviewSource | null>(null);
  const [error, setError] = useState(false);
  const load = useStableCallback((part: BotMediaPart) =>
    resolveBotMedia(
      part,
      target,
      base,
      async (destination, input) => {
        if (!allowed) return null;
        const result = await request({ environmentId: destination.environmentId, input });
        return result._tag === "Success" ? result.value : null;
      },
      refreshAssetUrl,
    ),
  );
  const open = async (part: BotMediaPart, index: number, file: BotMediaSource) => {
    setError(false);
    if (part.type === "file" && file.external) {
      await tryOpenWebLink(file.url, "markdown-link");
      return;
    }
    if (part.type !== "image" && part.type !== "file") return;
    const kind =
      part.type === "image"
        ? "image"
        : /pdf/i.test(file.mimeType) || /\.pdf$/i.test(file.name)
          ? "pdf"
          : "document";
    const source = {
      kind,
      uri: file.url,
      name: file.name,
      mimeType: file.mimeType,
      actionsSource: { uri: file.url, name: file.name, mimeType: file.mimeType },
    } as const;
    if (kind === "image" && parts.length > 1) {
      const gallery = await Promise.all(
        parts.map(async (item, i) => {
          const r = i === index ? file : await load(item).catch(() => null);
          return r
            ? {
                kind: "image" as const,
                uri: r.url,
                name: r.name,
                mimeType: r.mimeType,
                actionsSource: { uri: r.url, name: r.name, mimeType: r.mimeType },
              }
            : null;
        }),
      );
      setPreview({ ...source, gallery: gallery.filter((v) => v !== null) });
    } else setPreview(source);
  };
  return (
    <View className="gap-1.5">
      {Array.from({ length: Math.ceil(parts.length / 2) }, (_, r) => (
        <View key={parts[r * 2]!.key} className="flex-row gap-1.5">
          {parts
            .slice(r * 2, r * 2 + 2)
            .map((part, i) =>
              part.type === "widget" && part.reference?.kind === "canvas" ? (
                <WidgetTile
                  key={botMediaKey(part, target) + part.key}
                  part={part}
                  target={target}
                  viewport={viewport}
                  offline={!base}
                  available={!!base && allowed}
                />
              ) : (
                <MediaTile
                  key={botMediaKey(part, target) + part.key}
                  part={part}
                  viewport={viewport}
                  offline={!base}
                  available={
                    !!part.reference &&
                    (part.reference.kind === "external" ||
                      (!!base && (part.reference.kind === "upload" || allowed)))
                  }
                  load={load}
                  open={(file) => void open(part, r * 2 + i, file).catch(() => setError(true))}
                />
              ),
            )}
        </View>
      ))}
      {error && (
        <AppText accessibilityRole="alert" className="text-xs text-destructive">
          {gt("Could not open preview")}
        </AppText>
      )}
      <FilePreviewModal source={preview} onRequestClose={() => setPreview(null)} />
    </View>
  );
}
interface GroupProps {
  parts: readonly BotDisplayMedia[];
  target?: BotAttachmentTarget | undefined;
  viewport?: BotTranscriptViewport | undefined;
}
export function OpenClawMediaGroup(props: GroupProps) {
  if (
    !props.parts.some(
      (p) =>
        p.reference &&
        (p.reference.kind === "external" || p.reference.kind === "upload" || props.target),
    )
  )
    return props.parts.map((part) => (
      <View key={part.key} className="min-w-0 flex-row items-center gap-2 py-1">
        <FileLabel part={part} />
      </View>
    ));
  return (
    <MediaGroup
      key={JSON.stringify([props.target, props.parts.map((p) => p.reference)])}
      {...props}
    />
  );
}

export function OpenClawSessionFileModal({
  target,
  relativePath,
  onClose,
}: {
  target: BotAttachmentTarget;
  relativePath: string | null;
  onClose: () => void;
}) {
  const prepared = usePreparedConnection(target.environmentId);
  const base = Option.isSome(prepared) ? prepared.value.httpBaseUrl : null;
  const allowed = useAtomValue(
    serverEnvironment.openClawPanelRequest.permissionAtom(target.environmentId, {
      method: "sessions.files.download",
    }),
  );
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [resolved, setResolved] = useState<{ path: string; preview: FilePreviewSource } | null>(
    null,
  );

  const loadFile = useStableCallback(async (pathToLoad: string) => {
    const filePart = openClawToolFile(pathToLoad);
    if (!filePart || !allowed || !base) return null;
    return resolveBotMedia(
      filePart,
      target,
      base,
      async (destination, input) => {
        const result = await request({ environmentId: destination.environmentId, input });
        return result._tag === "Success" ? result.value : null;
      },
      refreshAssetUrl,
    );
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- resolve signed file preview URL when a relative file link is tapped
  useEffect(() => {
    if (!relativePath) return;
    let current = true;
    void loadFile(relativePath).then((file) => {
      if (!current) return;
      if (!file) {
        onClose();
        return;
      }
      const kind = /pdf/i.test(file.mimeType) || /\.pdf$/i.test(file.name) ? "pdf" : "document";
      setResolved({
        path: relativePath,
        preview: {
          kind,
          uri: file.url,
          name: file.name,
          mimeType: file.mimeType,
          actionsSource: { uri: file.url, name: file.name, mimeType: file.mimeType },
        },
      });
    });
    return () => {
      current = false;
    };
  }, [relativePath, loadFile, onClose]);

  const activeSource = relativePath && resolved?.path === relativePath ? resolved.preview : null;
  return <FilePreviewModal source={activeSource} onRequestClose={onClose} />;
}

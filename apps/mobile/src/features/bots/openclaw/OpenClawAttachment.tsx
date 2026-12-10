import { formatBytes } from "../../../lib/formatBytes";
import { useAtomValue } from "@effect/atom-react";
import {
  botMediaKey,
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
import { Pressable, View } from "react-native";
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
          {parts.slice(r * 2, r * 2 + 2).map((part, i) => (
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
          ))}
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

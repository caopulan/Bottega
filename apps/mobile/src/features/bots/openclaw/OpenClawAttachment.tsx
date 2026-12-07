import { useAtomValue } from "@effect/atom-react";
import type { OpenClawMediaPart } from "@t3tools/contracts";
import {
  openClawAttachmentDownload,
  openClawAttachmentRequest,
  openClawExternalAttachmentUrl,
  type BotAttachmentTarget,
} from "@t3tools/client-runtime/openClawTranscript";
import * as Option from "effect/Option";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { FilePreviewModal, type FilePreviewSource } from "../../../components/ui/FilePreviewModal";
import { VideoPreviewModal } from "../../../components/ui/VideoPreviewModal";
import { tryOpenWebLink } from "../../../lib/openExternalUrl";
import { serverEnvironment } from "../../../state/server";
import { usePreparedConnection } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";

const mediaIcons = {
  image: "photo",
  audio: "headphones",
  video: "play",
  file: "doc",
  attachment_error: "exclamationmark.triangle",
} as const;

function FileLabel({ part }: { part: OpenClawMediaPart }) {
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
    </>
  );
}
function ArtifactAttachment({
  part,
  target,
  reference,
}: {
  part: OpenClawMediaPart;
  target: BotAttachmentTarget;
  reference: Exclude<NonNullable<OpenClawMediaPart["reference"]>, { kind: "external" }>;
}) {
  const gt = useGT();
  const input = openClawAttachmentRequest(target, part, reference);
  const connection = usePreparedConnection(target.environmentId);
  const allowed = useAtomValue(
    serverEnvironment.openClawPanelRequest.permissionAtom(target.environmentId, input),
  );
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [state, setState] = useState<"idle" | "loading" | "error" | FilePreviewSource>("idle");
  const open = async () => {
    if (Option.isNone(connection) || !allowed) return;
    setState("loading");
    const result = await request({ environmentId: target.environmentId, input });
    const file =
      result._tag === "Success"
        ? openClawAttachmentDownload(connection.value.httpBaseUrl, result.value, part)
        : null;
    if (!file) {
      setState("error");
      return;
    }
    if (file.kind === "external") {
      await tryOpenWebLink(file.url, "markdown-link");
      setState("idle");
      return;
    }
    const kind =
      part.type === "image"
        ? "image"
        : file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name)
          ? "pdf"
          : "document";
    setState({
      uri: file.url,
      name: file.name,
      kind,
      ...(file.mimeType && { mimeType: file.mimeType }),
    });
  };
  const connected = Option.isSome(connection);
  return (
    <View className="min-w-0 gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt("Open {name}", { name: part.name })}
        accessibilityState={{ disabled: !connected || !allowed, busy: state === "loading" }}
        disabled={!connected || !allowed || state === "loading"}
        onPress={() => void open().catch(() => setState("error"))}
        className="min-h-[44px] self-start flex-row items-center gap-2 rounded-lg border border-border px-3 py-2 active:bg-subtle-strong android:min-h-[48px]"
      >
        <FileLabel part={part} />
        {state === "loading" && (
          <AppText className="text-xs text-foreground-muted">{gt("Loading…")}</AppText>
        )}
      </Pressable>
      {state === "error" && (
        <AppText className="text-xs text-destructive">{gt("Could not open preview")}</AppText>
      )}
      {(!connected || !allowed) && (
        <AppText className="text-xs text-foreground-muted">
          {!connected
            ? gt("Reconnect to this environment and try again.")
            : gt("Limited permissions")}
        </AppText>
      )}
      {part.type === "video" ? (
        <VideoPreviewModal
          source={
            typeof state === "object" && "uri" in state
              ? {
                  type: "media",
                  uri: state.uri,
                  name: state.name ?? part.name,
                  mimeType: state.mimeType ?? "video/mp4",
                }
              : null
          }
          onRequestClose={() => setState("idle")}
        />
      ) : (
        <FilePreviewModal
          source={typeof state === "object" ? state : null}
          onRequestClose={() => setState("idle")}
        />
      )}
    </View>
  );
}
export function OpenClawAttachment({
  part,
  target,
}: {
  part: OpenClawMediaPart;
  target: BotAttachmentTarget | undefined;
}) {
  const gt = useGT();
  const reference = part.reference;
  if (reference && reference.kind !== "external" && target)
    return <ArtifactAttachment part={part} target={target} reference={reference} />;
  const url = reference?.kind === "external" && openClawExternalAttachmentUrl(reference.url);
  return url ? (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={gt("Open {name}", { name: part.name })}
      className="min-h-[44px] self-start flex-row items-center gap-2 rounded-lg border border-border px-3 py-2 active:bg-subtle-strong android:min-h-[48px]"
      onPress={() => void tryOpenWebLink(url, "markdown-link")}
    >
      <FileLabel part={part} />
      <SymbolView name="arrow.up.right" size={12} tintColorClassName="accent-foreground-muted" />
    </Pressable>
  ) : (
    <View className="min-w-0 flex-row items-center gap-2 py-1">
      <FileLabel part={part} />
    </View>
  );
}

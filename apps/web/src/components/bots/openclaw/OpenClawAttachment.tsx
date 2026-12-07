import { useAtomValue } from "@effect/atom-react";
import type { OpenClawMediaPart } from "@t3tools/contracts";
import {
  openClawAttachmentDownload,
  openClawAttachmentRequest,
  openClawExternalAttachmentUrl,
  type BotAttachmentTarget,
} from "@t3tools/client-runtime/openClawTranscript";
import { useGT } from "gt-react";
import {
  AudioLinesIcon,
  ExternalLinkIcon,
  FileIcon,
  FileWarningIcon,
  ImageIcon,
  VideoIcon,
} from "lucide-react";
import { useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { ensureLocalApi } from "~/localApi";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { Spinner } from "../../ui/spinner";

import { AttachmentFilePreview } from "../../files/AttachmentFilePreview";
const mediaIcons = {
  image: ImageIcon,
  audio: AudioLinesIcon,
  video: VideoIcon,
  file: FileIcon,
  attachment_error: FileWarningIcon,
};
type Download = Extract<
  NonNullable<ReturnType<typeof openClawAttachmentDownload>>,
  { kind: "file" }
>;

function FileLabel({ part }: { part: OpenClawMediaPart }) {
  const Icon = mediaIcons[part.type];
  return (
    <>
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 truncate">{part.name}</span>
    </>
  );
}

function FilePreview({
  file,
  part,
  refresh,
  close,
}: {
  file: Download;
  part: OpenClawMediaPart;
  refresh: () => Promise<string | null>;
  close: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="w-[min(94vw,64rem)] max-w-none" showCloseButton={false}>
        <DialogTitle className="sr-only">{file.name}</DialogTitle>
        <div className="flex h-[min(74vh,52rem)] min-h-0 flex-col overflow-hidden rounded-lg">
          <AttachmentFilePreview
            name={file.name}
            mimeType={
              file.mimeType ||
              (part.type === "file" ? "application/octet-stream" : part.type + "/*")
            }
            sizeBytes={part.sizeBytes ?? 0}
            signedSource={{ url: file.url, refresh }}
            onClose={close}
          />
        </div>
      </DialogPopup>
    </Dialog>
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
  const allowed = useAtomValue(
    serverEnvironment.openClawPanelRequest.permissionAtom(target.environmentId, input),
  );
  const base = useEnvironmentHttpBaseUrl(target.environmentId);
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const [state, setState] = useState<"idle" | "loading" | "error" | Download>("idle");
  const resolve = useStableCallback(async () => {
    if (!base || !allowed) return null;
    const result = await request({ environmentId: target.environmentId, input });
    return result._tag === "Success" ? openClawAttachmentDownload(base, result.value, part) : null;
  });
  const refresh = useStableCallback(async () => {
    const file = await resolve();
    return file?.kind === "file" ? file.url : null;
  });
  const open = async () => {
    setState("loading");
    const file = await resolve();
    if (!file) {
      setState("error");
      return;
    }
    if (file.kind === "external") {
      await ensureLocalApi().shell.openExternal(file.url);
      setState("idle");
    } else setState(file);
  };
  return (
    <div className="min-w-0">
      <Button
        variant="outline"
        size="sm"
        title={part.name}
        disabled={!allowed || !base || state === "loading"}
        onClick={() => {
          void open().catch(() => setState("error"));
        }}
      >
        <FileLabel part={part} />
        {state === "loading" && <Spinner />}
      </Button>
      {state === "error" && (
        <div className="text-xs text-destructive">{gt("Could not open preview")}</div>
      )}
      {(!base || !allowed) && (
        <div className="text-xs text-muted-foreground">
          {!base ? gt("Reconnect to this environment and try again.") : gt("Limited permissions")}
        </div>
      )}
      {typeof state === "object" && (
        <FilePreview file={state} part={part} refresh={refresh} close={() => setState("idle")} />
      )}
    </div>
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
  const [failed, setFailed] = useState(false);
  const reference = part.reference;
  if (reference && reference.kind !== "external" && target)
    return <ArtifactAttachment part={part} target={target} reference={reference} />;
  const url = reference?.kind === "external" && openClawExternalAttachmentUrl(reference.url);
  if (url)
    return (
      <div className="min-w-0">
        <Button
          variant="outline"
          size="sm"
          title={part.name}
          onClick={() =>
            void ensureLocalApi()
              .shell.openExternal(url)
              .catch(() => setFailed(true))
          }
        >
          <FileLabel part={part} />
          <ExternalLinkIcon />
        </Button>
        {failed && <div className="text-xs text-destructive">{gt("Could not open preview")}</div>}
      </div>
    );
  return (
    <div className="flex min-w-0 items-center gap-2 py-1 text-sm text-muted-foreground">
      <FileLabel part={part} />
    </div>
  );
}

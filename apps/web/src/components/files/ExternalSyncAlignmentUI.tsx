import { formatAttachmentSize } from "@renaissancemind/client-runtime/state/attachments";
import { formatShortSha256 } from "@renaissancemind/client-runtime/state/external-sync-alignment";
import type { EnvironmentId, SyncedFileUnmappedReason } from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ClockIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  FolderIcon,
  GitBranchIcon,
  HardDriveIcon,
  LockIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogAction,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import {
  cancelExternalSyncOpenAttempt,
  confirmLargeFileVerification,
  confirmLocalCheckoutSelection,
  confirmOpenLocalDespiteState,
  requestManualWaitFromDiverged,
  retryExternalSyncVerification,
  triggerTemporaryCopyFallback,
  useExternalSyncOpenState,
} from "~/externalSync/externalSyncOpenStore";

function formatRelativeTimeLabel(mtimeMs: number, gt: ReturnType<typeof useGT>): string {
  if (!Number.isFinite(mtimeMs) || mtimeMs <= 0) return gt("Unknown");
  const diffSeconds = Math.max(0, Math.round((Date.now() - mtimeMs) / 1000));
  if (diffSeconds < 5) return gt("Just now");
  if (diffSeconds < 60) {
    return gt("{count, plural, one {{count}s ago} other {{count}s ago}}", { count: diffSeconds });
  }
  const diffMinutes = Math.round(diffSeconds / 60);
  if (diffMinutes < 60) {
    return gt("{count, plural, one {{count}m ago} other {{count}m ago}}", { count: diffMinutes });
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) {
    return gt("{count, plural, one {{count}h ago} other {{count}h ago}}", { count: diffHours });
  }
  const diffDays = Math.round(diffHours / 24);
  return gt("{count, plural, one {{count}d ago} other {{count}d ago}}", { count: diffDays });
}

function unmappedReasonDescription(
  reason: SyncedFileUnmappedReason,
  remoteEnvironment: string,
  gt: ReturnType<typeof useGT>,
): string {
  switch (reason) {
    case "worktree":
      return gt(
        "This file is inside a separate Git worktree on {environment}, outside the synced project root. Local opening is disabled to avoid editing the wrong branch.",
        { environment: remoteEnvironment },
      );
    case "outside_root":
    case "tracked_folder":
      return gt(
        "This file is outside the synced project directory on {environment}, so it cannot be mapped to a local synced copy.",
        { environment: remoteEnvironment },
      );
    case "symlink":
      return gt(
        "This file crosses a symbolic link or junction outside the verified sync boundary.",
      );
    case "ambiguous_name":
      return gt(
        "Multiple files match this name on the local filesystem (case or Unicode normalization conflict).",
      );
    case "invalid_segment":
      return gt("This file path contains characters or names that cannot be mapped on this OS.");
    case "storage_unavailable":
      return gt("The synced storage volume or folder is currently unavailable.");
    case "not_file":
      return gt("Only regular files can be verified and opened directly.");
    case "sync_mismatch":
    default:
      return gt(
        "This project is not currently linked to a matching synced directory on this computer.",
      );
  }
}

export function ExternalSyncInlineBanner({
  environmentId,
  filePath,
}: {
  readonly environmentId: EnvironmentId;
  readonly filePath: string | null;
}) {
  const gt = useGT();
  const state = useExternalSyncOpenState();

  if (state.kind === "idle" || filePath === null) return null;
  if (state.request.remoteEnvironmentId !== environmentId || state.request.filePath !== filePath) {
    return null;
  }

  if (state.kind === "aligned_opened") {
    return (
      <div className="shrink-0 border-b border-border/50 bg-muted/10 px-3 py-2">
        <Alert variant="success" size="compact">
          <CheckCircle2Icon aria-hidden />
          <AlertTitle>
            {state.viaSyncWait
              ? gt("External sync arrived. Opened locally.")
              : gt("Verified SHA-256. Opened locally.")}
          </AlertTitle>
          <AlertDescription>
            <span className="truncate font-mono text-2xs">
              {formatShortSha256(state.digest)} · {state.resolvedPath}
            </span>
          </AlertDescription>
          <AlertAction>
            <Button
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt("Dismiss")}
              onClick={cancelExternalSyncOpenAttempt}
            >
              <XIcon />
            </Button>
          </AlertAction>
        </Alert>
      </div>
    );
  }

  if (state.kind === "waiting_sync") {
    return (
      <div className="shrink-0 border-b border-border/50 bg-muted/10 px-3 py-2.5">
        <Alert variant="info" controlAlignment="first-line">
          <Spinner className="mt-0.5 size-4" />
          <AlertTitle>
            {state.missingLocal
              ? gt("Waiting for external sync to write this file locally… ({seconds}s left)", {
                  seconds: state.secondsLeft,
                })
              : gt(
                  "{environment} has a different version. Waiting for external sync… ({seconds}s left)",
                  {
                    environment: state.request.remoteEnvironmentLabel,
                    seconds: state.secondsLeft,
                  },
                )}
          </AlertTitle>
          <AlertDescription>
            {state.directionSource === "mtime_inferred" ? (
              <p className="text-xs text-muted-foreground">
                <T>
                  Remote looks newer by modification time (read-only wait; Bottega will never
                  overwrite your local file).
                </T>
              </p>
            ) : null}
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-foreground">
                    {gt("Remote · {environment}", {
                      environment: state.request.remoteEnvironmentLabel,
                    })}
                  </span>
                  <Badge variant="info" size="sm">
                    <T>Target</T>
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-2xs text-muted-foreground">
                  <span>{formatRelativeTimeLabel(state.remote.mtimeMs, gt)}</span>
                  <span>{formatAttachmentSize(state.remote.sizeBytes)}</span>
                  {state.remote.digest ? (
                    <span>{formatShortSha256(state.remote.digest)}</span>
                  ) : null}
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-foreground">
                    {gt("Local · {environment}", {
                      environment: state.request.localEnvironmentLabel,
                    })}
                  </span>
                  <Badge variant="secondary" size="sm">
                    {state.missingLocal ? gt("Not on disk yet") : gt("Local copy")}
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-2xs text-muted-foreground">
                  <span>
                    {state.local ? formatRelativeTimeLabel(state.local.mtimeMs, gt) : gt("Missing")}
                  </span>
                  <span>{state.local ? formatAttachmentSize(state.local.sizeBytes) : "-"}</span>
                  {state.local?.digest ? (
                    <span>{formatShortSha256(state.local.digest)}</span>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="xs"
                variant="outline"
                onClick={() => void triggerTemporaryCopyFallback()}
              >
                <DownloadIcon />
                <T>Open temporary copy</T>
              </Button>
              {!state.missingLocal && state.localReceipt ? (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  onClick={() => void confirmOpenLocalDespiteState()}
                >
                  <ExternalLinkIcon />
                  {state.directionSource === "mtime_inferred"
                    ? gt("Open local version now")
                    : gt("Open local copy anyway")}
                </Button>
              ) : null}
              <Button size="xs" variant="ghost-muted" onClick={cancelExternalSyncOpenAttempt}>
                <T>Cancel</T>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (state.kind === "sync_timeout") {
    return (
      <div className="shrink-0 border-b border-border/50 bg-muted/10 px-3 py-2.5">
        <Alert variant="warning" controlAlignment="first-line">
          <ClockIcon aria-hidden />
          <AlertTitle>
            {state.missingLocal
              ? gt("Timed out waiting for the file to appear locally")
              : gt("Timed out waiting for external sync to match")}
          </AlertTitle>
          <AlertDescription>
            <span>
              <T>
                Your sync client may be paused, syncing a large queue, or disconnected from storage.
              </T>
            </span>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="xs" variant="default" onClick={retryExternalSyncVerification}>
                <RefreshCwIcon />
                <T>Check again</T>
              </Button>
              <Button
                size="xs"
                variant="outline"
                onClick={() => void triggerTemporaryCopyFallback()}
              >
                <DownloadIcon />
                <T>Open temporary copy</T>
              </Button>
              {!state.missingLocal && state.localReceipt ? (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  onClick={() => void confirmOpenLocalDespiteState()}
                >
                  <T>Open local copy anyway</T>
                </Button>
              ) : null}
              <Button size="xs" variant="ghost-muted" onClick={cancelExternalSyncOpenAttempt}>
                <T>Dismiss</T>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (state.kind === "unmapped_notice") {
    return (
      <div className="shrink-0 border-b border-border/50 bg-muted/10 px-3 py-2.5">
        <Alert variant="default" controlAlignment="first-line">
          <GitBranchIcon aria-hidden />
          <AlertTitle>
            <T>Not mapped to a local synced folder</T>
          </AlertTitle>
          <AlertDescription>
            <span>
              {unmappedReasonDescription(state.reason, state.request.remoteEnvironmentLabel, gt)}
            </span>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {state.request.onFallbackDownload ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    state.request.onFallbackDownload?.();
                    cancelExternalSyncOpenAttempt();
                  }}
                >
                  <DownloadIcon />
                  <T>Download copy</T>
                </Button>
              ) : null}
              {state.request.onFallbackRemoteEditor ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    state.request.onFallbackRemoteEditor?.();
                    cancelExternalSyncOpenAttempt();
                  }}
                >
                  <ExternalLinkIcon />
                  <T>Open via SSH Remote</T>
                </Button>
              ) : null}
              <Button size="xs" variant="ghost-muted" onClick={cancelExternalSyncOpenAttempt}>
                <T>Dismiss</T>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (state.kind === "error_notice") {
    return (
      <div className="shrink-0 border-b border-border/50 bg-muted/10 px-3 py-2.5">
        <Alert variant="error" size="compact">
          <AlertTriangleIcon aria-hidden />
          <AlertTitle>
            <T>Could not verify synced file</T>
          </AlertTitle>
          <AlertDescription>
            <span>{state.message}</span>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="xs" variant="outline" onClick={retryExternalSyncVerification}>
                <RefreshCwIcon />
                <T>Retry</T>
              </Button>
              {state.request.onFallbackDownload ? (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  onClick={() => {
                    state.request.onFallbackDownload?.();
                    cancelExternalSyncOpenAttempt();
                  }}
                >
                  <DownloadIcon />
                  <T>Download copy</T>
                </Button>
              ) : null}
              <Button size="xs" variant="ghost-muted" onClick={cancelExternalSyncOpenAttempt}>
                <T>Dismiss</T>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return null;
}

export function ExternalSyncDialogsHost() {
  const gt = useGT();
  const state = useExternalSyncOpenState();
  const [rememberChoice, setRememberChoice] = useState(true);

  return (
    <>
      {/* 1. Large File (>= 50 MB) Explicit Full SHA-256 Consent Dialog */}
      <Dialog
        open={state.kind === "large_file_consent"}
        onOpenChange={(open) => {
          if (!open) cancelExternalSyncOpenAttempt();
        }}
      >
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <span className="inline-flex items-center gap-2">
                <HardDriveIcon className="size-4 text-info" />
                <T>Verify large file before opening?</T>
              </span>
            </DialogTitle>
            <DialogDescription>
              {state.kind === "large_file_consent" ? (
                <T>
                  This file is{" "}
                  <strong className="font-medium text-foreground">
                    <Var>{formatAttachmentSize(state.sizeBytes)}</Var>
                  </strong>
                  . Automatic local opening requires a full SHA-256 check on both{" "}
                  <Var>{state.request.remoteEnvironmentLabel}</Var> and{" "}
                  <Var>{state.request.localEnvironmentLabel}</Var>, which reads the full file on
                  each side.
                </T>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="ghost" />}>
              <T>Cancel</T>
            </DialogClose>
            {state.kind === "large_file_consent" && state.request.onFallbackDownload ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  state.request.onFallbackDownload?.();
                  cancelExternalSyncOpenAttempt();
                }}
              >
                <DownloadIcon />
                <T>Download instead</T>
              </Button>
            ) : null}
            <DialogAction size="sm" onClick={confirmLargeFileVerification}>
              <T>Verify full SHA-256 & open</T>
            </DialogAction>
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* 2. Diverged / Local-Newer / Unknown-Order Decision Dialog */}
      <Dialog
        open={state.kind === "diverged_dialog"}
        onOpenChange={(open) => {
          if (!open) cancelExternalSyncOpenAttempt();
        }}
      >
        <DialogPopup className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              <span className="inline-flex items-center gap-2">
                <ShieldAlertIcon className="size-5 text-warning" />
                {state.kind === "diverged_dialog" && state.mode === "unknown_order"
                  ? gt("Versions differ (order unknown)")
                  : state.kind === "diverged_dialog" && state.mode === "local_newer"
                    ? gt("Local copy has newer changes")
                    : gt("Local and remote versions diverged")}
              </span>
            </DialogTitle>
            <DialogDescription>
              {state.kind === "diverged_dialog" && state.mode === "unknown_order" ? (
                <T>
                  Bottega has not seen these copies match before, so it cannot tell which side was
                  edited last. Bottega will never overwrite your local file.
                </T>
              ) : (
                <T>
                  To protect unsynced local edits, Bottega will never overwrite your local file.
                  Choose which copy you want to open.
                </T>
              )}
            </DialogDescription>
          </DialogHeader>
          {state.kind === "diverged_dialog" ? (
            <DialogPanel>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-warning/40 bg-warning-surface/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {gt("Local · {environment}", {
                        environment: state.request.localEnvironmentLabel,
                      })}
                    </span>
                    <Badge
                      variant={state.mode === "local_newer" ? "warning" : "secondary"}
                      size="sm"
                    >
                      {state.mode === "local_newer"
                        ? gt("Newer")
                        : state.mode === "diverged"
                          ? gt("Modified")
                          : gt("This computer")}
                    </Badge>
                  </div>
                  <dl className="mt-2.5 space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">
                        <T>Modified</T>
                      </dt>
                      <dd className="font-medium text-foreground">
                        {formatRelativeTimeLabel(state.local.mtimeMs, gt)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">
                        <T>Size</T>
                      </dt>
                      <dd className="font-mono text-foreground">
                        {formatAttachmentSize(state.local.sizeBytes)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      {/* oxlint-disable-next-line bottega/no-untranslated-copy -- SHA-256 is a hash algorithm identifier */}
                      <dt className="text-muted-foreground">SHA-256</dt>
                      <dd className="font-mono text-foreground">
                        {formatShortSha256(state.local.digest)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl border border-border/60 bg-muted/30 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {gt("Remote · {environment}", {
                        environment: state.request.remoteEnvironmentLabel,
                      })}
                    </span>
                    <Badge variant="outline" size="sm">
                      <T>Thread host</T>
                    </Badge>
                  </div>
                  <dl className="mt-2.5 space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">
                        <T>Modified</T>
                      </dt>
                      <dd className="font-medium text-foreground">
                        {formatRelativeTimeLabel(state.remote.mtimeMs, gt)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">
                        <T>Size</T>
                      </dt>
                      <dd className="font-mono text-foreground">
                        {formatAttachmentSize(state.remote.sizeBytes)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      {/* oxlint-disable-next-line bottega/no-untranslated-copy -- SHA-256 is a hash algorithm identifier */}
                      <dt className="text-muted-foreground">SHA-256</dt>
                      <dd className="font-mono text-foreground">
                        {formatShortSha256(state.remote.digest)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            {state.kind === "diverged_dialog" && state.mode === "unknown_order" ? (
              <Button size="sm" variant="outline" onClick={requestManualWaitFromDiverged}>
                <ClockIcon />
                <T>Wait for sync</T>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => void triggerTemporaryCopyFallback()}>
              <DownloadIcon />
              <T>Open remote copy</T>
            </Button>
            {state.kind === "diverged_dialog" && state.request.onFallbackPreview ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  state.request.onFallbackPreview?.();
                  cancelExternalSyncOpenAttempt();
                }}
              >
                <EyeIcon />
                <T>Preview remote</T>
              </Button>
            ) : null}
            <DialogAction size="sm" onClick={() => void confirmOpenLocalDespiteState()}>
              <T>Open local version</T>
            </DialogAction>
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* 3. Remote Office Lock Warning Dialog (always shown when lock detected/unknown) */}
      <Dialog
        open={state.kind === "locked_dialog"}
        onOpenChange={(open) => {
          if (!open) cancelExternalSyncOpenAttempt();
        }}
      >
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <span className="inline-flex items-center gap-2">
                <LockIcon className="size-4 text-warning" />
                {state.kind === "locked_dialog" && state.lockStatus === "detected"
                  ? gt("This document may be open on {environment}", {
                      environment: state.request.remoteEnvironmentLabel,
                    })
                  : gt("Could not verify document lock status")}
              </span>
            </DialogTitle>
            <DialogDescription>
              {state.kind === "locked_dialog" && state.lockStatus === "detected" ? (
                <T>
                  Both copies match, but an Office lock file is present on the remote machine.
                  Editing on two computers at once can create sync conflict copies.
                </T>
              ) : (
                <T>
                  Both copies match, but Bottega could not check whether an Office app currently has
                  this file open on the remote machine.
                </T>
              )}
            </DialogDescription>
          </DialogHeader>
          {state.kind === "locked_dialog" ? (
            <DialogPanel>
              <div className="rounded-lg border border-warning/32 bg-warning-surface/50 px-3 py-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <AlertTriangleIcon className="size-3.5 text-warning" />
                  {state.lockFileName
                    ? gt("Detected lock file: {name}", { name: state.lockFileName })
                    : gt("Lock status unknown")}
                </div>
                <div className="mt-1 font-mono text-2xs text-muted-foreground">
                  {gt("Verified SHA-256: {hash}", { hash: formatShortSha256(state.remote.digest) })}
                </div>
              </div>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="ghost" />}>
              <T>Cancel</T>
            </DialogClose>
            {state.kind === "locked_dialog" && state.request.onFallbackPreview ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  state.request.onFallbackPreview?.();
                  cancelExternalSyncOpenAttempt();
                }}
              >
                <EyeIcon />
                <T>Read-only preview</T>
              </Button>
            ) : null}
            <DialogAction
              size="sm"
              variant="warning-outline"
              onClick={() => void confirmOpenLocalDespiteState()}
            >
              <T>Open locally anyway</T>
            </DialogAction>
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* 4. Multiple Local Checkouts Disambiguation Dialog */}
      <Dialog
        open={state.kind === "select_local_checkout"}
        onOpenChange={(open) => {
          if (!open) cancelExternalSyncOpenAttempt();
        }}
      >
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <T>Choose local synced folder</T>
            </DialogTitle>
            <DialogDescription>
              {state.kind === "select_local_checkout" ? (
                <T>
                  Multiple folders on <Var>{state.request.localEnvironmentLabel}</Var> belong to
                  this sync group. Choose which one to verify and open.
                </T>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          {state.kind === "select_local_checkout" ? (
            <DialogPanel>
              <div className="space-y-2">
                {state.request.localCandidates.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => confirmLocalCheckoutSelection(candidate, rememberChoice)}
                    className="flex w-full items-center gap-2.5 rounded-lg border border-border/60 bg-background px-3 py-2.5 text-left transition-colors hover:bg-accent/50"
                  >
                    <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-foreground">
                        {candidate.title}
                      </div>
                      <div className="truncate font-mono text-2xs text-muted-foreground">
                        {candidate.workspaceRoot}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={rememberChoice}
                  onCheckedChange={(checked) => setRememberChoice(Boolean(checked))}
                />
                <span>
                  <T>Remember this folder for this synced project</T>
                </span>
              </label>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="ghost" />}>
              <T>Cancel</T>
            </DialogClose>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}

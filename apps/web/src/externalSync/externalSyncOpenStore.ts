import {
  classifyFingerprintAlignment,
  formatShortSha256,
  readCommonAlignedDigest,
  rememberCommonAlignedDigest,
  type SyncedFileDigestSnapshot,
} from "@renaissancemind/client-runtime/state/external-sync-alignment";
import {
  EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES,
  type EditorId,
  type EnvironmentId,
  type ExternalSyncGroupId,
  type FilesystemFingerprintResult,
  type ProjectId,
  type SyncedFileUnmappedReason,
  type SyncFileSourceContext,
} from "@renaissancemind/contracts";
import { msg } from "gt-react";
import { useSyncExternalStore } from "react";

import { toastManager } from "~/components/ui/toast";
import { persistClientSettingsUpdate } from "~/hooks/useSettings";
import { m } from "~/i18n/messages";
import type { Project } from "~/types";
import { generateExternalSyncActionId, getExternalSyncBackendBridge } from "./externalSyncBridge";

export interface SyncedOpenRequest {
  readonly remoteEnvironmentId: EnvironmentId;
  readonly remoteEnvironmentLabel: string;
  readonly remoteProject: Project;
  readonly localEnvironmentId: EnvironmentId;
  readonly localEnvironmentLabel: string;
  readonly localCandidates: ReadonlyArray<Project>;
  readonly temporaryCopySupported: boolean;
  readonly sourceContext: SyncFileSourceContext;
  readonly filePath: string;
  readonly displayName: string;
  readonly editor: EditorId;
  readonly reveal?: boolean;
  readonly line?: number;
  readonly column?: number;
  readonly waitTimeoutSeconds: 0 | 10 | 20;
  readonly rememberedLocalProjectId: string | null;
  readonly onFallbackPreview?: () => void;
  readonly onFallbackDownload?: () => void;
  readonly onFallbackRemoteEditor?: () => void;
}

export interface SyncedFileMetadataSummary {
  readonly segments: ReadonlyArray<string>;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly observedAtMs: number;
  readonly digest?: string;
}

export type ExternalSyncOpenState =
  | { readonly kind: "idle" }
  | {
      readonly kind: "select_local_checkout";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
    }
  | {
      readonly kind: "checking";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
    }
  | {
      readonly kind: "large_file_consent";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
      readonly segments: ReadonlyArray<string>;
      readonly sizeBytes: number;
    }
  | {
      readonly kind: "waiting_sync";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
      readonly segments: ReadonlyArray<string>;
      readonly remote: SyncedFileMetadataSummary;
      readonly local: SyncedFileMetadataSummary | null;
      readonly missingLocal: boolean;
      readonly directionSource: "common_digest" | "mtime_inferred" | "user_requested";
      readonly secondsLeft: number;
      readonly localReceipt?: string;
      readonly localDigest?: string;
    }
  | {
      readonly kind: "sync_timeout";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
      readonly segments: ReadonlyArray<string>;
      readonly remote: SyncedFileMetadataSummary;
      readonly local: SyncedFileMetadataSummary | null;
      readonly missingLocal: boolean;
      readonly localReceipt?: string;
      readonly localDigest?: string;
    }
  | {
      readonly kind: "diverged_dialog";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
      readonly mode: "local_newer" | "diverged" | "unknown_order";
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
    }
  | {
      readonly kind: "locked_dialog";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
      readonly lockStatus: "detected" | "unknown";
      readonly lockFileName?: string;
    }
  | {
      readonly kind: "unmapped_notice";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly reason: SyncedFileUnmappedReason;
      readonly detail?: string;
    }
  | {
      readonly kind: "aligned_opened";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly localProject: Project;
      readonly resolvedPath: string;
      readonly digest: string;
      readonly viaSyncWait: boolean;
    }
  | {
      readonly kind: "error_notice";
      readonly attemptId: number;
      readonly request: SyncedOpenRequest;
      readonly message: string;
    };

const POLL_BACKOFF_MS = [500, 1000, 2000] as const;

let currentState: ExternalSyncOpenState = { kind: "idle" };
let nextAttemptId = 1;
let temporaryTransfer: AbortController | undefined;
let activeTimer: ReturnType<typeof setTimeout> | null = null;
let countdownTimer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function clearTimers() {
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function setState(next: ExternalSyncOpenState) {
  currentState = next;
  for (const listener of listeners) {
    listener();
  }
}

function isAttemptActive(attemptId: number): boolean {
  return currentState.kind !== "idle" && currentState.attemptId === attemptId;
}

function subscribeExternalSyncOpenState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getExternalSyncOpenState(): ExternalSyncOpenState {
  return currentState;
}

export function useExternalSyncOpenState(): ExternalSyncOpenState {
  return useSyncExternalStore(
    subscribeExternalSyncOpenState,
    getExternalSyncOpenState,
    getExternalSyncOpenState,
  );
}

export function cancelExternalSyncOpenAttempt(): void {
  temporaryTransfer?.abort();
  temporaryTransfer = undefined;
  clearTimers();
  nextAttemptId += 1;
  setState({ kind: "idle" });
}

export function cancelSyncedOpenForFile(
  environmentId: EnvironmentId | null,
  threadId: string | undefined,
  filePath: string | null,
) {
  if (currentState.kind === "idle") return;
  const { request } = currentState;
  if (
    request.remoteEnvironmentId === environmentId &&
    request.filePath === filePath &&
    (request.sourceContext.kind === "thread" ? request.sourceContext.threadId : undefined) ===
      threadId
  )
    cancelExternalSyncOpenAttempt();
}

export function buildMemberChoiceKey(
  remoteEnvironmentId: EnvironmentId,
  remoteProjectId: ProjectId,
  localEnvironmentId: EnvironmentId,
  syncId: ExternalSyncGroupId,
): string {
  return `${remoteEnvironmentId}\0${remoteProjectId}\0${localEnvironmentId}\0${syncId}`;
}

export function startSyncedFileOpen(request: SyncedOpenRequest): void {
  temporaryTransfer?.abort();
  temporaryTransfer = undefined;
  clearTimers();
  const attemptId = ++nextAttemptId;

  const syncId = request.remoteProject.syncIdentity?.id;
  if (!syncId) {
    setState({
      kind: "unmapped_notice",
      attemptId,
      request,
      reason: "sync_mismatch",
    });
    return;
  }

  if (request.localCandidates.length === 0) {
    setState({
      kind: "unmapped_notice",
      attemptId,
      request,
      reason: "sync_mismatch",
    });
    return;
  }

  if (request.localCandidates.length > 1) {
    const remembered = request.rememberedLocalProjectId
      ? request.localCandidates.find(
          (candidate) => candidate.id === request.rememberedLocalProjectId,
        )
      : undefined;
    if (!remembered) {
      setState({
        kind: "select_local_checkout",
        attemptId,
        request,
      });
      return;
    }
    void runVerificationPass(attemptId, request, remembered, {
      allowLargeFile: false,
      viaSyncWait: false,
    });
    return;
  }

  void runVerificationPass(attemptId, request, request.localCandidates[0]!, {
    allowLargeFile: false,
    viaSyncWait: false,
  });
}

export function confirmLocalCheckoutSelection(
  localProject: Project,
  rememberChoice: boolean,
): void {
  if (currentState.kind !== "select_local_checkout") return;
  const { attemptId, request } = currentState;
  const syncId = request.remoteProject.syncIdentity?.id;
  if (rememberChoice && syncId) {
    const choiceKey = buildMemberChoiceKey(
      request.remoteEnvironmentId,
      request.remoteProject.id,
      request.localEnvironmentId,
      syncId,
    );
    void persistClientSettingsUpdate((current) => ({
      ...current,
      externalSyncMemberChoices: {
        ...current.externalSyncMemberChoices,
        [choiceKey]: localProject.id,
      },
    })).catch(() => undefined);
  }
  void runVerificationPass(attemptId, request, localProject, {
    allowLargeFile: false,
    viaSyncWait: false,
  });
}

export function confirmLargeFileVerification(): void {
  if (currentState.kind !== "large_file_consent") return;
  const { attemptId, request, localProject } = currentState;
  void runVerificationPass(attemptId, request, localProject, {
    allowLargeFile: true,
    viaSyncWait: false,
  });
}

export function retryExternalSyncVerification(): void {
  if (
    currentState.kind !== "sync_timeout" &&
    currentState.kind !== "error_notice" &&
    currentState.kind !== "waiting_sync"
  ) {
    return;
  }
  const request = currentState.request;
  startSyncedFileOpen(request);
}

export function requestManualWaitFromDiverged(): void {
  if (currentState.kind !== "diverged_dialog") return;
  const { attemptId, request, localProject, remote, local } = currentState;
  const timeout = request.waitTimeoutSeconds > 0 ? request.waitTimeoutSeconds : 10;
  enterWaitingSyncLoop({
    attemptId,
    request,
    localProject,
    segments: remote.segments,
    remoteSummary: {
      segments: remote.segments,
      sizeBytes: remote.sizeBytes,
      mtimeMs: remote.mtimeMs,
      observedAtMs: remote.observedAtMs,
      digest: remote.digest,
    },
    localSummary: {
      segments: local.segments,
      sizeBytes: local.sizeBytes,
      mtimeMs: local.mtimeMs,
      observedAtMs: local.observedAtMs,
      digest: local.digest,
    },
    missingLocal: false,
    directionSource: "user_requested",
    timeoutSeconds: timeout,
    lastKnownLocalVersion: local.fileVersion,
    localReceipt: local.receipt,
    localDigest: local.digest,
  });
}

export async function confirmOpenLocalDespiteState(): Promise<void> {
  if (currentState.kind === "locked_dialog") {
    const { attemptId, request, localProject, remote, local } = currentState;
    await launchVerifiedLocalFile(
      attemptId,
      request,
      localProject,
      remote,
      local,
      "aligned",
      false,
    );
    return;
  }
  if (currentState.kind === "diverged_dialog") {
    const { attemptId, request, localProject, remote, local } = currentState;
    await launchVerifiedLocalFile(
      attemptId,
      request,
      localProject,
      remote,
      local,
      "chosen_local",
      false,
    );
    return;
  }
  if (
    (currentState.kind === "waiting_sync" || currentState.kind === "sync_timeout") &&
    !currentState.missingLocal &&
    currentState.localReceipt &&
    currentState.localDigest
  ) {
    const { attemptId, request, localProject, localReceipt, localDigest } = currentState;
    clearTimers();
    await launchExplicitReceipt(
      attemptId,
      request,
      localProject,
      localReceipt,
      localDigest,
      "chosen_local",
    );
  }
}

export async function triggerTemporaryCopyFallback(): Promise<void> {
  if (
    currentState.kind !== "waiting_sync" &&
    currentState.kind !== "sync_timeout" &&
    currentState.kind !== "diverged_dialog" &&
    currentState.kind !== "large_file_consent"
  ) {
    return;
  }
  const { request, localProject, attemptId } = currentState;
  if (!request.temporaryCopySupported) {
    request.onFallbackDownload?.();
    cancelExternalSyncOpenAttempt();
    return;
  }
  const bridge = getExternalSyncBackendBridge();
  const syncId = request.remoteProject.syncIdentity?.id;
  if (!syncId) return;
  clearTimers();
  setState({ kind: "checking", attemptId, request, localProject });
  // Selecting a temporary copy authorizes a complete read of the source, including large files.
  try {
    const source = await bridge.fingerprint(request.remoteEnvironmentId, {
      target: {
        kind: "source",
        projectId: request.remoteProject.id,
        context: request.sourceContext,
        path: request.filePath,
      },
      expectedSyncId: syncId,
      expectedSyncRevision: request.remoteProject.syncRevision ?? 0,
      read: { kind: "sha256", maxBytes: Number.MAX_SAFE_INTEGER },
    });
    if (!isAttemptActive(attemptId)) return;
    if (source.kind !== "sha256") {
      setState({
        kind: "error_notice",
        attemptId,
        request,
        message: m(msg("The source file changed. Try opening again.")),
      });
      return;
    }
    temporaryTransfer = new AbortController();
    const result = await bridge.transferAndOpenTemporaryCopy({
      signal: temporaryTransfer.signal,
      actionId: generateExternalSyncActionId(),
      remoteEnvironmentId: request.remoteEnvironmentId,
      localEnvironmentId: request.localEnvironmentId,
      remoteProjectId: request.remoteProject.id,
      remotePath: source.segments.join("/"),
      workspaceRoot: request.remoteProject.workspaceRoot,
      fileName: source.segments[source.segments.length - 1]!,
      sizeBytes: source.sizeBytes,
      expectedSha256: source.digest,
      editor: request.editor,
    });
    if (!isAttemptActive(attemptId)) return;
    temporaryTransfer = undefined;
    if (result.status === "opened") {
      toastManager.add({
        type: "info",
        title: m(msg("Opened temporary copy")),
        description: m(
          msg("This is a temporary copy from {environment}. Use Save As to keep changes.", {
            environment: request.remoteEnvironmentLabel,
          }),
        ),
      });
      setState({ kind: "idle" });
      return;
    }

    if (request.onFallbackDownload) {
      request.onFallbackDownload();
      setState({ kind: "idle" });
      return;
    }

    toastManager.add({
      type: "error",
      title: m(msg("Could not open temporary copy")),
      description: result.message ?? m(msg("An error occurred.")),
    });
    setState({
      kind: "error_notice",
      attemptId,
      request,
      message: result.message ?? m(msg("Could not open temporary copy")),
    });
  } catch (cause) {
    if (isAttemptActive(attemptId))
      setState({
        kind: "error_notice",
        attemptId,
        request,
        message: cause instanceof Error ? cause.message : String(cause),
      });
  }
}

async function runVerificationPass(
  attemptId: number,
  request: SyncedOpenRequest,
  localProject: Project,
  options: { readonly allowLargeFile: boolean; readonly viaSyncWait: boolean },
): Promise<void> {
  const bridge = getExternalSyncBackendBridge();
  const syncId = request.remoteProject.syncIdentity?.id;
  if (!syncId) return;

  const remoteRevision = request.remoteProject.syncRevision ?? 0;
  const localRevision = localProject.syncRevision ?? 0;
  const maxBytes = options.allowLargeFile
    ? Number.MAX_SAFE_INTEGER
    : EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES;

  setState({
    kind: "checking",
    attemptId,
    request,
    localProject,
  });

  try {
    const remoteStat = await bridge.fingerprint(request.remoteEnvironmentId, {
      target: {
        kind: "source",
        projectId: request.remoteProject.id,
        context: request.sourceContext,
        path: request.filePath,
      },
      expectedSyncId: syncId,
      expectedSyncRevision: remoteRevision,
      read: { kind: "stat" },
    });

    if (!isAttemptActive(attemptId)) return;

    if (remoteStat.kind === "unmapped") {
      setState({
        kind: "unmapped_notice",
        attemptId,
        request,
        reason: remoteStat.reason,
        ...(remoteStat.detail !== undefined ? { detail: remoteStat.detail } : {}),
      });
      return;
    }

    if (remoteStat.kind === "missing") {
      setState({
        kind: "error_notice",
        attemptId,
        request,
        message: m(
          msg("The file is no longer present on {environment}.", {
            environment: request.remoteEnvironmentLabel,
          }),
        ),
      });
      return;
    }

    if (remoteStat.kind === "changed_during_read") {
      setState({
        kind: "error_notice",
        attemptId,
        request,
        message: m(msg("The file changed while checking. Try opening again.")),
      });
      return;
    }

    const segments = remoteStat.segments;
    const remoteSize = remoteStat.sizeBytes;
    if (!options.allowLargeFile && remoteSize >= EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES) {
      setState({
        kind: "large_file_consent",
        attemptId,
        request,
        localProject,
        segments,
        sizeBytes: remoteSize,
      });
      return;
    }

    const localStat = await bridge.fingerprint(request.localEnvironmentId, {
      target: {
        kind: "member",
        projectId: localProject.id,
        segments,
      },
      expectedSyncId: syncId,
      expectedSyncRevision: localRevision,
      read: { kind: "stat" },
    });

    if (!isAttemptActive(attemptId)) return;

    if (localStat.kind === "unmapped") {
      setState({
        kind: "unmapped_notice",
        attemptId,
        request,
        reason: localStat.reason,
        ...(localStat.detail !== undefined ? { detail: localStat.detail } : {}),
      });
      return;
    }

    if (localStat.kind === "missing") {
      const remoteSummary: SyncedFileMetadataSummary = {
        segments,
        sizeBytes: remoteStat.sizeBytes,
        mtimeMs: remoteStat.mtimeMs,
        observedAtMs: remoteStat.observedAtMs,
      };
      if (request.waitTimeoutSeconds === 0) {
        setState({
          kind: "sync_timeout",
          attemptId,
          request,
          localProject,
          segments,
          remote: remoteSummary,
          local: null,
          missingLocal: true,
        });
        return;
      }
      enterWaitingSyncLoop({
        attemptId,
        request,
        localProject,
        segments,
        remoteSummary,
        localSummary: null,
        missingLocal: true,
        directionSource: "common_digest",
        timeoutSeconds: request.waitTimeoutSeconds,
        lastKnownLocalVersion: null,
      });
      return;
    }

    if (
      localStat.kind !== "stat" &&
      localStat.kind !== "sha256" &&
      localStat.kind !== "requires_large_file_consent"
    ) {
      setState({
        kind: "error_notice",
        attemptId,
        request,
        message: m(msg("The local file changed while checking. Try opening again.")),
      });
      return;
    }

    const largestBytes = Math.max(remoteSize, localStat.sizeBytes);
    if (!options.allowLargeFile && largestBytes >= EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES) {
      setState({
        kind: "large_file_consent",
        attemptId,
        request,
        localProject,
        segments,
        sizeBytes: largestBytes,
      });
      return;
    }

    const [remoteHash, localHash] = await Promise.all([
      bridge.fingerprint(request.remoteEnvironmentId, {
        target: {
          kind: "source",
          projectId: request.remoteProject.id,
          context: request.sourceContext,
          path: request.filePath,
        },
        expectedSyncId: syncId,
        expectedSyncRevision: remoteRevision,
        read: { kind: "sha256", maxBytes },
      }),
      bridge.fingerprint(request.localEnvironmentId, {
        target: {
          kind: "member",
          projectId: localProject.id,
          segments,
        },
        expectedSyncId: syncId,
        expectedSyncRevision: localRevision,
        read: { kind: "sha256", maxBytes },
      }),
    ]);

    if (!isAttemptActive(attemptId)) return;

    const remoteSnapshot = toDigestSnapshot(remoteHash);
    const localSnapshot = toDigestSnapshot(localHash);
    if (remoteHash.kind === "requires_large_file_consent") {
      setState({
        kind: "large_file_consent",
        attemptId,
        request,
        localProject,
        segments,
        sizeBytes: remoteHash.sizeBytes,
      });
      return;
    }
    if (localHash.kind === "requires_large_file_consent") {
      setState({
        kind: "large_file_consent",
        attemptId,
        request,
        localProject,
        segments,
        sizeBytes: localHash.sizeBytes,
      });
      return;
    }
    if (!remoteSnapshot || !localSnapshot) {
      setState({
        kind: "error_notice",
        attemptId,
        request,
        message: m(msg("Could not verify both copies of this file. Try again.")),
      });
      return;
    }

    const cacheKeyInput = {
      remoteEnvironmentId: request.remoteEnvironmentId,
      remoteProjectId: request.remoteProject.id,
      remoteSyncRevision: remoteRevision,
      localEnvironmentId: request.localEnvironmentId,
      localProjectId: localProject.id,
      localSyncRevision: localRevision,
      syncId,
      segments,
    };
    const priorCommonDigest = readCommonAlignedDigest(cacheKeyInput);
    const classification = classifyFingerprintAlignment({
      remote: remoteSnapshot,
      local: localSnapshot,
      priorCommonDigest,
    });

    if (classification.kind === "aligned") {
      rememberCommonAlignedDigest(cacheKeyInput, remoteSnapshot.digest);
      await launchVerifiedLocalFile(
        attemptId,
        request,
        localProject,
        remoteSnapshot,
        localSnapshot,
        "aligned",
        options.viaSyncWait,
      );
      return;
    }

    if (classification.kind === "remote_locked") {
      rememberCommonAlignedDigest(cacheKeyInput, remoteSnapshot.digest);
      setState({
        kind: "locked_dialog",
        attemptId,
        request,
        localProject,
        remote: remoteSnapshot,
        local: localSnapshot,
        lockStatus: classification.lockStatus,
        ...(classification.lockFileName !== undefined
          ? { lockFileName: classification.lockFileName }
          : {}),
      });
      return;
    }

    if (classification.kind === "local_stale") {
      const remoteSummary: SyncedFileMetadataSummary = {
        segments: remoteSnapshot.segments,
        sizeBytes: remoteSnapshot.sizeBytes,
        mtimeMs: remoteSnapshot.mtimeMs,
        observedAtMs: remoteSnapshot.observedAtMs,
        digest: remoteSnapshot.digest,
      };
      const localSummary: SyncedFileMetadataSummary = {
        segments: localSnapshot.segments,
        sizeBytes: localSnapshot.sizeBytes,
        mtimeMs: localSnapshot.mtimeMs,
        observedAtMs: localSnapshot.observedAtMs,
        digest: localSnapshot.digest,
      };
      if (request.waitTimeoutSeconds === 0) {
        setState({
          kind: "sync_timeout",
          attemptId,
          request,
          localProject,
          segments,
          remote: remoteSummary,
          local: localSummary,
          missingLocal: false,
          localReceipt: localSnapshot.receipt,
          localDigest: localSnapshot.digest,
        });
        return;
      }
      enterWaitingSyncLoop({
        attemptId,
        request,
        localProject,
        segments,
        remoteSummary,
        localSummary,
        missingLocal: false,
        directionSource: classification.directionSource,
        timeoutSeconds: request.waitTimeoutSeconds,
        lastKnownLocalVersion: localSnapshot.fileVersion,
        localReceipt: localSnapshot.receipt,
        localDigest: localSnapshot.digest,
      });
      return;
    }

    setState({
      kind: "diverged_dialog",
      attemptId,
      request,
      localProject,
      mode:
        classification.kind === "local_newer"
          ? "local_newer"
          : classification.directionSource === "unknown"
            ? "unknown_order"
            : "diverged",
      remote: remoteSnapshot,
      local: localSnapshot,
    });
  } catch (error) {
    if (!isAttemptActive(attemptId)) return;
    setState({
      kind: "error_notice",
      attemptId,
      request,
      message: error instanceof Error ? error.message : m(msg("Could not verify synced file.")),
    });
  }
}

function enterWaitingSyncLoop(input: {
  readonly attemptId: number;
  readonly request: SyncedOpenRequest;
  readonly localProject: Project;
  readonly segments: ReadonlyArray<string>;
  readonly remoteSummary: SyncedFileMetadataSummary;
  readonly localSummary: SyncedFileMetadataSummary | null;
  readonly missingLocal: boolean;
  readonly directionSource: "common_digest" | "mtime_inferred" | "user_requested";
  readonly timeoutSeconds: number;
  readonly lastKnownLocalVersion: string | null;
  readonly localReceipt?: string;
  readonly localDigest?: string;
}): void {
  clearTimers();
  const { attemptId, request, localProject, segments } = input;
  const deadlineMs = Date.now() + input.timeoutSeconds * 1000;
  let lastVersion = input.lastKnownLocalVersion;
  let pollIndex = 0;

  setState({
    kind: "waiting_sync",
    attemptId,
    request,
    localProject,
    segments,
    remote: input.remoteSummary,
    local: input.localSummary,
    missingLocal: input.missingLocal,
    directionSource: input.directionSource,
    secondsLeft: input.timeoutSeconds,
    ...(input.localReceipt !== undefined ? { localReceipt: input.localReceipt } : {}),
    ...(input.localDigest !== undefined ? { localDigest: input.localDigest } : {}),
  });

  countdownTimer = setInterval(() => {
    if (!isAttemptActive(attemptId) || currentState.kind !== "waiting_sync") {
      clearTimers();
      return;
    }
    const remaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
    if (remaining <= 0) {
      clearTimers();
      setState({
        kind: "sync_timeout",
        attemptId,
        request,
        localProject,
        segments,
        remote: currentState.remote,
        local: currentState.local,
        missingLocal: currentState.missingLocal,
        ...(currentState.localReceipt !== undefined
          ? { localReceipt: currentState.localReceipt }
          : {}),
        ...(currentState.localDigest !== undefined
          ? { localDigest: currentState.localDigest }
          : {}),
      });
      return;
    }
    if (remaining !== currentState.secondsLeft) {
      setState({ ...currentState, secondsLeft: remaining });
    }
  }, 1000);

  const scheduleNextPoll = () => {
    const delayMs = POLL_BACKOFF_MS[Math.min(pollIndex, POLL_BACKOFF_MS.length - 1)]!;
    pollIndex += 1;
    activeTimer = setTimeout(() => {
      void pollOnce();
    }, delayMs);
  };

  const pollOnce = async () => {
    if (!isAttemptActive(attemptId) || currentState.kind !== "waiting_sync") {
      clearTimers();
      return;
    }
    if (Date.now() >= deadlineMs) {
      clearTimers();
      setState({
        kind: "sync_timeout",
        attemptId,
        request,
        localProject,
        segments,
        remote: currentState.remote,
        local: currentState.local,
        missingLocal: currentState.missingLocal,
        ...(currentState.localReceipt !== undefined
          ? { localReceipt: currentState.localReceipt }
          : {}),
        ...(currentState.localDigest !== undefined
          ? { localDigest: currentState.localDigest }
          : {}),
      });
      return;
    }

    const syncId = request.remoteProject.syncIdentity?.id;
    if (!syncId) {
      clearTimers();
      return;
    }
    const bridge = getExternalSyncBackendBridge();
    try {
      const localStat = await bridge.fingerprint(request.localEnvironmentId, {
        target: {
          kind: "member",
          projectId: localProject.id,
          segments,
        },
        expectedSyncId: syncId,
        expectedSyncRevision: localProject.syncRevision ?? 0,
        read: { kind: "stat" },
      });
      if (!isAttemptActive(attemptId) || currentState.kind !== "waiting_sync") return;

      if (localStat.kind === "stat" || localStat.kind === "sha256") {
        const appearedOrChanged =
          input.missingLocal || lastVersion === null || localStat.fileVersion !== lastVersion;
        if (appearedOrChanged) {
          lastVersion = localStat.fileVersion;
          clearTimers();
          await runVerificationPass(attemptId, request, localProject, {
            allowLargeFile: true,
            viaSyncWait: true,
          });
          return;
        }
      }
    } catch {
      // Keep waiting until deadline unless cancelled.
    }
    if (isAttemptActive(attemptId) && currentState.kind === "waiting_sync") {
      scheduleNextPoll();
    }
  };

  scheduleNextPoll();
}

async function launchVerifiedLocalFile(
  attemptId: number,
  request: SyncedOpenRequest,
  localProject: Project,
  _remote: SyncedFileDigestSnapshot,
  local: SyncedFileDigestSnapshot,
  intent: "aligned" | "chosen_local",
  viaSyncWait: boolean,
): Promise<void> {
  await launchExplicitReceipt(
    attemptId,
    request,
    localProject,
    local.receipt,
    local.digest,
    intent,
    viaSyncWait,
  );
}

async function launchExplicitReceipt(
  attemptId: number,
  request: SyncedOpenRequest,
  localProject: Project,
  receipt: string,
  expectedDigest: string,
  intent: "aligned" | "chosen_local",
  viaSyncWait = false,
): Promise<void> {
  const bridge = getExternalSyncBackendBridge();
  try {
    const result = await bridge.openSyncedFile(request.localEnvironmentId, {
      actionId: generateExternalSyncActionId(),
      receipt,
      expectedDigest,
      editor: request.editor,
      ...(request.reveal ? { reveal: true } : {}),
      ...(request.line !== undefined ? { line: request.line } : {}),
      ...(request.column !== undefined ? { column: request.column } : {}),
      intent,
    });
    if (!isAttemptActive(attemptId)) return;

    if (result.status === "reverify_required") {
      toastManager.add({
        type: "info",
        title: m(msg("File changed before opening. Re-verifying.")),
        description: result.reason,
      });
      await runVerificationPass(attemptId, request, localProject, {
        allowLargeFile: false,
        viaSyncWait,
      });
      return;
    }

    if (result.status === "unsafe_executable") {
      toastManager.add({
        type: "warning",
        title: m(msg("Executable file blocked from direct launch")),
        description: m(
          msg("Verified copy is at {path}. Reveal it in your file manager instead.", {
            path: result.resolvedPath,
          }),
        ),
      });
      setState({ kind: "idle" });
      return;
    }

    setState({
      kind: "aligned_opened",
      attemptId,
      request,
      localProject,
      resolvedPath: result.resolvedPath,
      digest: expectedDigest,
      viaSyncWait,
    });
    toastManager.add({
      type: "success",
      title: viaSyncWait
        ? m(msg("External sync arrived. Opened locally."))
        : intent === "chosen_local"
          ? m(msg("Opened local copy"))
          : m(
              msg("Verified ({hash}). Opened locally.", {
                hash: formatShortSha256(expectedDigest),
              }),
            ),
      description: result.resolvedPath,
    });
  } catch (error) {
    if (!isAttemptActive(attemptId)) return;
    setState({
      kind: "error_notice",
      attemptId,
      request,
      message: error instanceof Error ? error.message : m(msg("Could not open local file.")),
    });
  }
}

function toDigestSnapshot(result: FilesystemFingerprintResult): SyncedFileDigestSnapshot | null {
  if (result.kind !== "sha256") return null;
  return {
    segments: result.segments,
    sizeBytes: result.sizeBytes,
    mtimeMs: result.mtimeMs,
    observedAtMs: result.observedAtMs,
    fileVersion: result.fileVersion,
    digest: result.digest,
    receipt: result.receipt,
    officeLock: result.officeLock,
  };
}

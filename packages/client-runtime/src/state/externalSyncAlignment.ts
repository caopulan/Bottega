import type {
  EnvironmentId,
  ExternalSyncGroupId,
  OfficeLockInfo,
  ProjectId,
} from "@renaissancemind/contracts";

export interface SyncedFileDigestSnapshot {
  readonly segments: ReadonlyArray<string>;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly observedAtMs: number;
  readonly fileVersion: string;
  readonly digest: string;
  readonly receipt: string;
  readonly officeLock: OfficeLockInfo;
}

export type AlignmentDirectionSource = "common_digest" | "mtime_inferred" | "unknown";

export type FingerprintAlignmentClassification =
  | {
      readonly kind: "aligned";
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
    }
  | {
      readonly kind: "remote_locked";
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
      readonly lockStatus: "detected" | "unknown";
      readonly lockFileName?: string;
    }
  | {
      readonly kind: "local_stale";
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
      readonly directionSource: "common_digest" | "mtime_inferred";
    }
  | {
      readonly kind: "local_newer";
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
      readonly directionSource: "common_digest";
    }
  | {
      readonly kind: "diverged";
      readonly remote: SyncedFileDigestSnapshot;
      readonly local: SyncedFileDigestSnapshot;
      readonly directionSource: "common_digest" | "unknown";
    };

export interface CommonDigestKeyInput {
  readonly remoteEnvironmentId: EnvironmentId;
  readonly remoteProjectId: ProjectId;
  readonly remoteSyncRevision: number;
  readonly localEnvironmentId: EnvironmentId;
  readonly localProjectId: ProjectId;
  readonly localSyncRevision: number;
  readonly syncId: ExternalSyncGroupId;
  readonly segments: ReadonlyArray<string>;
}

const MAX_COMMON_DIGEST_ENTRIES = 256;
const commonDigestCache = new Map<string, string>();

function buildCommonDigestCacheKey(input: CommonDigestKeyInput): string {
  const normalizedPath = input.segments.map((segment) => segment.normalize("NFC")).join("/");
  return [
    input.syncId,
    input.remoteEnvironmentId,
    input.remoteProjectId,
    String(input.remoteSyncRevision),
    input.localEnvironmentId,
    input.localProjectId,
    String(input.localSyncRevision),
    normalizedPath,
  ].join("\0");
}

export function rememberCommonAlignedDigest(input: CommonDigestKeyInput, digest: string): void {
  const key = buildCommonDigestCacheKey(input);
  if (commonDigestCache.has(key)) {
    commonDigestCache.delete(key);
  } else if (commonDigestCache.size >= MAX_COMMON_DIGEST_ENTRIES) {
    const oldest = commonDigestCache.keys().next().value;
    if (oldest !== undefined) commonDigestCache.delete(oldest);
  }
  commonDigestCache.set(key, digest);
}

export function readCommonAlignedDigest(input: CommonDigestKeyInput): string | null {
  return commonDigestCache.get(buildCommonDigestCacheKey(input)) ?? null;
}

export function clearCommonAlignedDigests(): void {
  commonDigestCache.clear();
}

// Common digest attributes changes precisely; first open only infers read-only wait when mtimeA > mtimeB.
export function classifyFingerprintAlignment(input: {
  readonly remote: SyncedFileDigestSnapshot;
  readonly local: SyncedFileDigestSnapshot;
  readonly priorCommonDigest: string | null;
}): FingerprintAlignmentClassification {
  const { remote, local, priorCommonDigest } = input;
  if (remote.digest === local.digest) {
    if (remote.officeLock.status === "detected") {
      return {
        kind: "remote_locked",
        remote,
        local,
        lockStatus: "detected",
        lockFileName: remote.officeLock.lockFileName,
      };
    }
    if (remote.officeLock.status === "unknown") {
      return {
        kind: "remote_locked",
        remote,
        local,
        lockStatus: "unknown",
      };
    }
    return { kind: "aligned", remote, local };
  }

  if (priorCommonDigest !== null) {
    const remoteChanged = remote.digest !== priorCommonDigest;
    const localChanged = local.digest !== priorCommonDigest;
    if (remoteChanged && !localChanged) {
      return { kind: "local_stale", remote, local, directionSource: "common_digest" };
    }
    if (!remoteChanged && localChanged) {
      return { kind: "local_newer", remote, local, directionSource: "common_digest" };
    }
    return { kind: "diverged", remote, local, directionSource: "common_digest" };
  }

  if (
    Number.isFinite(remote.mtimeMs) &&
    Number.isFinite(local.mtimeMs) &&
    remote.mtimeMs > local.mtimeMs
  ) {
    return { kind: "local_stale", remote, local, directionSource: "mtime_inferred" };
  }

  return { kind: "diverged", remote, local, directionSource: "unknown" };
}

export function formatShortSha256(digest: string): string {
  const trimmed = digest.trim();
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
}

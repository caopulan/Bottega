import { EnvironmentId, ExternalSyncGroupId, ProjectId } from "@renaissancemind/contracts";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  classifyFingerprintAlignment,
  clearCommonAlignedDigests,
  formatShortSha256,
  readCommonAlignedDigest,
  rememberCommonAlignedDigest,
  type SyncedFileDigestSnapshot,
} from "./externalSyncAlignment.ts";

function makeSnapshot(overrides: Partial<SyncedFileDigestSnapshot> = {}): SyncedFileDigestSnapshot {
  return {
    segments: ["docs", "report.docx"],
    sizeBytes: 2400,
    mtimeMs: 1_700_000_000_000,
    observedAtMs: 1_700_000_001_000,
    fileVersion: "v1",
    digest: "a".repeat(64),
    receipt: "receipt-1",
    officeLock: { status: "none" },
    ...overrides,
  };
}

describe("externalSyncAlignment", () => {
  afterEach(() => {
    clearCommonAlignedDigests();
  });

  it("classifies matching digests without lock as aligned", () => {
    const result = classifyFingerprintAlignment({
      remote: makeSnapshot({ digest: "a".repeat(64) }),
      local: makeSnapshot({ digest: "a".repeat(64) }),
      priorCommonDigest: null,
    });
    expect(result.kind).toBe("aligned");
  });

  it("classifies matching digests with remote Office lock as remote_locked", () => {
    const result = classifyFingerprintAlignment({
      remote: makeSnapshot({
        digest: "a".repeat(64),
        officeLock: { status: "detected", lockFileName: "~$report.docx" },
      }),
      local: makeSnapshot({ digest: "a".repeat(64) }),
      priorCommonDigest: null,
    });
    expect(result.kind).toBe("remote_locked");
    if (result.kind === "remote_locked") {
      expect(result.lockStatus).toBe("detected");
      expect(result.lockFileName).toBe("~$report.docx");
    }
  });

  it("uses prior common digest to distinguish local_stale, local_newer, and diverged", () => {
    const common = "0".repeat(64);
    const remoteNew = "1".repeat(64);
    const localNew = "2".repeat(64);

    const stale = classifyFingerprintAlignment({
      remote: makeSnapshot({ digest: remoteNew, mtimeMs: 100 }),
      local: makeSnapshot({ digest: common, mtimeMs: 9999 }),
      priorCommonDigest: common,
    });
    expect(stale.kind).toBe("local_stale");
    if (stale.kind === "local_stale") {
      expect(stale.directionSource).toBe("common_digest");
    }

    const newer = classifyFingerprintAlignment({
      remote: makeSnapshot({ digest: common, mtimeMs: 9999 }),
      local: makeSnapshot({ digest: localNew, mtimeMs: 100 }),
      priorCommonDigest: common,
    });
    expect(newer.kind).toBe("local_newer");

    const diverged = classifyFingerprintAlignment({
      remote: makeSnapshot({ digest: remoteNew }),
      local: makeSnapshot({ digest: localNew }),
      priorCommonDigest: common,
    });
    expect(diverged.kind).toBe("diverged");
    if (diverged.kind === "diverged") {
      expect(diverged.directionSource).toBe("common_digest");
    }
  });

  it("on first open with no common digest, enters mtime_inferred wait only when remote mtime is newer", () => {
    const remoteNewer = classifyFingerprintAlignment({
      remote: makeSnapshot({ digest: "1".repeat(64), mtimeMs: 2_000 }),
      local: makeSnapshot({ digest: "2".repeat(64), mtimeMs: 1_000 }),
      priorCommonDigest: null,
    });
    expect(remoteNewer.kind).toBe("local_stale");
    if (remoteNewer.kind === "local_stale") {
      expect(remoteNewer.directionSource).toBe("mtime_inferred");
    }

    const localNewerOrEqual = classifyFingerprintAlignment({
      remote: makeSnapshot({ digest: "1".repeat(64), mtimeMs: 1_000 }),
      local: makeSnapshot({ digest: "2".repeat(64), mtimeMs: 2_000 }),
      priorCommonDigest: null,
    });
    expect(localNewerOrEqual.kind).toBe("diverged");
    if (localNewerOrEqual.kind === "diverged") {
      expect(localNewerOrEqual.directionSource).toBe("unknown");
    }
  });

  it("caches aligned digests keyed by normalized NFC path and revisions", () => {
    const base = {
      remoteEnvironmentId: EnvironmentId.make("env-a"),
      remoteProjectId: ProjectId.make("proj-a"),
      remoteSyncRevision: 2,
      localEnvironmentId: EnvironmentId.make("env-b"),
      localProjectId: ProjectId.make("proj-b"),
      localSyncRevision: 3,
      syncId: ExternalSyncGroupId.make("11111111-1111-4111-8111-111111111111"),
      segments: ["docs", "Cafe\u0301.docx"],
    };
    rememberCommonAlignedDigest(base, "f".repeat(64));
    expect(
      readCommonAlignedDigest({
        ...base,
        segments: ["docs", "Caf\u00e9.docx"],
      }),
    ).toBe("f".repeat(64));
    expect(
      readCommonAlignedDigest({
        ...base,
        remoteSyncRevision: 3,
      }),
    ).toBeNull();
    expect(formatShortSha256("abcdef1234567890")).toBe("abcdef…7890");
  });
});

import * as Schema from "effect/Schema";
import {
  NonBlankString,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { EditorId } from "./editor.ts";
import { ExternalSyncGroupId } from "./project.ts";

export const ExternalSyncDigest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u));
export const EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES = 50_000_000;

export const SyncFileSourceContext = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("thread"),
    threadId: ThreadId,
  }),
  Schema.Struct({
    kind: Schema.Literal("draft"),
    cwd: NonBlankString,
  }),
  Schema.Struct({
    kind: Schema.Literal("project"),
  }),
]);
export type SyncFileSourceContext = typeof SyncFileSourceContext.Type;

export const SyncFileTarget = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("source"),
    projectId: ProjectId,
    context: SyncFileSourceContext,
    path: NonBlankString,
  }),
  Schema.Struct({
    kind: Schema.Literal("member"),
    projectId: ProjectId,
    segments: Schema.Array(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(255)),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  }),
]);
export type SyncFileTarget = typeof SyncFileTarget.Type;

export const SyncFileReadMode = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("stat") }),
  Schema.Struct({
    kind: Schema.Literal("sha256"),
    maxBytes: NonNegativeInt,
  }),
]);
export type SyncFileReadMode = typeof SyncFileReadMode.Type;

export const FilesystemFingerprintInput = Schema.Struct({
  target: SyncFileTarget,
  expectedSyncId: ExternalSyncGroupId,
  expectedSyncRevision: NonNegativeInt,
  read: SyncFileReadMode,
});
export type FilesystemFingerprintInput = typeof FilesystemFingerprintInput.Type;

export const OfficeLockInfo = Schema.Union([
  Schema.Struct({ status: Schema.Literal("none") }),
  Schema.Struct({
    status: Schema.Literal("detected"),
    lockFileName: TrimmedNonEmptyString,
  }),
  Schema.Struct({ status: Schema.Literal("unknown") }),
]);
export type OfficeLockInfo = typeof OfficeLockInfo.Type;

export const SyncedFileUnmappedReason = Schema.Literals([
  "worktree",
  "outside_root",
  "tracked_folder",
  "symlink",
  "ambiguous_name",
  "invalid_segment",
  "sync_mismatch",
  "not_file",
  "storage_unavailable",
]);
export type SyncedFileUnmappedReason = typeof SyncedFileUnmappedReason.Type;

const FingerprintCommonMetadataFields = {
  segments: Schema.Array(NonBlankString),
  sizeBytes: NonNegativeInt,
  mtimeMs: Schema.Number,
  observedAtMs: Schema.Number,
  fileVersion: TrimmedNonEmptyString,
  officeLock: OfficeLockInfo,
};

export const FilesystemFingerprintResult = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("stat"),
    ...FingerprintCommonMetadataFields,
  }),
  Schema.Struct({
    kind: Schema.Literal("sha256"),
    ...FingerprintCommonMetadataFields,
    digest: ExternalSyncDigest,
    receipt: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal("missing"),
    segments: Schema.optional(Schema.Array(NonBlankString)),
  }),
  Schema.Struct({
    kind: Schema.Literal("unmapped"),
    reason: SyncedFileUnmappedReason,
    detail: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    kind: Schema.Literal("changed_during_read"),
  }),
  Schema.Struct({
    kind: Schema.Literal("requires_large_file_consent"),
    sizeBytes: NonNegativeInt,
    segments: Schema.Array(NonBlankString),
    mtimeMs: Schema.Number,
    observedAtMs: Schema.Number,
    officeLock: OfficeLockInfo,
  }),
]);
export type FilesystemFingerprintResult = typeof FilesystemFingerprintResult.Type;

export const SyncedFileOpenIntent = Schema.Literals(["aligned", "chosen_local"]);
export type SyncedFileOpenIntent = typeof SyncedFileOpenIntent.Type;

export const ShellOpenSyncedFileInput = Schema.Struct({
  actionId: TrimmedNonEmptyString,
  receipt: TrimmedNonEmptyString,
  expectedDigest: ExternalSyncDigest,
  editor: EditorId,
  reveal: Schema.optional(Schema.Boolean),
  line: Schema.optional(NonNegativeInt),
  column: Schema.optional(NonNegativeInt),
  intent: SyncedFileOpenIntent,
});
export type ShellOpenSyncedFileInput = typeof ShellOpenSyncedFileInput.Type;

export const ShellOpenSyncedFileResult = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("opened"),
    resolvedPath: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    status: Schema.Literal("reverify_required"),
    reason: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    status: Schema.Literal("unsafe_executable"),
    resolvedPath: TrimmedNonEmptyString,
  }),
]);
export type ShellOpenSyncedFileResult = typeof ShellOpenSyncedFileResult.Type;

export const TEMPORARY_COPY_UPLOAD_PREFIX = "/api/temporary-copies";

export const FilesystemPrepareTemporaryCopyInput = Schema.Struct({
  fileName: NonBlankString.check(Schema.isMaxLength(255)),
  sizeBytes: NonNegativeInt,
  expectedSha256: ExternalSyncDigest,
});
export type FilesystemPrepareTemporaryCopyInput = typeof FilesystemPrepareTemporaryCopyInput.Type;

export const FilesystemPrepareTemporaryCopyResult = Schema.Struct({
  copyId: Schema.String.check(Schema.isUUID()),
});
export type FilesystemPrepareTemporaryCopyResult = typeof FilesystemPrepareTemporaryCopyResult.Type;

export const ShellOpenTemporaryCopyInput = Schema.Struct({
  ...FilesystemPrepareTemporaryCopyResult.fields,
  actionId: TrimmedNonEmptyString,
  editor: EditorId,
});
export type ShellOpenTemporaryCopyInput = typeof ShellOpenTemporaryCopyInput.Type;

export const ShellOpenTemporaryCopyResult = ShellOpenSyncedFileResult;
export type ShellOpenTemporaryCopyResult = typeof ShellOpenTemporaryCopyResult.Type;

export class ExternalSyncError extends Schema.TaggedError<ExternalSyncError>()(
  "ExternalSyncError",
  {
    message: Schema.String,
  },
) {}

export const ProjectsSyncMarkerInput = Schema.Struct({
  projectId: ProjectId,
  action: Schema.Literals(["refresh", "create"]),
  expectedRevision: NonNegativeInt,
  id: Schema.optional(ExternalSyncGroupId),
});
export type ProjectsSyncMarkerInput = typeof ProjectsSyncMarkerInput.Type;

export const ProjectsSyncMarkerResult = Schema.Struct({
  syncRevision: NonNegativeInt,
  markerId: Schema.NullOr(ExternalSyncGroupId),
  status: Schema.Literals(["synced", "created", "missing", "conflict", "invalid"]),
  conflictMarkerId: Schema.optional(ExternalSyncGroupId),
});
export type ProjectsSyncMarkerResult = typeof ProjectsSyncMarkerResult.Type;

const FILESYSTEM_BROWSE_PATH_MAX_LENGTH = 4096;
export const FILESYSTEM_METADATA_PATH_MAX_LENGTH = 4096;

export const FILESYSTEM_METADATA_BATCH_LIMIT = 64;

export const FilesystemGetMetadataInput = Schema.Struct({
  // Absolute host paths, including ~/; clients must anchor relative paths.
  paths: Schema.Array(
    NonBlankString.check(Schema.isMaxLength(FILESYSTEM_METADATA_PATH_MAX_LENGTH)),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(FILESYSTEM_METADATA_BATCH_LIMIT)),
});
export type FilesystemGetMetadataInput = typeof FilesystemGetMetadataInput.Type;

export const FilesystemEntryMetadata = Schema.Struct({
  kind: Schema.Literals(["file", "directory", "other"]),
  byteLength: Schema.optionalKey(NonNegativeInt),
  mimeType: Schema.optionalKey(TrimmedNonEmptyString),
});
export type FilesystemEntryMetadata = typeof FilesystemEntryMetadata.Type;

// Entries follow request order; null means missing, unreadable, or unsupported.
export const FilesystemGetMetadataResult = Schema.Struct({
  entries: Schema.Array(Schema.NullOr(FilesystemEntryMetadata)),
});
export type FilesystemGetMetadataResult = typeof FilesystemGetMetadataResult.Type;

export const FilesystemBrowseInput = Schema.Struct({
  partialPath: TrimmedNonEmptyString.check(Schema.isMaxLength(FILESYSTEM_BROWSE_PATH_MAX_LENGTH)),
  cwd: Schema.optional(NonBlankString.check(Schema.isMaxLength(FILESYSTEM_BROWSE_PATH_MAX_LENGTH))),
});
export type FilesystemBrowseInput = typeof FilesystemBrowseInput.Type;

export const FilesystemBrowseEntry = Schema.Struct({
  name: TrimmedNonEmptyString,
  fullPath: TrimmedNonEmptyString,
});
export type FilesystemBrowseEntry = typeof FilesystemBrowseEntry.Type;

export const FilesystemBrowseResult = Schema.Struct({
  parentPath: NonBlankString,
  entries: Schema.Array(FilesystemBrowseEntry),
});
export type FilesystemBrowseResult = typeof FilesystemBrowseResult.Type;

export const FilesystemBrowseFailure = Schema.Literals([
  "windows_path_unsupported",
  "current_project_required",
  "read_directory_failed",
]);
export type FilesystemBrowseFailure = typeof FilesystemBrowseFailure.Type;

function decodedFilesystemBrowseErrorMessage(props: object): string | undefined {
  if (!("message" in props)) return undefined;
  return typeof props.message === "string" ? props.message : undefined;
}

export class FilesystemBrowseError extends Schema.TaggedError<FilesystemBrowseError>()(
  "FilesystemBrowseError",
  {
    partialPath: Schema.optional(TrimmedNonEmptyString),
    cwd: Schema.optional(NonBlankString),
    failure: Schema.optional(FilesystemBrowseFailure),
    parentPath: Schema.optional(NonBlankString),
    platform: Schema.optional(TrimmedNonEmptyString),
    /** Set when the directory does not exist; older clients ignore it. */
    pathMissing: Schema.optional(Schema.Boolean),
    message: TrimmedNonEmptyString,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  // @effect-diagnostics-next-line overriddenSchemaConstructor:off
  constructor(props: {
    readonly partialPath: string;
    readonly cwd?: string | undefined;
    readonly failure: FilesystemBrowseFailure;
    readonly parentPath?: string;
    readonly platform?: string;
    readonly pathMissing?: boolean;
    readonly cause?: unknown;
  }) {
    const cwd = props.cwd === undefined ? "" : ` from '${props.cwd}'`;
    super({
      ...props,
      message:
        decodedFilesystemBrowseErrorMessage(props) ??
        `Failed to browse filesystem path '${props.partialPath}'${cwd}.`,
    } as any);
  }
}

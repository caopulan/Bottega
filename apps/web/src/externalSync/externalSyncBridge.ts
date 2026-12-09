import type {
  EditorId,
  EnvironmentId,
  ExternalSyncGroupId,
  ExternalSyncRulesMutation,
  ExternalSyncRulesSettings,
  FilesystemFingerprintInput,
  FilesystemFingerprintResult,
  ProjectExternalSyncChange,
  ProjectId,
  ProjectsSyncMarkerInput,
  ProjectsSyncMarkerResult,
  ShellOpenSyncedFileInput,
  ShellOpenSyncedFileResult,
} from "@renaissancemind/contracts";
import { randomUUID } from "~/lib/utils";

export interface TemporaryCopyTransferInput {
  readonly signal?: AbortSignal;
  readonly actionId: string;
  readonly remoteEnvironmentId: EnvironmentId;
  readonly localEnvironmentId: EnvironmentId;
  readonly remoteProjectId: ProjectId;
  readonly remotePath: string;
  readonly workspaceRoot: string;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly expectedSha256: string;
  readonly editor: EditorId;
}

export interface TemporaryCopyTransferResult {
  readonly status: "opened" | "downloaded" | "failed";
  readonly message?: string;
}

export interface ExternalSyncBackendBridge {
  readonly fingerprint: (
    environmentId: EnvironmentId,
    input: FilesystemFingerprintInput,
  ) => Promise<FilesystemFingerprintResult>;

  readonly openSyncedFile: (
    environmentId: EnvironmentId,
    input: ShellOpenSyncedFileInput,
  ) => Promise<ShellOpenSyncedFileResult>;

  readonly transferAndOpenTemporaryCopy: (
    input: TemporaryCopyTransferInput,
  ) => Promise<TemporaryCopyTransferResult>;

  readonly listExternalSyncRules: (
    environmentId: EnvironmentId,
  ) => Promise<ExternalSyncRulesSettings>;

  readonly updateExternalSyncRules: (
    environmentId: EnvironmentId,
    mutation: ExternalSyncRulesMutation,
  ) => Promise<ExternalSyncRulesSettings>;

  readonly syncMarker: (
    environmentId: EnvironmentId,
    input: ProjectsSyncMarkerInput,
  ) => Promise<ProjectsSyncMarkerResult>;

  readonly updateProjectSyncPolicy: (input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly change: ProjectExternalSyncChange;
  }) => Promise<void>;
}

const NOT_IMPLEMENTED_MESSAGE =
  "External file sync server support is not yet available on this environment.";

const defaultBridge: ExternalSyncBackendBridge = {
  fingerprint: async () => {
    throw new Error(NOT_IMPLEMENTED_MESSAGE);
  },
  openSyncedFile: async () => {
    throw new Error(NOT_IMPLEMENTED_MESSAGE);
  },
  transferAndOpenTemporaryCopy: async () => ({
    status: "failed",
    message: NOT_IMPLEMENTED_MESSAGE,
  }),
  listExternalSyncRules: async () => ({
    revision: 0,
    markersEnabled: false,
    roots: {},
  }),
  updateExternalSyncRules: async () => {
    throw new Error(NOT_IMPLEMENTED_MESSAGE);
  },
  syncMarker: async () => {
    throw new Error(NOT_IMPLEMENTED_MESSAGE);
  },
  updateProjectSyncPolicy: async () => {
    throw new Error(NOT_IMPLEMENTED_MESSAGE);
  },
};

let activeBridge: ExternalSyncBackendBridge = defaultBridge;

export function registerExternalSyncBackendBridge(bridge: ExternalSyncBackendBridge): void {
  activeBridge = bridge;
}

export function getExternalSyncBackendBridge(): ExternalSyncBackendBridge {
  return activeBridge;
}

export function generateExternalSyncGroupId(): ExternalSyncGroupId {
  return randomUUID().toLowerCase() as ExternalSyncGroupId;
}

export function generateExternalSyncActionId(): string {
  return randomUUID();
}

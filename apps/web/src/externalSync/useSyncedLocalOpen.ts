import {
  resolveCheckoutEffectiveGroupingMode,
  selectProjectGroupingSettings,
} from "@renaissancemind/client-runtime/state/project-grouping";
import type {
  EditorId,
  EnvironmentId,
  ProjectId,
  SyncFileSourceContext,
} from "@renaissancemind/contracts";
import { useAtomValue } from "@effect/atom-react";

import { useClientSettings } from "~/hooks/useSettings";
import { externalSyncFilePermissions } from "~/rpc/externalSync";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import type { Project } from "~/types";
import {
  buildMemberChoiceKey,
  startSyncedFileOpen,
  useExternalSyncOpenState,
} from "./externalSyncOpenStore";
import { useTrustedLocalHostState } from "./localHostEnvironment";

export interface SyncedLocalOpenTarget {
  readonly remoteEnvironmentId: EnvironmentId;
  readonly remoteEnvironmentLabel: string;
  readonly remoteProject: Project;
  readonly localEnvironmentId: EnvironmentId;
  readonly localEnvironmentLabel: string;
  readonly localCandidates: ReadonlyArray<Project>;
  readonly localAvailableEditors: ReadonlyArray<EditorId>;
  readonly serverSupported: boolean;
  readonly temporaryCopySupported: boolean;
}

export function useSyncedLocalOpenTarget(input: {
  readonly environmentId: EnvironmentId | null;
  readonly projectId?: ProjectId | null;
  readonly workspaceRoot?: string | null;
}): SyncedLocalOpenTarget | null {
  const enabled = useClientSettings((settings) => settings.externalSyncLocalOpenEnabled);
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const trustedLocal = useTrustedLocalHostState();
  const projects = useProjects();
  const { environments } = useEnvironments();

  const localEnvironmentId = trustedLocal.localEnvironmentId;
  const canReadSource = useAtomValue(externalSyncFilePermissions.fingerprint(input.environmentId));
  const canOpenMember = useAtomValue(
    externalSyncFilePermissions.openSyncedFile(localEnvironmentId),
  );
  const canPrepareCopy = useAtomValue(
    externalSyncFilePermissions.prepareTemporaryCopy(localEnvironmentId),
  );
  const remoteConfig = useAtomValue(serverEnvironment.configValueAtom(input.environmentId));
  const localConfig = useAtomValue(serverEnvironment.configValueAtom(localEnvironmentId));

  if (!enabled || input.environmentId === null || localEnvironmentId === null) {
    return null;
  }
  if (input.environmentId === localEnvironmentId) {
    return null;
  }

  const remoteProject =
    (input.projectId
      ? projects.find(
          (project) =>
            project.environmentId === input.environmentId && project.id === input.projectId,
        )
      : undefined) ??
    (input.workspaceRoot
      ? projects.find(
          (project) =>
            project.environmentId === input.environmentId &&
            project.workspaceRoot === input.workspaceRoot,
        )
      : undefined) ??
    null;

  if (!remoteProject || remoteProject.isScratch || !remoteProject.syncIdentity?.id) {
    return null;
  }

  const remoteMode = resolveCheckoutEffectiveGroupingMode(remoteProject, groupingSettings);
  if (
    (remoteMode === "inherit" && groupingSettings.sidebarProjectGroupingMode === "separate") ||
    remoteMode === "separate" ||
    remoteMode === "repository" ||
    remoteMode === "repository_path"
  ) {
    return null;
  }

  const syncId = remoteProject.syncIdentity.id;
  const localCandidates = projects.filter((project) => {
    if (project.environmentId !== localEnvironmentId) return false;
    if (project.archivedAt != null || project.isScratch) return false;
    if (project.syncIdentity?.id !== syncId) return false;
    const localMode = resolveCheckoutEffectiveGroupingMode(project, groupingSettings);
    return (
      !(localMode === "inherit" && groupingSettings.sidebarProjectGroupingMode === "separate") &&
      localMode !== "separate" &&
      localMode !== "repository" &&
      localMode !== "repository_path"
    );
  });

  if (localCandidates.length === 0) {
    return null;
  }

  const remoteEnvLabel =
    environments.find((env) => env.environmentId === input.environmentId)?.label ??
    input.environmentId;
  const localEnvLabel =
    environments.find((env) => env.environmentId === localEnvironmentId)?.label ??
    localEnvironmentId;

  const serverSupported =
    canReadSource &&
    canOpenMember &&
    remoteConfig?.environment.capabilities.fileFingerprintV1 === true &&
    localConfig?.environment.capabilities.fileFingerprintV1 === true &&
    localConfig?.environment.capabilities.verifiedLocalOpenV1 === true;

  return {
    remoteEnvironmentId: input.environmentId,
    remoteEnvironmentLabel: remoteEnvLabel,
    remoteProject,
    localEnvironmentId,
    localEnvironmentLabel: localEnvLabel,
    localCandidates,
    localAvailableEditors: localConfig?.availableEditors ?? ["file-manager"],
    serverSupported,
    temporaryCopySupported:
      canPrepareCopy && localConfig?.environment.capabilities.temporaryFileCopyV1 === true,
  };
}

export function useSyncedLocalOpenAction(target: SyncedLocalOpenTarget | null) {
  const waitTimeoutSeconds = useClientSettings(
    (settings) => settings.externalSyncWaitTimeoutSeconds,
  );
  const memberChoices = useClientSettings((settings) => settings.externalSyncMemberChoices);
  const openState = useExternalSyncOpenState();

  const isCheckingForPath = (filePath: string) =>
    openState.kind === "checking" &&
    target !== null &&
    openState.request.remoteEnvironmentId === target.remoteEnvironmentId &&
    openState.request.filePath === filePath;

  const openSynced = (input: {
    readonly sourceContext: SyncFileSourceContext;
    readonly filePath: string;
    readonly displayName: string;
    readonly editor?: EditorId;
    readonly reveal?: boolean;
    readonly line?: number;
    readonly column?: number;
    readonly onFallbackPreview?: () => void;
    readonly onFallbackDownload?: () => void;
    readonly onFallbackRemoteEditor?: () => void;
  }) => {
    if (!target || !target.remoteProject.syncIdentity?.id) return false;
    const choiceKey = buildMemberChoiceKey(
      target.remoteEnvironmentId,
      target.remoteProject.id,
      target.localEnvironmentId,
      target.remoteProject.syncIdentity.id,
    );
    startSyncedFileOpen({
      remoteEnvironmentId: target.remoteEnvironmentId,
      remoteEnvironmentLabel: target.remoteEnvironmentLabel,
      remoteProject: target.remoteProject,
      localEnvironmentId: target.localEnvironmentId,
      localEnvironmentLabel: target.localEnvironmentLabel,
      localCandidates: target.localCandidates,
      temporaryCopySupported: target.temporaryCopySupported,
      sourceContext: input.sourceContext,
      filePath: input.filePath,
      displayName: input.displayName,
      editor: input.editor ?? "file-manager",
      ...(input.reveal ? { reveal: true } : {}),
      ...(input.line !== undefined ? { line: input.line } : {}),
      ...(input.column !== undefined ? { column: input.column } : {}),
      waitTimeoutSeconds,
      rememberedLocalProjectId: memberChoices[choiceKey] ?? null,
      ...(input.onFallbackPreview ? { onFallbackPreview: input.onFallbackPreview } : {}),
      ...(input.onFallbackDownload ? { onFallbackDownload: input.onFallbackDownload } : {}),
      ...(input.onFallbackRemoteEditor
        ? { onFallbackRemoteEditor: input.onFallbackRemoteEditor }
        : {}),
    });
    return true;
  };

  return {
    target,
    openSynced,
    isCheckingForPath,
  };
}

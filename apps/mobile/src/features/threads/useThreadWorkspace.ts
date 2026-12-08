import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@renaissancemind/client-runtime/environment";
import type { EnvironmentThreadShell } from "@renaissancemind/client-runtime/state/shell";
import {
  missingWorkspacePath,
  WORKSPACE_MISSING_ERROR_CODE,
  type EnvironmentId,
} from "@renaissancemind/contracts";

import { useProject } from "../../state/entities";
import { filesystemEnvironment } from "../../state/filesystem";
import { useEnvironmentQuery } from "../../state/query";
import { threadRowPermissionsAtom } from "../../state/thread-row-permissions-atom";

export function useCanMoveThreadWorkspace(environmentId: EnvironmentId | null) {
  return useAtomValue(
    threadRowPermissionsAtom,
    (permissions) =>
      environmentId !== null && permissions.get(environmentId)?.canMoveWorkspace === true,
  );
}

export function useMissingWorkspace(thread: EnvironmentThreadShell | null | undefined) {
  const project = useProject(
    thread ? scopeProjectRef(thread.environmentId, thread.projectId) : null,
  );
  const cwd = thread?.worktreePath ?? project?.workspaceRoot;
  const missingPath =
    missingWorkspacePath(thread?.runtime?.lastError) ??
    (thread?.runtime?.lastErrorCode === WORKSPACE_MISSING_ERROR_CODE ? cwd : undefined);
  const recovery = useEnvironmentQuery(
    thread && cwd && missingPath === cwd
      ? filesystemEnvironment.workspaceRecovery({
          environmentId: thread.environmentId,
          input: {
            path: cwd,
            failureKey: thread.runtime?.lastErrorSource ?? thread.latestRun?.runId ?? thread.id,
          },
        })
      : null,
  );
  if (
    !thread ||
    !cwd ||
    missingPath !== cwd ||
    // A failed check, such as on a connection without filesystem read, must not block sending.
    recovery.error !== null ||
    recovery.data?.entries[0]?.kind === "directory"
  )
    return null;
  return {
    path: cwd,
    changeProject: thread.worktreePath === null && project?.isScratch !== true,
    checking: recovery.isPending,
    check: recovery.refresh,
  };
}

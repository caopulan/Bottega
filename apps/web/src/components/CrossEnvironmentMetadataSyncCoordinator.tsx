import { useAtomValue } from "@effect/atom-react";
import {
  planCrossEnvironmentMetadataSync,
  selectProjectGroupingSettings,
} from "@renaissancemind/client-runtime/state/project-grouping";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  withEnvironmentAvatar,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useRef } from "react";

import { persistClientSettingsUpdate, useClientSettings } from "../hooks/useSettings";
import { useProjects } from "../state/entities";
import { useConnectedEnvironmentIds } from "../state/environments";
import { projectEnvironment } from "../state/projects";
import { environmentServerConfigsAtom, serverEnvironment } from "../state/server";
import { useEnvironmentsWithScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";

export function CrossEnvironmentMetadataSyncCoordinator() {
  const projects = useProjects();
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const localEnvironmentAvatars = useClientSettings((settings) => settings.environmentAvatars);
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const connectedEnvironmentIdSet = new Set(connectedEnvironmentIds);
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const scopeTargets = connectedEnvironmentIds.map((environmentId) => ({ environmentId }));
  const operableEnvironments = useEnvironmentsWithScope(
    scopeTargets,
    AuthOrchestrationOperateScope,
  );
  const settingsWritableEnvironments = useEnvironmentsWithScope(
    scopeTargets,
    AuthSettingsWriteScope,
  );
  const updateProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });
  const updateServerSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });
  const attemptedKeysRef = useRef(new Set<string>());

  const plan = planCrossEnvironmentMetadataSync({
    projects,
    groupingSettings,
    connectedEnvironmentIds: connectedEnvironmentIdSet,
    serverConfigs,
    canOperateEnvironment: (environmentId) => operableEnvironments.has(environmentId),
    canWriteSettingsEnvironment: (environmentId) => settingsWritableEnvironments.has(environmentId),
    localEnvironmentAvatars,
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- backfills missing cross-environment project and device visual metadata onto connected servers
  useEffect(() => {
    const clearLocalAvatars = (environmentIds: ReadonlyArray<EnvironmentId>) => {
      if (environmentIds.length === 0) return;
      void persistClientSettingsUpdate((settings) => {
        let nextAvatars = settings.environmentAvatars;
        let changed = false;
        for (const environmentId of environmentIds) {
          if (!Object.hasOwn(nextAvatars, environmentId)) continue;
          nextAvatars = withEnvironmentAvatar(nextAvatars, environmentId, null);
          changed = true;
        }
        return changed ? { ...settings, environmentAvatars: nextAvatars } : settings;
      });
    };

    if (plan.avatarLocalCleanupIds.length > 0) {
      clearLocalAvatars(plan.avatarLocalCleanupIds);
    }

    for (const item of plan.projectBackfills) {
      if (attemptedKeysRef.current.has(item.key)) continue;
      attemptedKeysRef.current.add(item.key);
      void updateProject({
        environmentId: item.environmentId,
        input: {
          projectId: item.projectId,
          ...(item.projectIcon === undefined ? {} : { projectIcon: item.projectIcon }),
          ...(item.customGroup === undefined ? {} : { customGroup: item.customGroup }),
        },
      });
    }

    for (const item of plan.avatarBackfills) {
      if (attemptedKeysRef.current.has(item.key)) continue;
      attemptedKeysRef.current.add(item.key);
      void updateServerSettings({
        environmentId: item.environmentId,
        input: { patch: { environmentAvatar: item.environmentAvatar } },
      }).then((result) => {
        if (AsyncResult.isSuccess(result)) {
          clearLocalAvatars([item.environmentId]);
        }
      });
    }
  }, [plan, updateProject, updateServerSettings]);

  return null;
}

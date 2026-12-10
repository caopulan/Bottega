import { useAtomValue } from "@effect/atom-react";
import { planCrossEnvironmentMetadataSync } from "@renaissancemind/client-runtime/state/project-grouping";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  withEnvironmentAvatar,
  type EnvironmentAvatars,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useMemo, useRef } from "react";

import { useProjects } from "../../state/entities";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { useMobileProjectGroupingSettings } from "../../state/project-grouping";
import { projectEnvironment } from "../../state/projects";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { useEnvironmentsWithScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

const EMPTY_AVATARS: EnvironmentAvatars = {};

export function CrossEnvironmentMetadataSyncCoordinator() {
  const projects = useProjects();
  const groupingSettings = useMobileProjectGroupingSettings();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const localEnvironmentAvatars = AsyncResult.isSuccess(preferences)
    ? (preferences.value.environmentAvatars ?? EMPTY_AVATARS)
    : EMPTY_AVATARS;
  const connectedEnvironmentIds = useAtomValue(connectedEnvironmentIdsAtom);
  const connectedEnvironmentIdSet = useMemo(
    () => new Set(connectedEnvironmentIds),
    [connectedEnvironmentIds],
  );
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const scopeTargets = useMemo(
    () => connectedEnvironmentIds.map((environmentId) => ({ environmentId })),
    [connectedEnvironmentIds],
  );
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
  const savePreferences = useAtomCommand(saveMobilePreferences, { reportFailure: false });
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
      void savePreferences({
        transform: (settings) => {
          let nextAvatars = settings.environmentAvatars ?? EMPTY_AVATARS;
          let changed = false;
          for (const environmentId of environmentIds) {
            if (!Object.hasOwn(nextAvatars, environmentId)) continue;
            nextAvatars = withEnvironmentAvatar(nextAvatars, environmentId, null);
            changed = true;
          }
          return changed ? { environmentAvatars: nextAvatars } : {};
        },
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
  }, [plan, savePreferences, updateProject, updateServerSettings]);

  return null;
}

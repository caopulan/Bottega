import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useMemo, useState } from "react";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { nextSidebarHistoryLimit } from "@renaissancemind/client-runtime/state/sidebar-presentation";

export function useHomeProjectFolderPreferences() {
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const collapsedProjectGroups = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.collapsedProjectGroups
    : undefined;
  const collapsedProjectKeys = useMemo(
    () => new Set(collapsedProjectGroups ?? []),
    [collapsedProjectGroups],
  );

  const toggleProjectFolder = (projectKey: string) => {
    if (!AsyncResult.isSuccess(preferencesResult)) return;
    void savePreferences({
      transform: (current) => {
        const next = new Set(current.collapsedProjectGroups ?? []);
        if (next.has(projectKey)) next.delete(projectKey);
        else next.add(projectKey);
        return { collapsedProjectGroups: [...next] };
      },
    });
  };

  const [historyLimits, setHistoryLimits] = useState<ReadonlyMap<string, number>>(() => new Map());
  const showMoreProjectThreads = (projectKey: string) =>
    setHistoryLimits((current) => {
      const next = new Map(current);
      next.set(projectKey, nextSidebarHistoryLimit(current.get(projectKey)));
      return next;
    });
  const collapseProjectHistory = (projectKey: string) =>
    setHistoryLimits((current) => {
      const next = new Map(current);
      next.delete(projectKey);
      return next;
    });
  return {
    collapsedProjectKeys,
    toggleProjectFolder,
    historyLimits,
    showMoreProjectThreads,
    collapseProjectHistory,
  } as const;
}

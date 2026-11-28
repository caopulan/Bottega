import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useMemo } from "react";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";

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

  return { collapsedProjectKeys, toggleProjectFolder } as const;
}

import { create } from "zustand";

interface ProjectSelectionStore {
  readonly selectedProjectKeys: ReadonlySet<string>;
  readonly anchorProjectKey: string | null;
  toggleProject: (projectKey: string) => void;
  rangeSelectTo: (projectKey: string, orderedProjectKeys: readonly string[]) => void;
  clearSelection: () => void;
}

const EMPTY_SET = new Set<string>();

export const useProjectSelectionStore = create<ProjectSelectionStore>((set, get) => ({
  selectedProjectKeys: EMPTY_SET,
  anchorProjectKey: null,
  toggleProject: (projectKey) => {
    set((state) => {
      const next = new Set(state.selectedProjectKeys);
      if (next.has(projectKey)) next.delete(projectKey);
      else next.add(projectKey);
      return {
        selectedProjectKeys: next,
        anchorProjectKey: next.has(projectKey) ? projectKey : state.anchorProjectKey,
      };
    });
  },
  rangeSelectTo: (projectKey, orderedProjectKeys) => {
    set((state) => {
      const anchor = state.anchorProjectKey;
      const anchorIndex = anchor === null ? -1 : orderedProjectKeys.indexOf(anchor);
      const targetIndex = orderedProjectKeys.indexOf(projectKey);
      if (anchorIndex === -1 || targetIndex === -1) {
        const next = new Set(state.selectedProjectKeys);
        next.add(projectKey);
        return { selectedProjectKeys: next, anchorProjectKey: projectKey };
      }
      const next = new Set(state.selectedProjectKeys);
      const start = Math.min(anchorIndex, targetIndex);
      const end = Math.max(anchorIndex, targetIndex);
      for (let index = start; index <= end; index += 1) {
        const key = orderedProjectKeys[index];
        if (key !== undefined) next.add(key);
      }
      return { selectedProjectKeys: next, anchorProjectKey: anchor };
    });
  },
  clearSelection: () => {
    if (get().selectedProjectKeys.size === 0 && get().anchorProjectKey === null) return;
    set({ selectedProjectKeys: EMPTY_SET, anchorProjectKey: null });
  },
}));

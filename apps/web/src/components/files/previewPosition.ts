import { createContext } from "react";

/** Names the open workspace file per environment and thread, so viewers outlive remounts. */
export const PreviewPositionKey = createContext<string | null>(null);

export function previewPositionKey(
  ...parts: readonly [environmentId: string, threadId: string, cwd: string, path: string]
): string {
  return JSON.stringify(parts);
}

const STORAGE_PREFIX = "bottega.filePreviewPosition:";

function readStored<T>(key: string): T | undefined {
  try {
    if (typeof localStorage === "undefined") return undefined;
    const value = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return value === null ? undefined : (JSON.parse(value) as T);
  } catch {
    return undefined;
  }
}

/** Reading positions outlive the preview, which unmounts when the file or thread changes. */
export function createPositionMemory<T>(limit = 100) {
  const positions = new Map<string, T>();
  return {
    get(key: string | null) {
      if (key === null) return undefined;
      const cached = positions.get(key);
      if (cached !== undefined) return cached;
      const stored = readStored<T>(key);
      if (stored !== undefined) positions.set(key, stored);
      return stored;
    },
    set(key: string | null, position: T) {
      if (key === null) return;
      positions.delete(key);
      positions.set(key, position);
      const oldest = positions.keys().next();
      if (positions.size > limit && !oldest.done) positions.delete(oldest.value);
      try {
        if (typeof localStorage !== "undefined")
          localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(position));
      } catch {}
    },
  };
}

export function filePreviewPositionKey(input: {
  readonly environmentId: string;
  readonly threadId: string | null;
  readonly cwd: string;
  readonly path: string;
  readonly mode: string;
}) {
  return JSON.stringify([input.environmentId, input.threadId, input.cwd, input.path, input.mode]);
}

export function createFilePreviewPositionMemory<T>(limit = 100) {
  const positions = new Map<string, T>();
  return {
    get(key: string | null) {
      return key === null ? undefined : positions.get(key);
    },
    set(key: string | null, position: T) {
      if (key === null) return;
      positions.delete(key);
      positions.set(key, position);
      const oldest = positions.keys().next();
      if (positions.size > limit && !oldest.done) positions.delete(oldest.value);
    },
  };
}

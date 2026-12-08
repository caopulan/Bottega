import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;
export const DESKTOP_PRODUCTION_PROFILE_NAME = "bottega";
export const LEGACY_DESKTOP_PROFILE_NAME = "t3-chunqiu";
export const LEGACY_DESKTOP_STORAGE_MARKER = "legacy-t3-storage";

function normalizeConfiguredBaseDir(t3Home: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(t3Home)) {
    return Option.none();
  }
  const trimmed = t3Home.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly t3Home: Option.Option<string>;
  readonly isDevelopment: boolean;
  readonly storagePathExists: ((path: string) => boolean) | undefined;
}): string {
  return Option.getOrElse(normalizeConfiguredBaseDir(input.t3Home), () => {
    const current = input.joinPath(input.homeDirectory, ".bottega");
    const legacy = input.joinPath(input.homeDirectory, ".t3-chunqiu");
    const hasDatabase = (directory: string) =>
      input.storagePathExists?.(input.joinPath(directory, "userdata", "statev2.sqlite"));
    return !input.isDevelopment && !hasDatabase(current) && hasDatabase(legacy) ? legacy : current;
  });
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly t3Home: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.t3Home));
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}

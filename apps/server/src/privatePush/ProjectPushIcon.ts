// @effect-diagnostics nodeBuiltinImport:off -- Local project favicon reads use bounded Node fs stat/readFile.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import {
  type PrivateBotPushAvatar,
  type Project,
  type ProjectIconColor,
} from "@renaissancemind/contracts";
import { projectMonogram } from "@renaissancemind/shared/projectMonogram";

import { makePushImageEncoder } from "./BotPushAvatar.ts";

const MAX_FAVICON_BYTES = 2 * 1024 * 1024;
const NO_AVATAR: PrivateBotPushAvatar = { kind: "none" };

const PROJECT_ICON_COLOR_HEX: Readonly<Record<ProjectIconColor, string>> = {
  gray: "#6b7280",
  red: "#ef4444",
  orange: "#f97316",
  amber: "#f59e0b",
  yellow: "#eab308",
  lime: "#84cc16",
  green: "#22c55e",
  emerald: "#10b981",
  teal: "#14b8a6",
  cyan: "#06b6d4",
  sky: "#0ea5e9",
  blue: "#3b82f6",
  indigo: "#6366f1",
  violet: "#8b5cf6",
  purple: "#a855f7",
  fuchsia: "#d946ef",
  pink: "#ec4899",
  rose: "#f43f5e",
};

const FAVICON_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

export type ProjectIconSource = Pick<
  Project,
  "id" | "title" | "workspaceRoot" | "faviconPath" | "projectIcon"
>;

export function fallbackProjectPushAvatar(
  project: Pick<ProjectIconSource, "title" | "projectIcon">,
): PrivateBotPushAvatar {
  switch (project.projectIcon?.kind) {
    case "emoji":
      return { kind: "text", text: project.projectIcon.emoji };
    case "monogram":
      return {
        kind: "text",
        text: project.projectIcon.text,
        color: PROJECT_ICON_COLOR_HEX[project.projectIcon.color],
      };
    case "lucide":
      return project.title.trim()
        ? {
            kind: "text",
            text: projectMonogram(project.title),
            color: PROJECT_ICON_COLOR_HEX[project.projectIcon.color],
          }
        : NO_AVATAR;
    case "image":
    case null:
    case undefined:
      // Fall back to the native app icon (Bottega) when a project has no explicit icon or favicon.
      return NO_AVATAR;
  }
}

interface CachedFileAvatar {
  readonly stamp: string;
  readonly avatar: PrivateBotPushAvatar;
}

export function makeProjectPushIconResolver() {
  const { encodeBytes, encodeDataUrl } = makePushImageEncoder();
  const fileCache = new Map<string, CachedFileAvatar>();

  const rememberFile = (filePath: string, entry: CachedFileAvatar) => {
    fileCache.delete(filePath);
    fileCache.set(filePath, entry);
    if (fileCache.size > 64) fileCache.delete(fileCache.keys().next().value!);
    return entry.avatar;
  };

  const encodeLocalFile = async (filePath: string): Promise<PrivateBotPushAvatar> => {
    const ext = NodePath.extname(filePath).toLowerCase();
    const mime = FAVICON_MIME_BY_EXT[ext];
    if (!mime) return NO_AVATAR;
    try {
      const stat = await NodeFSP.stat(filePath);
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_FAVICON_BYTES) return NO_AVATAR;
      const stamp = `${stat.mtimeMs}:${stat.size}`;
      const cached = fileCache.get(filePath);
      if (cached?.stamp === stamp) return cached.avatar;
      const bytes = await NodeFSP.readFile(filePath);
      const avatar = await encodeBytes(bytes, mime);
      return rememberFile(filePath, { stamp, avatar });
    } catch {
      return NO_AVATAR;
    }
  };

  return async (
    project: ProjectIconSource,
    resolvedFaviconPath?: string | null,
  ): Promise<PrivateBotPushAvatar> => {
    if (project.projectIcon) {
      if (project.projectIcon.kind === "image") {
        const encoded = await encodeDataUrl(project.projectIcon.dataUrl);
        if (encoded.kind === "image") return encoded;
      } else {
        return fallbackProjectPushAvatar(project);
      }
    }
    if (resolvedFaviconPath) {
      const encoded = await encodeLocalFile(resolvedFaviconPath);
      if (encoded.kind === "image") return encoded;
    }
    return fallbackProjectPushAvatar(project);
  };
}

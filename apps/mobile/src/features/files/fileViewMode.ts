import { filePreviewDelimiter } from "@renaissancemind/shared/delimitedPreview";
import {
  filePreviewKind,
  isWorkspaceBrowserPreviewPath,
  isWorkspaceImagePreviewPath,
  richDocumentPreviewKind,
} from "@renaissancemind/shared/filePreview";
import { msg } from "gt-react-native";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import { m, type MessageResolver } from "../../i18n/messages";
import type { FileRenderedMode } from "../../lib/attachmentDocumentPresentation";
import { isPdfFile } from "../../lib/filePreview";
import {
  isAudioPreviewFile,
  isMarkdownPreviewFile,
  isNativeDocumentPreviewFile,
  isVideoPreviewFile,
} from "./filePath";

export type FileViewMode = "preview" | "source";

export interface FileViewModeOverride {
  readonly path: string;
  readonly line: number | null;
  readonly mode: FileViewMode;
}

export function workspaceFileRenderedMode(path: string | null): FileRenderedMode | null {
  if (path === null) return null;
  if (filePreviewDelimiter({ name: path }) !== null) return "table";
  if (isMarkdownPreviewFile(path)) return "markdown";
  if (isWorkspaceBrowserPreviewPath(path) && !isPdfFile({ name: path })) return "html";
  return null;
}

function isFixedWorkspacePreviewFile(path: string): boolean {
  return (
    isWorkspaceImagePreviewPath(path) ||
    isVideoPreviewFile(path) ||
    isAudioPreviewFile(path) ||
    isPdfFile({ name: path }) ||
    filePreviewKind({ name: path }) === "epub" ||
    richDocumentPreviewKind({ name: path }) !== null ||
    isNativeDocumentPreviewFile(path)
  );
}

export function resolveWorkspaceFileViewMode(input: {
  readonly path: string | null;
  readonly targetLine: number | null;
  readonly override: FileViewModeOverride | null;
}): {
  readonly activeMode: FileViewMode;
  readonly renderedMode: FileRenderedMode | null;
} {
  const { path, targetLine, override } = input;
  if (path === null) return { activeMode: "source", renderedMode: null };
  if (isFixedWorkspacePreviewFile(path)) {
    return { activeMode: "preview", renderedMode: null };
  }
  const renderedMode = workspaceFileRenderedMode(path);
  if (renderedMode === null) {
    return { activeMode: "source", renderedMode: null };
  }
  if (override?.path === path && override.line === targetLine) {
    return { activeMode: override.mode, renderedMode };
  }
  return {
    activeMode: targetLine !== null ? "source" : "preview",
    renderedMode,
  };
}

export function fileViewModeToggleAction(input: {
  readonly renderedMode: FileRenderedMode | null;
  readonly rendered: boolean;
  readonly onPress: () => void;
  readonly resolve?: MessageResolver;
}): AppBarAction | null {
  if (input.renderedMode === null) return null;
  const resolve = input.resolve ?? m;
  const accessibilityLabel =
    input.renderedMode === "markdown"
      ? input.rendered
        ? resolve(msg("Show markdown source"))
        : resolve(msg("Show rendered markdown"))
      : input.rendered
        ? resolve(msg("Show source"))
        : resolve(msg("Show preview"));
  return {
    accessibilityLabel,
    icon: input.rendered ? "chevron.left.forwardslash.chevron.right" : "eye",
    separateBackground: false,
    onPress: input.onPress,
  };
}

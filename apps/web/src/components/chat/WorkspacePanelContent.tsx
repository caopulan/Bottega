import type {
  EditorId,
  ProjectId,
  ResolvedKeybindingsConfig,
  ScopedThreadRef,
} from "@renaissancemind/contracts";
import { lazy, Suspense, type ComponentProps } from "react";

import type { DraftId } from "~/composerDraftStore";
import { useRightPanelStore, type RightPanelSurface } from "~/rightPanelStore";
import type { PreviewPanel as PreviewPanelComponent } from "../preview/PreviewPanel";

const PreviewPanel = lazy(() =>
  import("../preview/PreviewPanel").then((module) => ({ default: module.PreviewPanel })),
);
const FilePreviewPanel = lazy(() => import("../files/FilePreviewPanel"));

export function WorkspaceBrowserSurface({
  surface,
  ...props
}: Omit<ComponentProps<typeof PreviewPanelComponent>, "mode" | "tabId"> & {
  surface: Extract<RightPanelSurface, { kind: "preview" }>;
}) {
  return (
    <Suspense fallback={null}>
      <PreviewPanel mode="embedded" tabId={surface.resourceId} {...props} />
    </Suspense>
  );
}

export interface WorkspaceFilesProps {
  readonly projectId?: ProjectId | undefined;
  readonly projectName: string | null;
  readonly workspaceRoot: string | undefined;
  readonly availableEditors: ReadonlyArray<EditorId>;
  readonly pendingSurfaceIds: ReadonlySet<string>;
  readonly onOpenFile: (relativePath: string, target?: "new-tab") => void;
  readonly onPendingChange: (relativePath: string, pending: boolean) => void;
}

export function WorkspaceFilesSurface({
  composerDraftTarget,
  files,
  keybindings,
  surface,
  threadRef,
  visible,
  workspaceMutationId,
}: {
  readonly surface: Extract<RightPanelSurface, { kind: "files" | "file" }>;
  readonly threadRef: ScopedThreadRef;
  readonly files: WorkspaceFilesProps;
  readonly composerDraftTarget: ScopedThreadRef | DraftId | null;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly visible: boolean;
  readonly workspaceMutationId: string | null;
}) {
  const { environmentId } = threadRef;
  const attachment = surface.kind === "file" ? surface.attachment : undefined;
  if (!attachment && (files.projectName === null || !files.workspaceRoot)) return null;
  return (
    <Suspense fallback={null}>
      <FilePreviewPanel
        key={`${environmentId}:${attachment ? `attachment:${attachment.id}` : files.workspaceRoot}`}
        environmentId={environmentId}
        cwd={files.workspaceRoot ?? ""}
        projectName={files.projectName ?? ""}
        projectId={files.projectId}
        threadRef={threadRef}
        composerDraftTarget={composerDraftTarget}
        keybindings={keybindings}
        availableEditors={files.availableEditors}
        openInShortcutEnabled={visible}
        relativePath={surface.kind === "file" ? surface.relativePath : null}
        {...(attachment ? { attachment } : {})}
        revealLine={surface.kind === "file" ? (surface.revealLine ?? null) : null}
        revealRequestId={surface.kind === "file" ? surface.revealRequestId : 0}
        onOpenFile={files.onOpenFile}
        onNavigateFolder={(relativePath, folderTrail, keepSource) =>
          useRightPanelStore
            .getState()
            .navigateFolder(threadRef, surface.id, relativePath, folderTrail, keepSource)
        }
        folderTrail={surface.folderTrail}
        onPendingChange={files.onPendingChange}
        selectedFilePending={surface.kind === "file" && files.pendingSurfaceIds.has(surface.id)}
        workspaceMutationId={workspaceMutationId}
      />
    </Suspense>
  );
}

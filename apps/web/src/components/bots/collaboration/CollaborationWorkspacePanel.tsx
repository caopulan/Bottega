import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import { formatFilePathForClipboard } from "@renaissancemind/client-runtime/media-actions";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@renaissancemind/client-runtime/state/runtime";
import {
  AuthPreviewOperateScope,
  ThreadId,
  type CollaborationRoom,
  type EnvironmentId,
  type PreviewSessionSnapshot,
} from "@renaissancemind/contracts";
import { resolvePathLinkTarget } from "@renaissancemind/shared/fileLinks";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import type { ComponentProps } from "react";

import { usePreviewAvailable } from "~/browser/previewRuntime";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useRightPanelSurfaceClose } from "~/hooks/useRightPanelSurfaceClose";
import { setActivePreviewTab, useThreadPreviewState } from "~/previewStateStore";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { ChatRightPanel } from "../../chat/ChatRightPanel";
import { WorkspaceBrowserSurface, WorkspaceFilesSurface } from "../../chat/WorkspacePanelContent";
import { addBrowserSurface } from "../../preview/addBrowserSurface";
import { usePreviewSession } from "../../preview/usePreviewSession";
import { toastManager } from "../../ui/toast";
import { BotSelect } from "../BotSelect";

const EMPTY_IDS: ReadonlySet<string> = new Set();
const NO_TERMINALS: ReadonlyMap<string, string> = new Map();
const OPEN_PROJECT = Schema.NullOr(Schema.String);

export function CollaborationWorkspacePanel({
  env,
  room,
  ...panel
}: Pick<
  ComponentProps<typeof ChatRightPanel>,
  | "sheet"
  | "workspaceLayoutElement"
  | "widthStorageKey"
  | "sheetAnimationDurationMs"
  | "onCloseSheet"
  | "open"
  | "maximized"
  | "layoutControls"
  | "inlineLayoutControls"
  | "keybindings"
  | "getShortcutContext"
> & { env: EnvironmentId; room: CollaborationRoom }) {
  const gt = useGT();
  // Preview tabs use a workspace key. Their lifecycle is independent of the room's worker thread.
  const panelRef = scopeThreadRef(env, ThreadId.make(`bot-room:${room.id}`));
  const projects = useProjects().filter(
    (project) => project.environmentId === env && !project.isScratch,
  );
  const [projectId, setProjectId] = useLocalStorage(
    `t3.collaborationRoom.project:${JSON.stringify([env, room.id])}`,
    null,
    OPEN_PROJECT,
  );
  const roomProject = projects.find((entry) => entry.id === room.projectId);
  const project = roomProject ?? projects.find((entry) => entry.id === projectId);
  const worker = useQuietThreadShell(
    room.workerThreadId ? scopeThreadRef(env, room.workerThreadId) : null,
  );
  const cwd = worker?.worktreePath ?? project?.workspaceRoot;
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const rightPanel = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, panelRef),
  );
  const surface = rightPanel.surfaces.find((entry) => entry.id === rightPanel.activeSurfaceId);
  const preview = useThreadPreviewState(panelRef);
  const available = usePreviewAvailable(env);
  const canOperatePreview = useEnvironmentScope(env, AuthPreviewOperateScope);
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const close = useRightPanelSurfaceClose({
    threadRef: panelRef,
    terminalLabelsById: NO_TERMINALS,
  });
  const openBrowser = (profileId?: string, duplicateFrom?: PreviewSessionSnapshot) => {
    void addBrowserSurface({
      threadRef: panelRef,
      openPreview,
      profileId,
      ...(duplicateFrom && { duplicateFrom }),
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        toastManager.add({
          type: "error",
          title: gt("Unable to open browser"),
          description: String(squashAtomCommandFailure(result)),
        });
      }
    });
  };

  const { copyToClipboard } = useCopyToClipboard({
    onError: () => toastManager.add({ type: "error", title: gt("Failed to copy path") }),
  });
  const copyFilePath = (relativePath: string) => {
    const path = formatFilePathForClipboard(
      relativePath,
      resolvePathLinkTarget(relativePath, cwd ?? ""),
    );
    copyToClipboard(path, undefined);
  };
  const openFile = (path: string, target?: "new-tab") =>
    useRightPanelStore.getState().openFile(panelRef, path, undefined, target);
  const selectProject = (next: string) => {
    const store = useRightPanelStore.getState();
    for (const entry of rightPanel.surfaces) {
      if (entry.kind === "file") store.closeSurface(panelRef, entry.id);
    }
    setProjectId(next);
  };
  const files = surface?.kind === "files" || surface?.kind === "file" ? surface : null;
  return (
    <>
      {available && canOperatePreview ? <RoomPreviewSync threadRef={panelRef} /> : null}
      <ChatRightPanel
        {...panel}
        environmentId={env}
        surfaces={rightPanel.surfaces}
        activeSurfaceId={surface?.id ?? null}
        pendingSurfaceIds={EMPTY_IDS}
        previewSessions={preview.sessions}
        desktopByTabId={preview.desktopByTabId}
        previewRuntimeTabId={(tabId) => previewRuntimeTabId(panelRef, preview.serverEpoch, tabId)}
        terminalLabelsById={NO_TERMINALS}
        onActivate={(entry) => {
          useRightPanelStore.getState().activateSurface(panelRef, entry.id);
          if (entry.kind === "preview" && entry.resourceId)
            setActivePreviewTab(panelRef, entry.resourceId);
        }}
        onCloseSurface={close.closeSurface}
        onCloseOtherSurfaces={close.closeOtherSurfaces}
        onCloseSurfacesToRight={close.closeSurfacesToRight}
        onCloseAllSurfaces={close.closeAllSurfaces}
        onMoveSurface={(id, index) =>
          useRightPanelStore.getState().moveSurface(panelRef, id, index)
        }
        onCopyFilePath={copyFilePath}
        onAddBrowser={() => openBrowser()}
        onAddBrowserInProfile={openBrowser}
        onDuplicateBrowser={(entry: RightPanelSurface) => {
          if (entry.kind === "preview" && entry.resourceId) {
            const snapshot = preview.sessions[entry.resourceId];
            if (snapshot) openBrowser(undefined, snapshot);
          }
        }}
        onAddFiles={() => useRightPanelStore.getState().open(panelRef, "files")}
        showUnavailableThreadActions
        browserAvailable={available && canOperatePreview}
        filesAvailable={Boolean(cwd || projects.length)}
        terminalAvailable={false}
        diffAvailable={false}
        pullRequestAvailable={false}
        pullRequestsAvailable={false}
        deviceAvailable={false}
      >
        {surface?.kind === "preview" ? (
          <WorkspaceBrowserSurface
            surface={surface}
            threadRef={panelRef}
            visible={panel.open === true}
          />
        ) : files ? (
          <>
            {!roomProject && !worker?.worktreePath && projects.length ? (
              <div className="border-b border-border px-3 py-2">
                <BotSelect
                  label={gt("Project")}
                  value={project?.id ?? ""}
                  options={projects.map((entry) => ({ value: entry.id, label: entry.title }))}
                  onChange={selectProject}
                />
              </div>
            ) : null}
            <WorkspaceFilesSurface
              surface={files}
              files={{
                projectId: project?.id,
                projectName: project?.title ?? (cwd ? gt("Files") : null),
                workspaceRoot: cwd,
                availableEditors: config?.availableEditors ?? [],
                pendingSurfaceIds: EMPTY_IDS,
                onOpenFile: openFile,
                onPendingChange: () => undefined,
              }}
              threadRef={panelRef}
              composerDraftTarget={null}
              keybindings={panel.keybindings}
              visible={panel.open === true}
              workspaceMutationId={null}
            />
          </>
        ) : null}
      </ChatRightPanel>
    </>
  );
}

function RoomPreviewSync({ threadRef }: { threadRef: ReturnType<typeof scopeThreadRef> }) {
  usePreviewSession(threadRef);
  return null;
}

import { StackActions, useNavigation } from "@react-navigation/native";
import {
  AuthPreviewOperateScope,
  type CollaborationRoom,
  type EnvironmentId,
  type ProjectId,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { use, useState } from "react";

import { AppBar } from "../../../components/ui/AppBar";
import { Button } from "../../../components/ui/Button";
import { ScreenContent } from "../../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { SheetPane } from "../../../components/ui/SheetPane";
import { useProjects, useThreadShell } from "../../../state/entities";
import { useEnvironmentScope } from "../../../state/session";
import { LocalPreviewScreen } from "../../browser/LocalPreviewRouteScreen";
import { fileRoutePathSegments } from "../../files/filePath";
import { ThreadFileNavigatorPane } from "../../files/thread-file-navigator-pane";
import { InspectorSheetContext } from "../../layout/workspace-inspector-sheet";

export function CollaborationWorkspaceTools({
  env,
  room,
}: {
  env: EnvironmentId;
  room: CollaborationRoom;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const closeSheet = use(InspectorSheetContext);
  const [tool, setTool] = useState<"files" | "browser" | null>(null);
  const [chosenProject, setChosenProject] = useState<ProjectId | null>(null);
  const projects = useProjects().filter((entry) => entry.environmentId === env && !entry.isScratch);
  const roomProject = projects.find((entry) => entry.id === room.projectId);
  const project = roomProject ?? projects.find((entry) => entry.id === chosenProject);
  const worker = useThreadShell(
    room.workerThreadId ? { environmentId: env, threadId: room.workerThreadId } : null,
  );
  const cwd = worker?.worktreePath ?? project?.workspaceRoot ?? null;
  const canOpenBrowser = useEnvironmentScope(env, AuthPreviewOperateScope);
  const canOpenFiles = cwd !== null || projects.length > 0;
  const afterDismiss = (run: () => void) => (closeSheet ? closeSheet(run) : run());
  const openBrowserPage = (url: string) =>
    afterDismiss(() => navigation.navigate("ThreadLocalPreview", { environmentId: env, url }));

  if (tool === "browser" && canOpenBrowser) {
    return (
      <LocalPreviewScreen
        environmentId={env}
        url=""
        onClose={() => setTool(null)}
        onMaximize={openBrowserPage}
      />
    );
  }
  if (tool === "files" && cwd !== null) {
    const projectName = project?.title ?? gt("Files");
    return (
      <ThreadFileNavigatorPane
        cwd={cwd}
        environmentId={env}
        projectName={projectName}
        selectedPath={null}
        onBack={() => {
          if (!roomProject && !worker?.worktreePath) setChosenProject(null);
          else setTool(null);
        }}
        onSelectFile={(path) =>
          afterDismiss(() =>
            navigation.dispatch(
              StackActions.push("ThreadFile", {
                environmentId: env,
                cwd,
                projectName,
                ...(room.workerThreadId && { threadId: room.workerThreadId }),
                path: fileRoutePathSegments(path),
              }),
            ),
          )
        }
      />
    );
  }

  return (
    <SheetPane>
      <AppBar
        title={tool === "files" ? gt("Files") : gt("Workspace panel")}
        {...(tool === "files" && { onBack: () => setTool(null) })}
      />
      <ScreenContent insetHorizontal>
        <ScreenScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-2 py-3"
          keyboardShouldPersistTaps="handled"
        >
          {tool === "files" ? (
            projects.map((entry) => (
              <Button
                key={entry.id}
                icon="folder"
                label={entry.title}
                fullWidth
                onPress={() => setChosenProject(entry.id)}
              />
            ))
          ) : (
            <>
              <Button
                icon="folder"
                label={gt("Files")}
                disabled={!canOpenFiles}
                onPress={() => setTool("files")}
              />
              <Button
                icon="globe"
                label={gt("Browser")}
                disabled={!canOpenBrowser}
                onPress={() => {
                  if (closeSheet) openBrowserPage("");
                  else setTool("browser");
                }}
              />
            </>
          )}
        </ScreenScrollView>
      </ScreenContent>
    </SheetPane>
  );
}

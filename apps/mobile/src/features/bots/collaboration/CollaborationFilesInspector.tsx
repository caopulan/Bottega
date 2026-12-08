import { StackActions, useNavigation } from "@react-navigation/native";
import type { CollaborationRoom, EnvironmentId, ProjectId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { use, useState } from "react";

import { AppBar } from "../../../components/ui/AppBar";
import { Button } from "../../../components/ui/Button";
import { ScreenContent } from "../../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { SheetPane } from "../../../components/ui/SheetPane";
import { useProjects, useThreadShell } from "../../../state/entities";
import { fileRoutePathSegments } from "../../files/filePath";
import { ThreadFileNavigatorPane } from "../../files/thread-file-navigator-pane";
import { InspectorSheetContext } from "../../layout/workspace-inspector-sheet";

export function CollaborationFilesInspector({
  env,
  room,
}: {
  env: EnvironmentId;
  room: CollaborationRoom;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const closeSheet = use(InspectorSheetContext);
  const afterDismiss = (run: () => void) => (closeSheet ? closeSheet(run) : run());
  const [chosenProject, setChosenProject] = useState<ProjectId | null>(null);
  const projects = useProjects().filter((entry) => entry.environmentId === env && !entry.isScratch);
  const roomProject = projects.find((entry) => entry.id === room.projectId);
  const project = roomProject ?? projects.find((entry) => entry.id === chosenProject);
  const worker = useThreadShell(
    room.workerThreadId ? { environmentId: env, threadId: room.workerThreadId } : null,
  );
  const cwd = worker?.worktreePath ?? project?.workspaceRoot ?? null;
  if (cwd !== null) {
    const projectName = project?.title ?? gt("Files");
    return (
      <ThreadFileNavigatorPane
        cwd={cwd}
        environmentId={env}
        projectName={projectName}
        selectedPath={null}
        onBack={chosenProject !== null && !roomProject ? () => setChosenProject(null) : undefined}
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
      <AppBar title={gt("Files", { $context: "screen title, workspace files" })} />
      <ScreenContent insetHorizontal>
        <ScreenScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-2 py-3"
          keyboardShouldPersistTaps="handled"
        >
          {projects.map((entry) => (
            <Button
              key={entry.id}
              icon="folder"
              label={entry.title}
              fullWidth
              onPress={() => setChosenProject(entry.id)}
            />
          ))}
        </ScreenScrollView>
      </ScreenContent>
    </SheetPane>
  );
}

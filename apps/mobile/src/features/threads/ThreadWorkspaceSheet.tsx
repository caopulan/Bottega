import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import { scopeProjectRef } from "@renaissancemind/client-runtime/environment";
import { threadWorkspaceMoveAvailability } from "@renaissancemind/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@renaissancemind/client-runtime/state/shell";
import { squashAtomCommandFailure } from "@renaissancemind/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { T, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useProject, useProjects, useThreadShell } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useCanMoveThreadWorkspace, type useMissingWorkspace } from "./useThreadWorkspace";

type WorkspaceTarget = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly mode: "project" | "scratch";
};

export function MissingWorkspaceCard({
  thread,
  workspace,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly workspace: NonNullable<ReturnType<typeof useMissingWorkspace>>;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const permitted = useCanMoveThreadWorkspace(thread.environmentId);
  const scratchAvailable = useAtomValue(
    serverEnvironment.configValueAtom(thread.environmentId),
    (config) => config?.scratchWorkspaceRoot != null,
  );
  const canMove = permitted && threadWorkspaceMoveAvailability(thread) === "available";
  const open = (mode: WorkspaceTarget["mode"]) =>
    navigation.navigate("ThreadWorkspace", {
      environmentId: thread.environmentId,
      threadId: thread.id,
      mode,
    });

  return (
    <View className="mb-2 gap-2 rounded-2xl border border-warning-border bg-warning p-3">
      <Text accessibilityRole="alert" className="font-t3-medium text-warning-foreground">
        <T>Workspace folder missing</T>
      </Text>
      <Text className="font-mono text-xs text-warning-foreground">{workspace.path}</Text>
      {canMove ? (
        <View className="gap-2">
          <Button
            label={workspace.changeProject ? gt("Change project folder") : gt("Choose folder")}
            onPress={() =>
              navigation.dispatch(
                StackActions.push("ThreadWorkspaceFolder", {
                  environmentId: thread.environmentId,
                  threadId: thread.id,
                  mode: workspace.changeProject ? "project-directory" : "directory",
                }),
              )
            }
          />
          {scratchAvailable && thread.lineage.sideChat !== true ? (
            <Button label={gt("Continue without project")} onPress={() => open("scratch")} />
          ) : null}
        </View>
      ) : null}
      <Button
        label={workspace.checking ? gt("Checking…") : gt("Check again")}
        disabled={workspace.checking}
        tone="text"
        onPress={workspace.check}
      />
    </View>
  );
}

export function ThreadWorkspaceSheet({ route }: StaticScreenProps<WorkspaceTarget>) {
  const { environmentId, threadId, mode } = route.params;
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const thread = useThreadShell({ environmentId, threadId });
  const permitted = useCanMoveThreadWorkspace(environmentId);
  const scratchAvailable = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.scratchWorkspaceRoot != null,
  );
  const available =
    permitted && thread !== null && threadWorkspaceMoveAvailability(thread) === "available";
  const current = useProject(thread ? scopeProjectRef(environmentId, thread.projectId) : null);
  const projects = useProjects().filter(
    (project) =>
      project.environmentId === environmentId &&
      project.archivedAt == null &&
      !project.isScratch &&
      (project.id !== thread?.projectId || thread.worktreePath !== null),
  );
  const move = useAtomCommand(projectEnvironment.moveThreadWorkspace, { reportFailure: false });
  const [selection, setSelection] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const source = thread?.worktreePath ?? current?.workspaceRoot;
  const close = () => navigation.goBack();
  const title = mode === "scratch" ? gt("Continue without project") : gt("Move thread to project");
  const selected = projects.find((project) => selection === `project:${project.id}`);
  const target =
    scratchAvailable && (mode === "scratch" || (selection === "scratch" && !current?.isScratch))
      ? ({ type: "scratch" } as const)
      : selected
        ? ({ type: "project", projectId: selected.id } as const)
        : null;
  const submit = async () => {
    if (target === null || !available || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    const result = await move({ environmentId, input: { threadId, target } });
    submitting.current = false;
    setPending(false);
    if (result._tag === "Failure") {
      setError(
        errorDisplayMessage(squashAtomCommandFailure(result), m) ??
          gt("Could not change the workspace."),
      );
    } else if (navigation.isFocused()) {
      close();
    }
  };
  const content = (
    <ScrollView
      className="flex-1"
      contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
      contentContainerClassName="gap-4 px-5 pt-4"
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) }}
      keyboardShouldPersistTaps="handled"
    >
      <Text className="text-sm text-foreground-secondary">
        {mode === "scratch" ? (
          <T>This thread will continue in an empty folder. Its conversation stays here.</T>
        ) : (
          <T>The conversation stays with the thread. Files stay in their current folder.</T>
        )}
      </Text>
      {mode === "project" && source ? (
        <View className="gap-1">
          <Text className="font-t3-medium">
            <T>Current folder</T>
          </Text>
          <Text className="font-mono text-xs text-foreground-secondary">{source}</Text>
        </View>
      ) : null}
      {mode === "project" ? (
        <View className="gap-2">
          {projects.map((project) => (
            <Pressable
              key={project.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected?.id === project.id }}
              disabled={pending}
              onPress={() => setSelection(`project:${project.id}`)}
              className={
                selected?.id === project.id
                  ? "rounded-xl border border-primary bg-subtle p-3"
                  : "rounded-xl border border-subtle-strong p-3"
              }
            >
              <Text className="font-t3-medium">{project.title}</Text>
              <Text className="font-mono text-xs text-foreground-secondary">
                {project.workspaceRoot}
              </Text>
            </Pressable>
          ))}
          {scratchAvailable && !current?.isScratch ? (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selection === "scratch" }}
              disabled={pending}
              onPress={() => setSelection("scratch")}
              className={
                selection === "scratch"
                  ? "rounded-xl border border-primary bg-subtle p-3"
                  : "rounded-xl border border-subtle-strong p-3"
              }
            >
              <Text className="font-t3-medium">
                <T>No project</T>
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-foreground">
          {error}
        </Text>
      ) : null}
      <Button
        label={mode === "scratch" ? gt("Continue") : gt("Move thread")}
        tone="primary"
        onPress={() => void submit()}
        loading={pending}
        disabled={pending || !available || target === null}
        fullWidth
      />
    </ScrollView>
  );
  return Platform.OS === "ios" ? (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader presentation="native" title={title} onClose={close} dismissDisabled={pending} />
      {content}
    </View>
  ) : (
    <View collapsable={false} className="flex-1 bg-header">
      <AppBar sheet title={title} hideBottomBorder onBack={close} />
      <ScreenContent>{content}</ScreenContent>
    </View>
  );
}

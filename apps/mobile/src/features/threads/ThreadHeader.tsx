import { useGT, useMessages } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, EnvironmentId } from "@renaissancemind/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";

import * as Dialog from "../../components/ui/Dialog";
import { serverEnvironment } from "../../state/server";
import { shellEnvironment } from "../../state/shell";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

import type { EnvironmentThreadShell } from "@renaissancemind/client-runtime/state/shell";
import { ThreadTitleMenu } from "./ThreadTitleMenu";
import { ConversationAppBar } from "./ConversationAppBar";
import type {
  AppBarAction,
  AppBarMenu,
  AppBarMenuItem,
  AppBarProps,
} from "../../components/ui/AppBar.types";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
import type { ThreadInspectorMode } from "./thread-inspector-navigation";
import {
  threadTerminalMenu,
  useThreadGitMenuDefinition,
  type ThreadGitControlsProps,
} from "./ThreadGitControls";

export function ThreadHeader(
  props: {
    readonly title: string;
    readonly thread?: EnvironmentThreadShell;
    readonly subtitle?: string;
    readonly interactiveTitle?: AppBarProps["interactiveTitle"];
    readonly extraActions?: readonly AppBarAction[];
    readonly onReturnToThread?: () => void;
    readonly draft?: boolean;
    readonly hasThreadCwd: boolean;
    readonly cwd: string | null;
    readonly inspectorMode: ThreadInspectorMode | null;
    readonly onOpenFilesInspector: () => void;
    readonly hasSubagents?: boolean;
    readonly onOpenAgentsInspector?: () => void;
    readonly onOpenShowAi?: () => void;
    readonly onOpenCollaboration?: () => void;
    readonly collaborationRunning?: boolean;
    readonly onPromote?: () => void;
    readonly onOpenContext?: () => void;
  } & (
    | { readonly gitControls: ThreadGitControlsProps }
    | {
        readonly gitControls?: undefined;
        readonly environmentId: EnvironmentId;
        readonly canOpenFiles: boolean;
        readonly browser: { readonly available: boolean; readonly open: () => void };
      }
  ),
) {
  const gt = useGT();
  const m = useMessages();
  const { toggleAuxiliaryPane } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const gitMenu = useThreadGitMenuDefinition(props.gitControls);
  const terminalMenu = threadTerminalMenu(props.gitControls, m);
  const environmentId = props.gitControls
    ? EnvironmentId.make(String(props.gitControls.environmentId))
    : props.environmentId;
  const canOpenFiles = props.gitControls ? props.gitControls.canOpenFiles : props.canOpenFiles;
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const filesVisible = props.inspectorMode === "files" && panes.auxiliaryPaneVisible;
  const agentsVisible = props.inspectorMode === "agents" && panes.auxiliaryPaneVisible;
  const actions: AppBarAction[] = [];
  if (props.hasSubagents && props.onOpenAgentsInspector) {
    actions.push({
      accessibilityLabel: gt("Agents"),
      icon: "person.2",
      selected: agentsVisible,
      separateBackground: false,
      onPress: agentsVisible ? toggleAuxiliaryPane : props.onOpenAgentsInspector,
    });
  }
  if (props.hasThreadCwd) {
    actions.push({
      accessibilityLabel: filesVisible ? gt("Close files") : gt("Open files"),
      icon: "folder",
      selected: filesVisible,
      disabled: !canOpenFiles,
      separateBackground: false,
      onPress: filesVisible ? toggleAuxiliaryPane : props.onOpenFilesInspector,
    });
  }
  if (props.extraActions) actions.push(...props.extraActions);
  if (props.onOpenCollaboration) {
    actions.push({
      accessibilityLabel: gt("Bot room"),
      icon: "bubble.left.and.bubble.right",
      selected: props.collaborationRunning === true,
      separateBackground: false,
      onPress: props.onOpenCollaboration,
    });
  }
  if (props.onOpenShowAi) {
    actions.push({
      accessibilityLabel: "ShowAI",
      icon: "doc.text",
      separateBackground: false,
      onPress: props.onOpenShowAi,
    });
  }
  if (props.cwd && serverConfig?.availableEditors.includes("devin")) {
    actions.push({
      accessibilityLabel: gt("Open in {editor}", { editor: "Devin" }),
      icon: "desktopcomputer",
      subtitle: serverConfig.environment.label,
      overflowOnly: true,
      disabled: !canOperate,
      onPress: async () => {
        if (!props.cwd || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope))
          return;
        const result = await openInEditor({
          environmentId,
          input: { cwd: props.cwd, editor: "devin" },
        });
        if (AsyncResult.isFailure(result)) {
          Dialog.alert(
            gt("Open in {editor}", { editor: "Devin" }),
            String(Cause.squash(result.cause)),
          );
        }
      },
    });
  }
  const menus = [gitMenu, terminalMenu].filter((menu): menu is AppBarMenu => menu !== null);
  const threadActions: AppBarMenuItem[] = [];
  if (!props.gitControls) {
    threadActions.push({
      id: "browser",
      title: gt("Browser"),
      icon: "globe",
      disabled: !props.browser.available,
      onPress: props.browser.open,
    });
  }
  if (props.onOpenContext || !props.gitControls) {
    threadActions.push({
      id: "context",
      title: gt("Context window"),
      icon: "chart.pie",
      disabled: !props.onOpenContext,
      subtitle: props.onOpenContext ? undefined : gt("Available from a thread."),
      onPress: () => props.onOpenContext?.(),
    });
  }
  if (props.onPromote) {
    threadActions.push({
      id: "promote",
      title: gt("Move to top level"),
      icon: "arrow.up.right",
      onPress: props.onPromote,
    });
  }
  if (threadActions.length > 0) {
    menus.push({ title: gt("Thread actions"), icon: "ellipsis", items: threadActions });
  }

  return (
    <ConversationAppBar
      title={props.title}
      subtitle={props.subtitle}
      interactiveTitle={
        canOperate &&
        serverConfig &&
        props.thread &&
        props.interactiveTitle &&
        props.thread.environmentId === environmentId ? (
          <ThreadTitleMenu thread={props.thread} presets={serverConfig.settings.snoozePresets}>
            {props.interactiveTitle}
          </ThreadTitleMenu>
        ) : (
          props.interactiveTitle
        )
      }
      actions={actions}
      menus={menus}
      draft={props.draft}
      onReturnToThread={props.onReturnToThread}
    />
  );
}

import { useGT } from "gt-react-native";
import { AppBar } from "../../components/ui/AppBar";
import type { AppBarProps } from "../../components/ui/AppBar.types";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useWorkspaceBackNavigation } from "../layout/workspace/useAndroidWorkspaceNavigation";

export function ConversationAppBar(
  props: Pick<AppBarProps, "title" | "subtitle" | "actions" | "menus" | "interactiveTitle"> & {
    draft?: boolean | undefined;
    onReturnToThread?: (() => void) | undefined;
  },
) {
  const gt = useGT();
  const goBack = useWorkspaceBackNavigation();
  const { startNewTask } = useAdaptiveWorkspaceLayout();
  return (
    <AppBar
      title={props.title}
      interactiveTitle={props.interactiveTitle}
      subtitle={props.subtitle}
      onBackToList={goBack}
      onCompose={props.draft ? undefined : startNewTask}
      backInSplitView={
        props.onReturnToThread
          ? {
              accessibilityLabel: gt("Return to chat"),
              icon: "chevron.left",
              onPress: props.onReturnToThread,
            }
          : undefined
      }
      actions={props.actions}
      menus={props.menus}
      hideBottomBorder
    />
  );
}

import type { ReactNode } from "react";
import {
  usePreviewPanelInlineSize,
  type PreviewPanelInlineSize,
} from "../../hooks/usePreviewPanelInlineSize";
import { RightPanelSheet } from "../RightPanelSheet";
import { RightPanelTabs, type RightPanelTabsProps } from "../RightPanelTabs";

type PanelPresentation = {
  readonly sheet: boolean;
  readonly workspaceLayoutElement: HTMLElement | null;
  readonly widthStorageKey: string | undefined;
  readonly sheetAnimationDurationMs: number;
  readonly onCloseSheet: () => void;
};

export function WorkspaceRightPanel(
  props: PanelPresentation & {
    readonly open: boolean;
    readonly children: (mode: "sheet" | "inline", size: PreviewPanelInlineSize) => ReactNode;
  },
) {
  const size = usePreviewPanelInlineSize({
    container: props.workspaceLayoutElement,
    widthStorageKey: props.widthStorageKey,
  });
  if (!props.sheet) return props.children("inline", size);
  return (
    <RightPanelSheet
      animationDurationMs={props.sheetAnimationDurationMs}
      open={props.open}
      onClose={props.onCloseSheet}
    >
      {props.children("sheet", size)}
    </RightPanelSheet>
  );
}

type ChatRightPanelProps = PanelPresentation &
  Omit<RightPanelTabsProps, "mode" | "inlineSize" | "maximized" | "widthStorageKey"> & {
    readonly maximized: boolean;
    readonly inlineLayoutControls?: ReactNode;
  };

export function ChatRightPanel(props: ChatRightPanelProps) {
  const {
    sheet,
    workspaceLayoutElement,
    widthStorageKey,
    sheetAnimationDurationMs,
    onCloseSheet,
    maximized,
    layoutControls,
    inlineLayoutControls,
    ...tabs
  } = props;
  return (
    <WorkspaceRightPanel
      sheet={sheet}
      workspaceLayoutElement={workspaceLayoutElement}
      widthStorageKey={widthStorageKey}
      sheetAnimationDurationMs={sheetAnimationDurationMs}
      onCloseSheet={onCloseSheet}
      open={tabs.open === true}
    >
      {(mode, size) => (
        <RightPanelTabs
          {...tabs}
          mode={mode}
          inlineSize={size}
          {...(mode === "inline"
            ? { maximized, layoutControls: inlineLayoutControls }
            : { layoutControls })}
        />
      )}
    </WorkspaceRightPanel>
  );
}

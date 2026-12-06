import { surfaceShortcutActionForKey } from "~/lib/surfaceShortcutKey";
import { useAtomValue } from "@effect/atom-react";
import {
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolSection,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react";
import {
  BookOpen,
  CalendarClock,
  ChartPie,
  Folder,
  MessagesSquare,
  Puzzle,
  Wrench,
} from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import {
  workspaceTabCloseMenu,
  WorkspacePanelTab,
  WorkspacePanelTabBar,
  WorkspacePanelTabButton,
} from "../../WorkspacePanelTabBar";
import { PanelTabCloseButton } from "../../ui/panel-tab-close-button";
import { MenuItem, MenuShortcut } from "../../ui/menu";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { readLocalApi } from "~/localApi";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { isElectron } from "~/env";
import { isEditableFocused } from "~/lib/editableFocus";

const tools = {
  files: { Icon: Folder, shortcut: "F" },
  usage: { Icon: ChartPie, shortcut: "U" },
  plugins: { Icon: Puzzle, shortcut: "P" },
  automations: { Icon: CalendarClock, shortcut: "A" },
  memory: { Icon: BookOpen, shortcut: "M" },
  skills: { Icon: Wrench, shortcut: "K" },
  sessions: { Icon: MessagesSquare, shortcut: "S" },
};
export function openClawPanelShortcutContext() {
  return {
    terminalOpen: false,
    terminalFocus: false,
    previewFocus: false,
    previewOpen: false,
    isWeb: !isElectron,
    isDesktop: isElectron,
    editableFocus: isEditableFocused(document.activeElement),
  };
}
export function OpenClawPanelTabs(props: {
  mode: "inline" | "sheet";
  open: boolean;
  maximized: boolean;
  active: OpenClawToolSection;
  tabs: readonly OpenClawToolSection[];
  controls: ReactNode;
  select: (section: OpenClawToolSection) => void;
  close: (sections: readonly OpenClawToolSection[]) => void;
  move: (id: string, toIndex: number) => void;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const labels = {
    files: gt("Files"),
    usage: gt("Usage"),
    plugins: gt("Plugins"),
    automations: gt("Automations"),
    memory: gt("Memory", { $context: "bot long-term memory" }),
    skills: gt("Skills"),
    sessions: gt("Sessions"),
  };
  const actions = OPENCLAW_TOOL_SECTIONS.map((section) => ({
    section,
    shortcut: tools[section].shortcut,
    available: true,
    onClick: () => props.select(section),
  }));
  const openTabMenu = async (event: MouseEvent, section: OpenClawToolSection) => {
    event.preventDefault();
    const index = props.tabs.indexOf(section);
    const action = await readLocalApi()?.contextMenu.show(
      workspaceTabCloseMenu(gt, index, props.tabs.length),
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    if (action === "close") props.close([section]);
    else if (action === "close-others") props.close(props.tabs.filter((tab) => tab !== section));
    else if (action === "close-to-right") props.close(props.tabs.slice(index + 1));
    else if (action === "close-all") props.close(props.tabs);
  };
  return (
    <WorkspacePanelTabBar
      mode={props.mode}
      open={props.open}
      maximized={props.maximized}
      activeSurfaceId={props.active}
      tabIds={[...props.tabs]}
      onMove={props.move}
      keybindings={keybindings}
      getShortcutContext={openClawPanelShortcutContext}
      shortcutAction={(event) => surfaceShortcutActionForKey(actions, event)?.onClick}
      layoutControls={props.controls}
      menuItems={() =>
        actions.map(({ section, shortcut, onClick }) => {
          const { Icon } = tools[section];
          return (
            <MenuItem key={section} onClick={onClick} aria-keyshortcuts={shortcut}>
              <Icon />
              {labels[section]}
              <MenuShortcut>{shortcut}</MenuShortcut>
            </MenuItem>
          );
        })
      }
    >
      {props.tabs.map((section) => {
        const { Icon } = tools[section],
          title = labels[section];
        return (
          <WorkspacePanelTab
            key={section}
            id={section}
            active={section === props.active}
            ownsDesktopTitleBar={isElectron && props.mode === "inline"}
            dragDisabled={false}
            onContextMenu={(event) => void openTabMenu(event, section)}
            onClose={() => props.close([section])}
          >
            <PanelTabCloseButton
              label={gt("Close {title}", { title })}
              onClick={() => props.close([section])}
            >
              <Icon className="size-3 shrink-0" />
            </PanelTabCloseButton>
            <WorkspacePanelTabButton
              title={title}
              active={section === props.active}
              onClick={() => props.select(section)}
            />
          </WorkspacePanelTab>
        );
      })}
    </WorkspacePanelTabBar>
  );
}

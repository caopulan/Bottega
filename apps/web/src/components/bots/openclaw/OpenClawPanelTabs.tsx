import { useAtomValue } from "@effect/atom-react";
import {
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolSection,
} from "@renaissancemind/client-runtime/openClawChat";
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
import type { ReactNode } from "react";
import {
  WorkspacePanelTab,
  WorkspacePanelTabBar,
  WorkspacePanelTabButton,
} from "../../WorkspacePanelTabBar";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { isElectron } from "~/env";
import { isEditableFocused } from "~/lib/editableFocus";

const tools = {
  files: Folder,
  usage: ChartPie,
  plugins: Puzzle,
  automations: CalendarClock,
  memory: BookOpen,
  skills: Wrench,
  sessions: MessagesSquare,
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
  showSessions?: boolean;
  mode: "inline" | "sheet";
  open: boolean;
  maximized: boolean;
  active: OpenClawToolSection;
  controls: ReactNode;
  select: (section: OpenClawToolSection) => void;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sections = OPENCLAW_TOOL_SECTIONS.filter(
    (section) => section !== "sessions" || props.showSessions !== false,
  );
  const labels = {
    files: gt("Files"),
    usage: gt("Usage"),
    plugins: gt("Plugins"),
    automations: gt("Automations"),
    memory: gt("Memory", { $context: "bot long-term memory" }),
    skills: gt("Skills"),
    sessions: gt("Sessions"),
  };
  return (
    <WorkspacePanelTabBar
      mode={props.mode}
      open={props.open}
      maximized={props.maximized}
      activeSurfaceId={props.active}
      tabIds={sections}
      keybindings={keybindings}
      getShortcutContext={openClawPanelShortcutContext}
      layoutControls={props.controls}
    >
      {sections.map((section) => {
        const Icon = tools[section],
          title = labels[section];
        return (
          <WorkspacePanelTab
            key={section}
            id={section}
            active={section === props.active}
            ownsDesktopTitleBar={isElectron && props.mode === "inline"}
            dragDisabled
          >
            <Icon className="size-3 shrink-0" />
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

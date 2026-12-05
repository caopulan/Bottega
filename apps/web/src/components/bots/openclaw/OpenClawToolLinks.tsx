import { Link } from "@tanstack/react-router";
import {
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolsPanel,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react";
import { BookOpenIcon, ClockIcon, MessagesSquareIcon, WrenchIcon } from "lucide-react";

import { agentSearch, type AgentTarget } from "./shared";

export function OpenClawToolLinks({
  target,
  conversation,
  selected,
  includeSessions = true,
  onSelect,
}: {
  target: AgentTarget;
  conversation: string;
  selected?: OpenClawToolsPanel | undefined;
  includeSessions?: boolean;
  onSelect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const items = {
    sessions: { label: gt("Conversations"), icon: MessagesSquareIcon },
    memory: { label: gt("Memory", { $context: "bot long-term memory" }), icon: BookOpenIcon },
    automations: { label: gt("Scheduled tasks"), icon: ClockIcon },
    skills: { label: gt("Skills"), icon: WrenchIcon },
  };
  return (
    <nav aria-label={gt("OpenClaw tools")} className="grid min-w-0 gap-0.5">
      {OPENCLAW_TOOL_SECTIONS.filter((s) => s !== "sessions" || includeSessions).map((section) => {
        const { label, icon: Icon } = items[section];
        return (
          <Link
            key={section}
            to="/bots"
            search={agentSearch(target, conversation, section)}
            onClick={onSelect}
            aria-current={selected === section ? "page" : undefined}
            className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent aria-[current=page]:bg-accent"
          >
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

import { Link } from "@tanstack/react-router";
import {
  OPENCLAW_TOOL_SECTIONS,
  type OpenClawToolSection,
} from "@t3tools/client-runtime/openClawChat";
import { useGT } from "gt-react";
import { agentSearch, type AgentTarget } from "./shared";

export function OpenClawToolLinks({
  target,
  conversation,
  selected,
}: {
  target: AgentTarget;
  conversation: string;
  selected: OpenClawToolSection;
}) {
  const gt = useGT();
  const labels = {
    usage: gt("Usage"),
    plugins: gt("Plugins"),
    automations: gt("Automations"),
    memory: gt("Memory", { $context: "bot long-term memory" }),
    skills: gt("Skills"),
    sessions: gt("Sessions"),
  };
  return (
    <nav
      aria-label={gt("OpenClaw tools")}
      className="flex shrink-0 items-stretch gap-1 overflow-x-auto px-2"
    >
      {OPENCLAW_TOOL_SECTIONS.map((section) => (
        <Link
          key={section}
          to="/bots"
          search={agentSearch(target, conversation, section)}
          aria-current={selected === section ? "page" : undefined}
          className="shrink-0 whitespace-nowrap border-b-2 border-transparent px-2 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
        >
          {labels[section]}
        </Link>
      ))}
    </nav>
  );
}

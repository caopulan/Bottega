import { useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "~/lib/utils";

export interface SidebarSubagentDisclosure {
  readonly count: number;
  readonly expanded: boolean;
  readonly label?: string | undefined;
  readonly listId: string;
  readonly onToggle: (threadKey: string, expanded: boolean) => void;
}

const placements = {
  folder: "start-0 top-1.5 w-8 gap-0.5",
  slim: "start-0 top-1.5 w-4 flex-col",
  card: "start-0 top-8 w-4 flex-col",
  nested: "-start-2.5 top-0.75 w-4 flex-col bg-sidebar",
};

export function SidebarSubagentToggle(props: {
  readonly threadKey: string;
  readonly disclosure: SidebarSubagentDisclosure;
  readonly placement: keyof typeof placements;
  readonly sessionFrame?: boolean;
}) {
  const gt = useGT();
  const { count, expanded, label, listId, onToggle } = props.disclosure;
  return (
    <button
      type="button"
      aria-label={
        label ?? gt("{count, plural, one {{count} subagent} other {{count} subagents}}", { count })
      }
      aria-controls={listId}
      aria-expanded={expanded}
      className={cn(
        "group/subagent absolute z-20 inline-flex h-6 cursor-pointer items-center justify-center text-3xs leading-none font-medium text-sidebar-muted-foreground tabular-nums outline-none",
        placements[props.placement],
        props.sessionFrame && "mt-[3px]",
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onToggle(props.threadKey, !expanded)}
    >
      <span className="flex size-3 shrink-0 items-center justify-center rounded-sm transition-colors group-hover/subagent:bg-sidebar-foreground/10 group-hover/subagent:text-sidebar-foreground group-focus-visible/subagent:bg-sidebar-foreground/10 group-focus-visible/subagent:ring-2 group-focus-visible/subagent:ring-inset group-focus-visible/subagent:ring-ring">
        <ChevronRightIcon aria-hidden className={cn("size-3", expanded && "rotate-90")} />
      </span>
      <span aria-hidden className="flex h-3 shrink-0 items-center justify-center">
        {count}
      </span>
    </button>
  );
}

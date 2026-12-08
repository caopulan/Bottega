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
        "absolute z-20 inline-flex h-6 cursor-pointer items-center justify-center rounded-sm text-3xs leading-none font-medium text-sidebar-muted-foreground tabular-nums outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        placements[props.placement],
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onToggle(props.threadKey, !expanded)}
    >
      <ChevronRightIcon aria-hidden className={cn("size-3 shrink-0", expanded && "rotate-90")} />
      <span aria-hidden>{count}</span>
    </button>
  );
}

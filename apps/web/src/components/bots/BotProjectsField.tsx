import { useAtomValue } from "@effect/atom-react";
import { botProjectChoices } from "@t3tools/client-runtime/botCreation";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, FolderIcon } from "lucide-react";
import { useState } from "react";
import { useProjects } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";

export function BotProjectsField({
  env,
  selected,
  onChange,
}: {
  env: EnvironmentId;
  selected: readonly ProjectId[];
  onChange: (ids: readonly ProjectId[]) => void;
}) {
  const gt = useGT();
  const projects = useProjects();
  const root = useAtomValue(serverEnvironment.configValueAtom(env))?.scratchWorkspaceRoot;
  const [query, setQuery] = useState("");
  const all = botProjectChoices(projects, env, root, selected);
  const visible = query.trim() ? botProjectChoices(all, env, root, selected, query) : all;
  const bound = all.filter((p) => selected.includes(p.id));
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
    >
      <PopoverTrigger
        render={<Button type="button" size="sm" variant="ghost" />}
        aria-label={gt("Projects")}
      >
        <FolderIcon />
        {gt("Projects")}
        {bound.length > 0 && (
          <span className="max-w-48 truncate text-muted-foreground">
            {bound.length === 1 ? bound[0]!.title : bound.length}
          </span>
        )}
        <ChevronDownIcon />
      </PopoverTrigger>
      <PopoverPopup width="md" align="start" padding="compact">
        <div className="flex min-w-0 flex-col gap-2">
          <Input
            aria-label={gt("Search projects")}
            placeholder={gt("Search projects")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="max-h-64 overflow-auto" role="group" aria-label={gt("Projects")}>
            {visible.map((p) => (
              <button
                key={p.id}
                type="button"
                role="checkbox"
                aria-checked={selected.includes(p.id)}
                onClick={() =>
                  onChange(
                    selected.includes(p.id)
                      ? selected.filter((id) => id !== p.id)
                      : [...selected, p.id],
                  )
                }
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{p.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{p.workspaceRoot}</span>
                </span>
                {selected.includes(p.id) && <CheckIcon className="size-4 shrink-0" />}
              </button>
            ))}
            {!visible.length && (
              <p className="p-2 text-sm text-muted-foreground">{gt("No projects found")}</p>
            )}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

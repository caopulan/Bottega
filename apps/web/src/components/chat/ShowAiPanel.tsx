import type { ScopedThreadRef } from "@t3tools/contracts";
import { showAiPageMessage } from "@t3tools/shared/showAiPageLink";
import { useEffect, useState } from "react";
import { ChevronLeft, Folder, Send } from "lucide-react";
import { ShowAiCard, ShowAiOpenButton } from "./ShowAiActions";
import { useGT } from "gt-react";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

type Item = { readonly id: string; readonly title: string };

export function ShowAiPanel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onSend: (text: string) => Promise<void>;
}) {
  const gt = useGT();
  const read = useAtomCommand(serverEnvironment.showAiLibrary, { reportFailure: false });
  const [project, setProject] = useState<Item | null>(null);
  const [items, setItems] = useState<readonly Item[] | null>(null);
  const [error, setError] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const projectId = project?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loads the selected library from the paired host.
  useEffect(() => {
    let current = true;
    void read({
      environmentId: props.threadRef.environmentId,
      input: projectId ? { projectId } : {},
    }).then((result) => {
      if (!current) return;
      if (result._tag === "Success") setItems(result.value.items);
      else setError(true);
    });
    return () => {
      current = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Retry requests the same project again.
  }, [props.threadRef.environmentId, projectId, read, reload]);

  const navigate = (value: Item | null) => {
    setProject(value);
    setItems(null);
    setError(false);
  };

  return (
    <section aria-label="ShowAI" className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-10 items-center gap-1 border-b px-2">
        {project ? (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Projects")}
            onClick={() => navigate(null)}
          >
            <ChevronLeft />
          </Button>
        ) : null}
        <h2 className="truncate px-1 text-sm font-medium">{project?.title ?? "ShowAI"}</h2>
        <div className="ml-auto">
          <ShowAiOpenButton threadRef={props.threadRef} label={gt("Open workbench")} />
        </div>
      </header>
      <div className="flex-1 overflow-auto p-2">
        {error ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setError(false);
              setReload((n) => n + 1);
            }}
          >
            {gt("Retry")}
          </Button>
        ) : items === null ? (
          <p role="status" className="p-2 text-sm text-muted-foreground">
            {gt("Loading…")}
          </p>
        ) : items.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">
            {project ? gt("No pages") : gt("No projects")}
          </p>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id} className="flex min-w-0 items-center gap-1">
                {project ? (
                  <>
                    <ShowAiCard
                      threadRef={props.threadRef}
                      page={{
                        projectId: project.id,
                        pageId: item.id,
                        title: item.title,
                        url: "showai://project/" + project.id + "/page/" + item.id,
                      }}
                      compact
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt("Send {title} card", { title: item.title })}
                      disabled={sendingId !== null}
                      onClick={async () => {
                        setSendingId(item.id);
                        await props
                          .onSend(showAiPageMessage(project.id, item.id, item.title))
                          .catch(() => setError(true))
                          .finally(() => setSendingId(null));
                      }}
                    >
                      <Send />
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="flex-1 justify-start"
                    onClick={() => navigate(item)}
                  >
                    <Folder />
                    <span className="truncate">{item.title}</span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

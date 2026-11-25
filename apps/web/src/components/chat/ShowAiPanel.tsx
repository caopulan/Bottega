import type { EnvironmentId } from "@t3tools/contracts";
import { readShowAiPageMessage, showAiPageMessage } from "@t3tools/shared/showAiPageLink";
import { useEffect, useState } from "react";
import { ChevronLeft, FileText, Folder, Send, ArrowUpRight } from "lucide-react";
import { readLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

type Item = { readonly id: string; readonly title: string };

export function ShowAiPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly onSend: (text: string) => Promise<void>;
}) {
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
      environmentId: props.environmentId,
      input: projectId ? { projectId } : {},
    }).then((result) => {
      if (!current) return;
      if (result._tag === "Success") setItems(result.value.items);
      else setError(true);
    });
    return () => {
      current = false;
    };
  }, [props.environmentId, projectId, read, reload]);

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
            aria-label="ShowAI projects"
            onClick={() => navigate(null)}
          >
            <ChevronLeft />
          </Button>
        ) : null}
        <h2 className="truncate px-1 text-sm font-medium">{project?.title ?? "ShowAI"}</h2>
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
            Retry ShowAI
          </Button>
        ) : items === null ? (
          <p role="status" className="p-2 text-sm text-muted-foreground">
            Loading ShowAI…
          </p>
        ) : items.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">
            {project ? "No pages" : "No projects"}
          </p>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id} className="flex min-w-0 items-center gap-1">
                {project ? (
                  <>
                    <ShowAiCard
                      message={showAiPageMessage(project.id, item.id, item.title)}
                      compact
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Send ${item.title} card`}
                      disabled={sendingId !== null}
                      onClick={async () => {
                        setSendingId(item.id);
                        try {
                          await props.onSend(showAiPageMessage(project.id, item.id, item.title));
                        } catch {
                          setError(true);
                        } finally {
                          setSendingId(null);
                        }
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

export function ShowAiCard(props: { readonly message: string; readonly compact?: boolean }) {
  const card = readShowAiPageMessage(props.message);
  const [error, setError] = useState(false);
  if (!card) return null;
  return (
    <div className={props.compact ? "min-w-0 flex-1" : "max-w-full rounded-lg border bg-card p-1"}>
      <Button
        size="sm"
        variant="ghost"
        className="max-w-full justify-start"
        onClick={async () => {
          try {
            const api = readLocalApi();
            if (!api) throw new Error("ShowAI requires a local app");
            await api.shell.openExternal(card.url);
          } catch {
            setError(true);
          }
        }}
      >
        <FileText />
        <span className="truncate">{card.title}</span>
        <ArrowUpRight />
      </Button>
      {error ? (
        <p role="alert" className="px-2 text-xs text-destructive">
          Could not open ShowAI
        </p>
      ) : null}
    </div>
  );
}

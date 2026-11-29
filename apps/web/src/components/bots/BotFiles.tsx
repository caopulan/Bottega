import { useAtomValue } from "@effect/atom-react";
import {
  botWorkspaceChild,
  botWorkspaceProtectedFile,
  botWorkspaceTextFile,
} from "@t3tools/client-runtime/botWork";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type BotProfile,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowLeftIcon, FileTextIcon, FolderIcon } from "lucide-react";
import { useState } from "react";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { shellEnvironment } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

type Location = { path: string; fresh: boolean };
type FileProps = { env: EnvironmentId; bot: Pick<BotProfile, "id" | "name">; initialFile?: string };
function WorkspaceEditor({
  env,
  bot,
  file,
  directory,
  close,
}: FileProps & { file: Location; directory: string; close: () => void }) {
  const gt = useGT();
  const [name, setName] = useState(""),
    [draft, setDraft] = useState<{ text: string; version: string | null } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirmDelete, setConfirmDelete] = useState(false);
  const read = useEnvironmentQuery(
    file.fresh
      ? null
      : serverEnvironment.botWorkspaceRead({
          environmentId: env,
          input: { botId: bot.id, path: file.path },
        }),
  );
  const write = useAtomCommand(serverEnvironment.botWorkspaceWrite),
    canWrite = useAtomValue(serverEnvironment.botWorkspaceWrite.permissionAtom(env));
  const changed = !!draft && !file.fresh && draft.version !== read.data?.version;
  const path = file.fresh ? botWorkspaceChild(directory, name.trim()) : file.path;
  async function save(text: string | null) {
    if (busy || !canWrite || changed || !botWorkspaceTextFile(path)) return;
    setBusy(true);
    const result = await write({
      environmentId: env,
      input: {
        botId: bot.id,
        path,
        expectedVersion: draft?.version ?? read.data?.version ?? null,
        text,
      },
    });
    if (result._tag === "Failure") {
      setError(String(squashAtomCommandFailure(result)));
      read.refresh();
    } else close();
    setBusy(false);
  }
  return (
    <section className="grid gap-3">
      <div>
        <Button variant="ghost" onClick={close} disabled={busy}>
          <ArrowLeftIcon />
          {gt("Files")}
        </Button>
      </div>
      {file.fresh ? (
        <label className="grid gap-1">
          {gt("File name")}
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="topic.md"
            autoFocus
          />
        </label>
      ) : (
        <h2 className="break-all font-mono text-sm">{file.path}</h2>
      )}
      <Textarea
        aria-label={gt("File contents")}
        rows={10}
        value={draft?.text ?? read.data?.text ?? ""}
        disabled={!canWrite || busy || (!file.fresh && !read.data)}
        onChange={(e) =>
          setDraft({ text: e.target.value, version: draft?.version ?? read.data?.version ?? null })
        }
      />
      {changed && (
        <Button
          variant="outline"
          onClick={() => {
            setDraft(null);
            setError("");
            read.refresh();
          }}
        >
          {gt("Reload current version")}
        </Button>
      )}
      {canWrite && (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={
              busy ||
              changed ||
              (!file.fresh && !draft) ||
              (file.fresh && (!name.trim() || !botWorkspaceTextFile(path)))
            }
            onClick={() => void save(draft?.text ?? read.data?.text ?? "")}
          >
            {gt("Save")}
          </Button>
          {!file.fresh &&
            read.data &&
            !botWorkspaceProtectedFile(path) &&
            (confirmDelete ? (
              <>
                <Button
                  variant="destructive"
                  disabled={busy || changed}
                  onClick={() => void save(null)}
                >
                  {gt("Confirm deletion")}
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  {gt("Cancel")}
                </Button>
              </>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                {gt("Delete file")}
              </Button>
            ))}
        </div>
      )}
      {(error || read.error) && <p role="alert">{error || read.error}</p>}
    </section>
  );
}
export function BotFiles({ env, bot, initialFile }: FileProps) {
  const gt = useGT(),
    projects = useProjects();
  const [directory, setDirectory] = useState(""),
    [cursors, setCursors] = useState<string[]>([]),
    [file, setFile] = useState<Location | null>(
      initialFile ? { path: initialFile, fresh: false } : null,
    ),
    [error, setError] = useState("");
  const q = useEnvironmentQuery(
    serverEnvironment.botWorkspaceList({
      environmentId: env,
      input: { botId: bot.id, directory, after: cursors.at(-1) },
    }),
  );
  const canWrite = useAtomValue(serverEnvironment.botWorkspaceWrite.permissionAtom(env)),
    canOperate = useEnvironmentScope(env, AuthOrchestrationOperateScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const canOpen = canOperate && config?.availableEditors.includes("file-manager");
  const open = useAtomCommand(shellEnvironment.openInEditor);
  const { copyToClipboard } = useCopyToClipboard({ onError: (err) => setError(err.message) });
  const folder = (next: string) => {
    setDirectory(next);
    setCursors([]);
    setFile(null);
    setError("");
  };
  async function reveal(path: string, selectFile = false) {
    if (!q.data) return;
    const result = await open({
      environmentId: env,
      input: {
        cwd: path,
        editor: "file-manager",
        ...(selectFile && config?.shellRevealInFileManager ? { reveal: true } : {}),
      },
    });
    if (result._tag === "Failure") setError(String(squashAtomCommandFailure(result)));
  }
  if (file && (file.fresh || botWorkspaceTextFile(file.path)))
    return (
      <WorkspaceEditor
        key={file.path + String(file.fresh)}
        env={env}
        bot={bot}
        directory={directory}
        file={file}
        close={() => {
          setFile(null);
          q.refresh();
        }}
      />
    );
  return (
    <section className="grid gap-3">
      {q.data && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="break-all text-xs text-muted-foreground">{q.data.root}</code>
          <Button size="sm" variant="ghost" onClick={() => copyToClipboard(q.data!.root)}>
            {gt("Copy path")}
          </Button>
          {canOpen && (
            <Button size="sm" variant="outline" onClick={() => void reveal(q.data!.root)}>
              {gt("Open folder")}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {directory && (
          <Button
            variant="ghost"
            aria-label={gt("Parent folder")}
            onClick={() => folder(directory.split("/").slice(0, -1).join("/"))}
          >
            <ArrowLeftIcon />
          </Button>
        )}
        <h2 className="flex-1 break-all font-mono text-sm">{directory || gt("Files")}</h2>
        {canWrite && (
          <Button variant="outline" onClick={() => setFile({ path: "", fresh: true })}>
            {gt("New file")}
          </Button>
        )}
        <Button variant="ghost" onClick={() => q.refresh()}>
          {gt("Refresh")}
        </Button>
      </div>
      {q.data?.entries.map((entry) => {
        const path = botWorkspaceChild(directory, entry.name),
          label = entry.projectId
            ? (projects.find((p) => p.environmentId === env && p.id === entry.projectId)?.title ??
              entry.name)
            : entry.name;
        return (
          <button
            key={entry.name}
            type="button"
            className="flex items-center gap-2 border-b border-border py-2 text-left text-sm hover:text-primary"
            onClick={() =>
              entry.kind === "directory" ? folder(path) : setFile({ path, fresh: false })
            }
          >
            {entry.kind === "directory" ? (
              <FolderIcon className="size-4" />
            ) : (
              <FileTextIcon className="size-4" />
            )}
            {label}
          </button>
        );
      })}
      {file && !botWorkspaceTextFile(file.path) && q.data && (
        <div>
          <p className="break-all font-mono text-sm">{botWorkspaceChild(q.data.root, file.path)}</p>
          {canOpen && (
            <Button
              variant="ghost"
              onClick={() => void reveal(botWorkspaceChild(q.data!.root, file.path), true)}
            >
              {gt("Open in file manager")}
            </Button>
          )}
        </div>
      )}
      {q.data?.entries.length === 0 && (
        <p className="text-sm text-muted-foreground">{gt("Empty folder")}</p>
      )}
      <div className="flex gap-2">
        {cursors.length > 0 && (
          <Button variant="ghost" onClick={() => setCursors(cursors.slice(0, -1))}>
            {gt("Previous")}
          </Button>
        )}
        {q.data?.next && (
          <Button variant="ghost" onClick={() => setCursors([...cursors, q.data!.next!])}>
            {gt("Next")}
          </Button>
        )}
      </div>
      {q.data?.previousHomes.map((threadId) => (
        <Link
          key={threadId}
          to="/$environmentId/$threadId"
          params={{ environmentId: env, threadId }}
          className="text-sm underline"
        >
          {gt("Previous home chat")}
        </Link>
      ))}
      {(error || q.error) && <p role="alert">{error || q.error}</p>}
    </section>
  );
}

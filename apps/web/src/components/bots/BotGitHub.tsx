import { TextReviewSettings } from "./TextReviewSettings";
import { useAtomValue } from "@effect/atom-react";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  type BotGitHubBinding,
  type BotGitHubChange,
  type BotProfile,
  type EnvironmentId,
  ProjectId,
} from "@t3tools/contracts";
import * as Redacted from "effect/Redacted";
import { botCheckStatus } from "@t3tools/client-runtime/botWork";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { BotSelect } from "./BotSelect";
const failure = (r: AtomCommandResult<unknown, unknown>) =>
  r._tag === "Failure" ? String(squashAtomCommandFailure(r)) : "";
export function GitHubConnections({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    q = useEnvironmentQuery(
      serverEnvironment.botGitHubList({ environmentId: env, input: { botId: bot.id } }),
    );
  const can = useAtomValue(serverEnvironment.botGitHubConnect.permissionAtom(env)),
    connect = useAtomCommand(serverEnvironment.botGitHubConnect),
    change = useAtomCommand(serverEnvironment.botGitHubChange),
    endpoint = useAtomCommand(serverEnvironment.botGitHubWebhook);
  const projects = useProjects().filter(
      (p) => p.environmentId === env && bot.projectIds.includes(p.id),
    ),
    [pid, setPid] = useState<string>(projects.length === 1 ? projects[0]!.id : ""),
    [repo, setRepo] = useState(""),
    [app, setApp] = useState(""),
    [install, setInstall] = useState(""),
    [key, setKey] = useState<File | null>(null),
    [form, setForm] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const edit = async (b: BotGitHubBinding, action: (typeof BotGitHubChange.Type)["action"]) =>
    setErr(
      failure(
        await change({
          environmentId: env,
          input: { botId: bot.id, bindingId: b.id, expectedRevision: b.revision, action },
        }),
      ),
    );
  const copy = async (b: BotGitHubBinding, field: "url" | "secret") => {
    const r = await endpoint({ environmentId: env, input: { botId: bot.id, bindingId: b.id } });
    if (r._tag === "Failure") {
      setErr(failure(r));
      return;
    }
    try {
      await navigator.clipboard.writeText(
        field === "secret" ? Redacted.value(r.value.secret) : (r.value.url ?? r.value.path),
      );
      setErr(gt("Copied"));
    } catch {
      setErr(gt("Clipboard unavailable"));
    }
  };
  return (
    <section className="mt-3 grid gap-3 border-t pt-4">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">GitHub</h2>
        {can && (
          <Button variant="outline" onClick={() => setForm(!form)}>
            {form ? gt("Close") : gt("Connect repository")}
          </Button>
        )}
      </header>
      {q.data?.bindings.map((b) => (
        <div key={b.id} className="space-y-2 border-b pb-3">
          <div className="font-medium">{b.repository}</div>
          <div className="text-xs text-muted-foreground">
            {"@" + b.appSlug + "[bot]"} · {b.lastSync ?? gt("Waiting for first sync")}
          </div>
          {b.issue && <p role="status">{b.issue}</p>}
          <TextReviewSettings env={env} binding={b} />
          {can && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void edit(b, "sync")}>
                {gt("Sync now")}
              </Button>
              <Button
                variant="outline"
                onClick={() => void edit(b, b.enabled ? "pause" : "resume")}
              >
                {b.enabled ? gt("Pause") : gt("Resume")}
              </Button>
              <Button variant="outline" onClick={() => void copy(b, "url")}>
                {gt("Copy webhook address")}
              </Button>
              <Button variant="outline" onClick={() => void copy(b, "secret")}>
                {gt("Copy signing secret")}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void edit(b, b.autoPublish ? "disable_auto_publish" : "enable_auto_publish")
                }
              >
                {b.autoPublish
                  ? gt("Require confirmation before publishing")
                  : gt("Automatically publish after CI passes")}
              </Button>
              <Button variant="ghost" onClick={() => void edit(b, "disconnect")}>
                {gt("Disconnect")}
              </Button>
            </div>
          )}
        </div>
      ))}
      {can && form && (
        <form
          className="grid max-w-lg gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!key || !pid || busy) return;
            setBusy(true);
            try {
              const r = await connect({
                environmentId: env,
                input: {
                  botId: bot.id,
                  projectId: ProjectId.make(pid),
                  repository: repo.trim(),
                  appId: app.trim(),
                  installationId: install.trim(),
                  privateKey: Redacted.make(await key.text()),
                },
              });
              setErr(failure(r));
              if (r._tag === "Success") {
                setKey(null);
                setForm(false);
              }
            } catch (e) {
              setErr(String(e));
            }
            setBusy(false);
          }}
        >
          <BotSelect
            label={gt("Project")}
            value={pid}
            options={projects.map((p) => ({ value: p.id, label: p.title }))}
            onChange={setPid}
          />
          <label>
            {gt("GitHub repository")}
            <Input
              value={repo}
              placeholder="owner/repository"
              required
              onChange={(e) => setRepo(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              {gt("App ID")}
              <Input
                value={app}
                required
                pattern="[0-9]+"
                onChange={(e) => setApp(e.target.value)}
              />
            </label>
            <label>
              {gt("Installation ID")}
              <Input
                value={install}
                required
                pattern="[0-9]+"
                onChange={(e) => setInstall(e.target.value)}
              />
            </label>
          </div>
          <label>
            {gt("App private key (.pem)")}
            <Input
              type="file"
              accept=".pem"
              required
              onChange={(e) => setKey(e.target.files?.[0] ?? null)}
            />
          </label>
          <div>
            <Button type="submit" disabled={!pid || !key || busy}>
              {gt("Connect")}
            </Button>
          </div>
        </form>
      )}
      {(err || q.error) && <p role="status">{err || q.error}</p>}
    </section>
  );
}
export function GitHubReview({
  env,
  botId,
  itemId,
}: {
  env: EnvironmentId;
  botId: string;
  itemId: string;
}) {
  const gt = useGT(),
    ref = { botId, itemId },
    q = useEnvironmentQuery(serverEnvironment.botGitHubReview({ environmentId: env, input: ref }));
  const messages = useMessages();
  const canEdit = useAtomValue(serverEnvironment.botGitHubDraft.permissionAtom(env)),
    canPublish = useAtomValue(serverEnvironment.botGitHubPublish.permissionAtom(env));
  const save = useAtomCommand(serverEnvironment.botGitHubDraft),
    publish = useAtomCommand(serverEnvironment.botGitHubPublish);
  const [draft, setDraft] = useState<{
      text: string;
      rev: number;
      base: string;
      head: string;
    } | null>(null),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const r = q.data?.review;
  if (!r) return null;
  const rev = { ...ref, baseSha: r.baseSha, headSha: r.headSha, draftRevision: r.draftRevision };
  const fresh =
    !draft ||
    (draft.rev === r.draftRevision && draft.base === r.baseSha && draft.head === r.headSha);
  return (
    <section className="grid gap-2 border-t pt-3">
      <a
        className="font-medium underline"
        href={"https://github.com/" + r.repository + "/pull/" + r.number}
        target="_blank"
        rel="noreferrer"
      >
        {r.repository} #{r.number}
      </a>
      <p className="text-xs text-muted-foreground">
        {gt("CI")} · {botCheckStatus(r.checks, messages)} ·{" "}
        <code>
          {r.baseSha.slice(0, 9)}…{r.headSha.slice(0, 9)}
        </code>
      </p>
      {r.publisher && (
        <p className="text-sm text-muted-foreground">
          {gt("Posting as {account}", { account: r.publisher + "[bot]" })}
        </p>
      )}
      <label>
        {gt("GitHub comment draft")}
        <Textarea
          value={draft?.text ?? r.draft}
          disabled={!canEdit || r.closed || r.publishState !== "draft"}
          onChange={(e) =>
            setDraft((old) => ({
              text: e.target.value,
              rev: old?.rev ?? r.draftRevision,
              base: old?.base ?? r.baseSha,
              head: old?.head ?? r.headSha,
            }))
          }
        />
      </label>
      {!fresh && (
        <Button variant="outline" onClick={() => setDraft(null)}>
          {gt("Load current draft")}
        </Button>
      )}
      <div className="flex flex-wrap gap-2">
        {draft && canEdit && (
          <Button
            variant="outline"
            disabled={!fresh || !draft.text.trim() || busy}
            onClick={async () => {
              setBusy(true);
              const result = await save({
                environmentId: env,
                input: { ...rev, text: draft.text },
              });
              setErr(failure(result));
              setBusy(false);
              if (result._tag === "Success") setDraft(null);
            }}
          >
            {gt("Save draft")}
          </Button>
        )}
        {canPublish && r.publisher && !r.commentUrl && (
          <Button
            disabled={busy || !!draft || (!r.unconfirmed && (!r.draft || r.closed))}
            onClick={async () => {
              setBusy(true);
              const result = await publish({ environmentId: env, input: rev });
              setBusy(false);
              setErr(failure(result));
            }}
          >
            {r.unconfirmed ? gt("Check published comment") : gt("Publish to GitHub")}
          </Button>
        )}
        {r.commentUrl && (
          <a className="underline" href={r.commentUrl} rel="noreferrer" target="_blank">
            {gt("Open published comment")}
          </a>
        )}
      </div>
      {r.history.length > 0 && (
        <details>
          <summary>{gt("Previous reviews")}</summary>
          {r.history.map((h) => (
            <section key={h.at + h.headSha} className="border-t py-2">
              <code>{h.headSha}</code>
              <p className="whitespace-pre-wrap">{h.draft}</p>
              {h.commentUrl && (
                <a href={h.commentUrl} target="_blank" rel="noreferrer">
                  {gt("Open published comment")}
                </a>
              )}
            </section>
          ))}
        </details>
      )}
      {err && <p role="alert">{err}</p>}
    </section>
  );
}

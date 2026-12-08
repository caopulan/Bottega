import { OpenClawTranscript } from "./OpenClawTranscript";
import {
  openClawAllows,
  type OpenClawFile,
  type OpenClawFileInput,
  type OpenClawJob,
  type OpenClawRunHistoryInput,
  type OpenClawRunRef,
  type OpenClawSchedule,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import {
  CalendarClockIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  PlusIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Textarea } from "../../ui/textarea";
import { BotSelect } from "../BotSelect";
import { ClawNotice, ClawPages, ClawTime, useClawMutation, type AgentTarget } from "./shared";

type Target = AgentTarget & { scopes: readonly string[] };
type FileType = typeof OpenClawFileInput.Type.file;
type Snapshot = typeof OpenClawFile.Type;
type Job = typeof OpenClawJob.Type;
type Schedule = typeof OpenClawSchedule.Type;

function AgentFile({ target, file }: { target: Target; file: FileType }) {
  const title = file.kind === "memory" ? "MEMORY.md" : "SKILL.md";
  const gt = useGT();
  const data = useEnvironmentQuery(
    serverEnvironment.openClawFile({ environmentId: target.env, input: { ...target.agent, file } }),
  );
  const change = useClawMutation(target.env, serverEnvironment.openClawManage, {
    kind: "saveFile",
  });
  const [draft, setDraft] = useState<{ base: Snapshot; text: string } | null>(null);
  const current = data.data;
  const allowed =
    change.allowed && openClawAllows(target.scopes, "admin") && current?.editable === true;
  const conflict =
    draft !== null &&
    current !== null &&
    (draft.base.revision !== current.revision || draft.base.workspace !== current.workspace);
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
          <FileTextIcon className="size-4" />
          {title}
        </h2>
        {!draft && allowed && current && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDraft({ base: current, text: current.content })}
          >
            {gt("Edit")}
          </Button>
        )}
      </div>
      <ClawNotice message={data.error || change.error || (!current ? gt("Loading…") : null)} />
      {draft ? (
        <>
          <Textarea
            aria-label={title}
            rows={14}
            maxLength={128000}
            value={draft.text}
            disabled={change.busy}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          />
          {conflict && current && (
            <div className="flex flex-wrap items-center gap-2">
              <ClawNotice
                message={gt("This file changed on OpenClaw. Reload to edit its latest version.")}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDraft({ base: current, text: current.content })}
              >
                {gt("Reload file")}
              </Button>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={
                !allowed ||
                conflict ||
                change.busy ||
                !!data.error ||
                draft.text === draft.base.content
              }
              onClick={() =>
                void change.submit(
                  {
                    kind: "saveFile",
                    ...target.agent,
                    file,
                    workspace: draft.base.workspace,
                    revision: draft.base.revision,
                    content: draft.text,
                  },
                  () => setDraft(null),
                )
              }
            >
              {gt("Save")}
            </Button>
            <Button size="sm" variant="ghost" disabled={change.busy} onClick={() => setDraft(null)}>
              {gt("Cancel")}
            </Button>
          </div>
        </>
      ) : (
        current &&
        (current.content ? (
          <pre className="overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/20 px-3 py-3 font-mono text-sm">
            {current.content}
          </pre>
        ) : (
          <ClawNotice message={gt("This file is empty.")} />
        ))
      )}
    </section>
  );
}

function AgentSkills({ target }: { target: Target }) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.openClawSkills({ environmentId: target.env, input: target.agent }),
  );
  const change = useClawMutation(target.env, serverEnvironment.openClawManage);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const available = change.allowed && openClawAllows(target.scopes, "admin");
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">{gt("Skills")}</h2>
      <Input
        aria-label={gt("Search skills")}
        placeholder={gt("Search skills")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {query.data?.customSelection !== undefined && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            {query.data.customSelection ? gt("Custom skill selection") : gt("Inherited skills")}
          </span>
          {query.data.customSelection && available && (
            <Button
              size="xs"
              variant="outline"
              disabled={!change.online || change.busy}
              onClick={() => void change.submit({ ...target.agent, kind: "inheritSkills" })}
            >
              {gt("Restore inherited skills")}
            </Button>
          )}
        </div>
      )}
      <ClawNotice
        message={
          query.error ||
          change.error ||
          (!query.data
            ? gt("Loading…")
            : query.data.skills.length === 0
              ? gt("No skills found.")
              : null)
        }
      />
      {query.data?.skills
        .filter((skill) =>
          (skill.name + " " + skill.description)
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
        .map((skill) => (
          <div key={skill.key} className="divide-y divide-border rounded-xl border border-border">
            <div className="flex items-start gap-3 p-3">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-start gap-2 text-start"
                aria-expanded={selected === skill.key}
                onClick={() => setSelected(selected === skill.key ? null : skill.key)}
              >
                {selected === skill.key ? (
                  <ChevronDownIcon className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <ChevronRightIcon className="mt-0.5 size-4 shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{skill.name}</span>
                  {skill.description && (
                    <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {skill.description}
                    </span>
                  )}
                </span>
              </button>
              {available ? (
                <Button
                  variant="outline"
                  size="xs"
                  disabled={change.busy || !!query.error}
                  onClick={() =>
                    void change.submit({
                      kind: "enableSkill",
                      ...target.agent,
                      key: skill.key,
                      enabled: !skill.enabled,
                    })
                  }
                >
                  {skill.enabled ? gt("Disable") : gt("Enable")}
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {skill.enabled ? gt("Enabled") : gt("Disabled")}
                </span>
              )}
            </div>
            {selected === skill.key && (
              <div className="p-3">
                <AgentFile target={target} file={{ kind: "skill", key: skill.key }} />
              </div>
            )}
          </div>
        ))}
    </section>
  );
}

export function OpenClawFiles({ view, ...target }: Target & { view: "memory" | "skills" }) {
  return view === "skills" ? (
    <AgentSkills target={target} />
  ) : (
    <AgentFile target={target} file={{ kind: "memory" }} />
  );
}

function editableSchedule(job?: Job): Schedule {
  if (job && job.schedule.kind !== "other") return job.schedule;
  return {
    kind: "cron",
    expr: "0 9 * * *",
    tz: new Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

function localDate(iso: string) {
  const d = new Date(iso);
  return Number.isFinite(d.valueOf())
    ? new Date(d.valueOf() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
    : "";
}

function NewOrEditJob({
  target,
  job,
  close,
}: {
  target: Target;
  job?: Job | undefined;
  close: () => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(job?.name ?? "");
  const [prompt, setPrompt] = useState(job?.prompt ?? "");
  const initial = editableSchedule(job);
  const [kind, setKind] = useState<Schedule["kind"]>(initial.kind);
  const [expr, setExpr] = useState(initial.kind === "cron" ? initial.expr : "0 9 * * *");
  const [zone, setZone] = useState(
    initial.kind === "cron"
      ? (initial.tz ?? "")
      : new Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [minutes, setMinutes] = useState(
    initial.kind === "every" ? String(initial.everyMs / 60_000) : "60",
  );
  const [date, setDate] = useState(initial.kind === "at" ? localDate(initial.at) : "");
  const [requestId, setRequestId] = useState(randomUUID);
  const action = useClawMutation(target.env, serverEnvironment.openClawManage);
  const instant =
    initial.kind === "at" && date === localDate(initial.at) ? new Date(initial.at) : new Date(date);
  const schedule: Schedule | null =
    kind === "cron"
      ? expr.trim()
        ? { kind, expr: expr.trim(), ...(zone.trim() ? { tz: zone.trim() } : {}) }
        : null
      : kind === "every"
        ? Number.isSafeInteger(Math.round(Number(minutes) * 60_000)) &&
          Number(minutes) > 0 &&
          Math.round(Number(minutes) * 60_000) > 0
          ? { kind, everyMs: Math.round(Number(minutes) * 60_000) }
          : null
        : Number.isFinite(instant.valueOf())
          ? { kind: "at", at: instant.toISOString() }
          : null;
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !action.busy) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{job ? gt("Edit automation") : gt("New automation")}</DialogTitle>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col"
          onChange={() => setRequestId(randomUUID())}
          onSubmit={(e) => {
            e.preventDefault();
            if (!schedule || !prompt.trim() || !name.trim()) return;
            const fields = { ...target.agent, name: name.trim(), prompt: prompt.trim(), schedule };
            void action.submit(
              job
                ? { kind: "editJob", ...fields, jobId: job.id, revision: job.revision }
                : { kind: "createJob", ...fields, requestId },
              close,
            );
          }}
        >
          <DialogPanel>
            <div className="grid gap-3">
              <fieldset disabled={action.busy} className="grid gap-3">
                <label className="grid gap-1 text-sm">
                  {gt("Name")}
                  <Input
                    required
                    maxLength={180}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  {gt("Prompt")}
                  <Textarea
                    required
                    maxLength={32000}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  {gt("Schedule")}
                  <BotSelect
                    label={gt("Schedule")}
                    value={kind}
                    options={[
                      { value: "cron", label: gt("Cron expression") },
                      { value: "every", label: gt("Fixed interval") },
                      { value: "at", label: gt("Once") },
                    ]}
                    onChange={(v) => {
                      if (v === "cron" || v === "every" || v === "at") {
                        setKind(v);
                        setRequestId(randomUUID());
                      }
                    }}
                  />
                </label>
                {kind === "cron" ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm">
                      {gt("Cron expression")}
                      <Input
                        required
                        font="mono"
                        maxLength={256}
                        placeholder="0 9 * * *"
                        value={expr}
                        onChange={(e) => setExpr(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      {gt("Time zone")}
                      <Input
                        maxLength={128}
                        placeholder={new Intl.DateTimeFormat().resolvedOptions().timeZone}
                        value={zone}
                        onChange={(e) => setZone(e.target.value)}
                      />
                    </label>
                  </div>
                ) : kind === "every" ? (
                  <label className="grid gap-1 text-sm">
                    {gt("Interval in minutes")}
                    <Input
                      type="number"
                      step="any"
                      min="0.000017"
                      required
                      value={minutes}
                      onChange={(e) => setMinutes(e.target.value)}
                    />
                  </label>
                ) : (
                  <label className="grid gap-1 text-sm">
                    {gt("Local date and time")}
                    <Input
                      type="datetime-local"
                      step="1"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                )}
              </fieldset>
              <ClawNotice message={action.error} />
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={action.busy} onClick={close}>
              {gt("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={
                !action.allowed || action.busy || !schedule || !name.trim() || !prompt.trim()
              }
            >
              {gt("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function RunTranscript({
  target,
  input,
  close,
}: {
  target: Target;
  input: typeof OpenClawRunHistoryInput.Type;
  close: () => void;
}) {
  const gt = useGT();
  const [pages, setPages] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const query = useEnvironmentQuery(
    serverEnvironment.openClawRunHistory({
      environmentId: target.env,
      input: { ...input, ...(cursor ? { cursor } : {}) },
    }),
  );
  return (
    <section className="grid gap-3 border-t border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{gt("Transcript")}</h4>
        <Button size="xs" variant="ghost" onClick={close}>
          {gt("Close")}
        </Button>
      </div>
      <ClawNotice
        message={
          query.error ||
          (!query.data
            ? gt("Loading…")
            : !query.data.messages.length
              ? gt("No messages yet.")
              : null)
        }
      />
      {query.data && (
        <OpenClawTranscript environmentId={target.env} messages={query.data.messages} />
      )}
      <div className="flex gap-2">
        {pages.length > 0 && (
          <Button size="xs" variant="ghost" onClick={() => setPages(pages.slice(0, -1))}>
            {gt("Previous")}
          </Button>
        )}
        {query.data?.nextCursor && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              if (query.data?.nextCursor) setPages([...pages, query.data.nextCursor]);
            }}
          >
            {gt("Next")}
          </Button>
        )}
      </div>
    </section>
  );
}

function JobHistory({ target, id }: { target: Target; id: string }) {
  const gt = useGT();
  const [selected, setSelected] = useState<typeof OpenClawRunRef.Type | null>(null);
  const [offset, setOffset] = useState(0);
  const query = useEnvironmentQuery(
    selected
      ? null
      : serverEnvironment.openClawRuns({
          environmentId: target.env,
          input: { ...target.agent, jobId: id, offset },
        }),
  );
  if (selected)
    return (
      <RunTranscript
        target={target}
        input={{ ...target.agent, jobId: id, run: selected }}
        close={() => setSelected(null)}
      />
    );
  return (
    <div className="grid gap-2 border-t border-border p-3">
      <ClawNotice
        message={
          query.error ||
          (!query.data ? gt("Loading…") : query.data.runs.length === 0 ? gt("No runs yet.") : null)
        }
      />
      {query.data?.runs.map((run) => (
        <div
          key={run.id ?? JSON.stringify([run.at, run.sessionKey, run.status])}
          className="grid gap-1 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <ClawTime at={run.at} />
            <span>{run.status}</span>
            {run.history && (
              <Button size="xs" variant="ghost" onClick={() => setSelected(run.history ?? null)}>
                {gt("Transcript")}
              </Button>
            )}
          </div>
          {run.summary && <p className="whitespace-pre-wrap break-words text-sm">{run.summary}</p>}
        </div>
      ))}
      <ClawPages
        size={20}
        offset={offset}
        hasMore={query.data?.hasMore ?? false}
        setOffset={setOffset}
      />
    </div>
  );
}

export function OpenClawJobsView(target: Target & { headerAction?: ReactNode }) {
  const gt = useGT();
  const [offset, setOffset] = useState(0);
  const query = useEnvironmentQuery(
    serverEnvironment.openClawJobs({
      environmentId: target.env,
      input: { ...target.agent, offset, limit: 20 },
    }),
  );
  const action = useClawMutation(target.env, serverEnvironment.openClawManage);
  const can = action.allowed && openClawAllows(target.scopes, "cron");
  const [edit, setEdit] = useState<Job | "new" | null>(null);
  const [remove, setRemove] = useState<Job | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  return (
    <section className="grid gap-3">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{gt("Scheduled tasks")}</h2>
        <div className="flex shrink-0 items-center gap-1">
          {target.headerAction}
          {can && (
            <Button size="sm" onClick={() => setEdit("new")}>
              <PlusIcon />
              {gt("New automation")}
            </Button>
          )}
        </div>
      </header>
      <ClawNotice
        message={
          query.error ||
          action.error ||
          (!query.data
            ? gt("Loading…")
            : query.data.jobs.length === 0
              ? gt("No automations yet.")
              : null)
        }
      />
      {query.data?.jobs.map((job) => (
        <section key={job.id} className="rounded-xl border border-border">
          <div className="grid gap-2 p-3">
            <div className="flex items-center gap-2">
              <CalendarClockIcon className="size-4 text-muted-foreground" />
              <h3 className="min-w-0 flex-1 break-words text-sm font-semibold">{job.name}</h3>
              <span className="text-xs text-muted-foreground">
                {job.enabled ? gt("Enabled") : gt("Paused")}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>
                {job.schedule.kind === "cron" ? (
                  [job.schedule.expr, job.schedule.tz].filter(Boolean).join(" · ")
                ) : job.schedule.kind === "every" ? (
                  gt("Every {minutes} min", { minutes: job.schedule.everyMs / 60_000 })
                ) : job.schedule.kind === "at" ? (
                  <ClawTime at={Date.parse(job.schedule.at)} />
                ) : (
                  job.schedule.label
                )}
              </span>
              {job.nextRunAt !== null && (
                <span>
                  {gt("Next run")} · <ClawTime at={job.nextRunAt} />
                </span>
              )}
              {job.status && <span>{job.status}</span>}
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                size="xs"
                variant="ghost"
                aria-expanded={history === job.id}
                onClick={() => setHistory(history === job.id ? null : job.id)}
              >
                {gt("Run history")}
              </Button>
              {can && (
                <>
                  {job.editable && (
                    <Button size="xs" variant="outline" onClick={() => setEdit(job)}>
                      {gt("Edit")}
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() =>
                      void action.submit({
                        kind: "enableJob",
                        ...target.agent,
                        jobId: job.id,
                        revision: job.revision,
                        enabled: !job.enabled,
                      })
                    }
                  >
                    {job.enabled ? gt("Pause") : gt("Enable")}
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setRemove(job)}>
                    {gt("Delete")}
                  </Button>
                </>
              )}
            </div>
          </div>
          {history === job.id && <JobHistory target={target} id={job.id} />}
        </section>
      ))}
      <ClawPages
        size={20}
        offset={offset}
        hasMore={query.data?.hasMore ?? false}
        setOffset={setOffset}
      />
      {edit && (
        <NewOrEditJob
          target={target}
          job={edit === "new" ? undefined : edit}
          close={() => setEdit(null)}
        />
      )}
      {remove && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v && !action.busy) setRemove(null);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>{gt("Delete {name}?", { name: remove.name })}</DialogTitle>
            </DialogHeader>
            {action.error ? (
              <DialogPanel>
                <ClawNotice message={action.error} />
              </DialogPanel>
            ) : null}
            <DialogFooter>
              <Button variant="ghost" disabled={action.busy} onClick={() => setRemove(null)}>
                {gt("Cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={action.busy}
                onClick={() =>
                  void action.submit(
                    {
                      kind: "removeJob",
                      ...target.agent,
                      jobId: remove.id,
                      revision: remove.revision,
                    },
                    () => setRemove(null),
                  )
                }
              >
                {gt("Delete")}
              </Button>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      )}
    </section>
  );
}

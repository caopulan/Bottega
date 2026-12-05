import { useAtomValue } from "@effect/atom-react";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawJob,
  type OpenClawRunHistoryInput,
  type OpenClawRunRef,
  type OpenClawSchedule,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Platform, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Field, Loading, Notice, Pages, useOpenClawCommand, type AgentRef } from "./controls";

type Job = typeof OpenClawJob.Type;
type Schedule = typeof OpenClawSchedule.Type;

function JobForm({
  env,
  target,
  initial,
  close,
}: {
  env: EnvironmentId;
  target: AgentRef;
  initial: Job | null;
  close: () => void;
}) {
  const gt = useGT(),
    command = useOpenClawCommand(env, serverEnvironment.openClawManage);
  const basis = initial?.schedule;
  const [name, setName] = useState(initial?.name ?? "");
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [kind, setKind] = useState<Schedule["kind"]>(
    basis && basis.kind !== "other" ? basis.kind : "cron",
  );
  const [expr, setExpr] = useState(basis?.kind === "cron" ? basis.expr : "0 9 * * *");
  const [zone, setZone] = useState(
    basis?.kind === "cron"
      ? (basis.tz ?? "")
      : new Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [minutes, setMinutes] = useState(
    basis?.kind === "every" ? String(basis.everyMs / 60_000) : "60",
  );
  const [at, setAt] = useState(() =>
    basis?.kind === "at" ? new Date(basis.at) : new Date(Date.now() + 3_600_000),
  );
  const [picker, setPicker] = useState<"date" | "time" | null>(null);
  const request = useRef<{ key: string; id: string } | null>(null);
  const key = JSON.stringify([name, prompt, kind, expr, zone, minutes, at.getTime()]);
  let schedule: Schedule | null = null;
  if (kind === "cron" && expr.trim())
    schedule = { kind, expr: expr.trim(), ...(zone.trim() ? { tz: zone.trim() } : {}) };
  if (
    kind === "every" &&
    minutes.trim() &&
    Number.isSafeInteger(Math.round(Number(minutes) * 60_000)) &&
    Number(minutes) > 0
  )
    schedule = { kind, everyMs: Math.round(Number(minutes) * 60_000) };
  if (kind === "at" && Number.isFinite(at.getTime())) schedule = { kind, at: at.toISOString() };
  const labels = { cron: gt("Cron"), every: gt("Interval"), at: gt("Once") };
  return (
    <View className="gap-2 rounded-xl border border-border p-3">
      <Field label={gt("Name")} maxLength={180} value={name} onChangeText={setName} />
      <Field
        label={gt("Instructions")}
        multiline
        maxLength={32_000}
        value={prompt}
        onChangeText={setPrompt}
      />
      <SegmentedControl
        selected={kind}
        onSelect={setKind}
        options={
          [
            { value: "cron", label: labels.cron },
            { value: "every", label: labels.every },
            { value: "at", label: labels.at },
          ] as const
        }
      />
      {kind === "cron" ? (
        <>
          <Field
            label={gt("Cron expression")}
            value={expr}
            onChangeText={setExpr}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Field
            label={gt("Time zone")}
            value={zone}
            onChangeText={setZone}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </>
      ) : kind === "every" ? (
        <Field
          label={gt("Interval in minutes")}
          keyboardType="decimal-pad"
          value={minutes}
          onChangeText={setMinutes}
        />
      ) : (
        <>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={at.toLocaleDateString()}
              accessibilityLabel={gt("Choose date")}
              onPress={() => setPicker(picker === "date" ? null : "date")}
            />
            <Button
              label={at.toLocaleTimeString()}
              accessibilityLabel={gt("Choose time")}
              onPress={() => setPicker(picker === "time" ? null : "time")}
            />
          </View>
          {picker && (
            <DateTimePicker
              value={at}
              mode={picker}
              display={Platform.OS === "ios" ? "spinner" : "default"}
              onDismiss={() => setPicker(null)}
              onValueChange={(_, v) => {
                const date = new Date(at);
                if (picker === "date") date.setFullYear(v.getFullYear(), v.getMonth(), v.getDate());
                else date.setHours(v.getHours(), v.getMinutes(), 0, 0);
                setAt(date);
                if (Platform.OS === "android") setPicker(null);
              }}
            />
          )}
        </>
      )}
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={gt("Save")}
          tone="primary"
          loading={command.busy}
          disabled={!command.online || !name.trim() || !prompt.trim() || !schedule}
          onPress={() => {
            if (!schedule) return;
            const data = { ...target, name: name.trim(), prompt: prompt.trim(), schedule };
            if (initial)
              void command.run(
                { ...data, kind: "editJob", jobId: initial.id, revision: initial.revision },
                close,
              );
            else {
              if (request.current?.key !== key) request.current = { key, id: uuidv4() };
              void command.run(
                { ...data, kind: "createJob", requestId: request.current.id },
                close,
              );
            }
          }}
        />
        <Button label={gt("Cancel")} disabled={command.busy} onPress={close} />
      </View>
      <Notice text={command.error} />
    </View>
  );
}

function RunTranscript({
  env,
  input,
  close,
}: {
  env: EnvironmentId;
  input: typeof OpenClawRunHistoryInput.Type;
  close: () => void;
}) {
  const gt = useGT();
  const [pages, setPages] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const q = useEnvironmentQuery(
    serverEnvironment.openClawRunHistory({
      environmentId: env,
      input: { ...input, ...(cursor ? { cursor } : {}) },
    }),
  );
  const roles = {
    user: gt("You"),
    assistant: gt("Assistant"),
    tool: gt("Tool"),
    system: gt("System"),
  };
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <AppText className="font-t3-semibold">{gt("Transcript")}</AppText>
        <Button label={gt("Close")} onPress={close} />
      </View>
      {!q.data ? (
        <Loading error={q.error} retry={q.refresh} />
      ) : (
        <>
          {!q.data.messages.length && <Notice text={gt("No messages yet.")} />}
          {q.data.messages.map((m) => (
            <View key={m.id} className="gap-1">
              <AppText className="font-t3-medium text-xs text-foreground-muted">
                {roles[m.role]}
              </AppText>
              <AppText selectable>{m.text}</AppText>
            </View>
          ))}
          <View className="flex-row flex-wrap gap-2">
            {pages.length > 0 && (
              <Button label={gt("Previous")} onPress={() => setPages(pages.slice(0, -1))} />
            )}
            {q.data.nextCursor && (
              <Button
                label={gt("Next")}
                onPress={() => {
                  if (q.data?.nextCursor) setPages([...pages, q.data.nextCursor]);
                }}
              />
            )}
          </View>
        </>
      )}
    </View>
  );
}

function JobRuns({ env, target, job }: { env: EnvironmentId; target: AgentRef; job: Job }) {
  const gt = useGT(),
    [selected, setSelected] = useState<typeof OpenClawRunRef.Type | null>(null),
    [offsets, setOffsets] = useState([0]);
  const offset = offsets.at(-1) ?? 0;
  const q = useEnvironmentQuery(
    selected
      ? null
      : serverEnvironment.openClawRuns({
          environmentId: env,
          input: { ...target, jobId: job.id, offset },
        }),
  );
  if (selected)
    return (
      <RunTranscript
        env={env}
        input={{ ...target, jobId: job.id, run: selected }}
        close={() => setSelected(null)}
      />
    );
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />;
  return (
    <View className="gap-2">
      {!q.data.runs.length && <Notice text={gt("No runs yet.")} />}
      {q.data.runs.map((r) => (
        <View
          key={r.id ?? JSON.stringify([r.at, r.sessionKey, r.status, r.summary])}
          className="gap-1 border-l border-border pl-3"
        >
          <AppText className="text-xs text-foreground-muted">
            {new Date(r.at).toLocaleString()} · {r.status}
          </AppText>
          {!!r.summary && <AppText selectable>{r.summary}</AppText>}
          {r.history && (
            <Button label={gt("Transcript")} onPress={() => setSelected(r.history ?? null)} />
          )}
        </View>
      ))}
      <View className="flex-row flex-wrap gap-2">
        {offsets.length > 1 && (
          <Button label={gt("Previous")} onPress={() => setOffsets(offsets.slice(0, -1))} />
        )}
        {q.data.hasMore && q.data.runs.length > 0 && (
          <Button
            label={gt("Next")}
            onPress={() => {
              if (q.data) setOffsets([...offsets, offset + q.data.runs.length]);
            }}
          />
        )}
      </View>
    </View>
  );
}

export function OpenClawJobsView({
  env,
  target,
  scopes,
}: {
  env: EnvironmentId;
  target: AgentRef;
  scopes: readonly string[];
}) {
  const gt = useGT(),
    [offset, setOffset] = useState(0),
    [edit, setEdit] = useState<Job | "new" | null>(null),
    [runs, setRuns] = useState<string | null>(null);
  const canManage =
    useAtomValue(serverEnvironment.openClawManage.permissionAtom(env)) &&
    openClawAllows(scopes, "cron");
  const command = useOpenClawCommand(env, serverEnvironment.openClawManage);
  const q = useEnvironmentQuery(
    serverEnvironment.openClawJobs({ environmentId: env, input: { ...target, offset, limit: 25 } }),
  );
  const close = () => {
    setEdit(null);
    q.refresh();
  };
  if (edit && canManage)
    return (
      <JobForm env={env} target={target} initial={edit === "new" ? null : edit} close={close} />
    );
  return (
    <>
      {canManage && (
        <Button
          label={gt("New scheduled task")}
          icon="plus"
          tone="primary"
          onPress={() => setEdit("new")}
        />
      )}
      <Notice text={command.error} />
      {!q.data ? (
        <Loading error={q.error} retry={q.refresh} />
      ) : (
        <>
          {!q.data.jobs.length && <Notice text={gt("No scheduled tasks.")} />}
          {q.data.jobs.map((job) => (
            <View key={job.id} className="gap-2 border-b border-border pb-3">
              <View className="flex-row items-center gap-2">
                <AppText className="flex-1 font-t3-semibold">{job.name}</AppText>
                <AppText className="text-xs text-foreground-muted">
                  {job.enabled ? gt("Enabled") : gt("Paused")}
                </AppText>
              </View>
              <AppText className="text-sm text-foreground-muted">
                {job.schedule.kind === "cron"
                  ? [job.schedule.expr, job.schedule.tz].filter(Boolean).join(" · ")
                  : job.schedule.kind === "at"
                    ? new Date(job.schedule.at).toLocaleString()
                    : job.schedule.kind === "other"
                      ? job.schedule.label
                      : gt("Every {minutes} min", {
                          minutes: String(job.schedule.everyMs / 60_000),
                        })}
              </AppText>
              {!!job.nextRunAt && (
                <Notice
                  text={gt("Next run {time}", { time: new Date(job.nextRunAt).toLocaleString() })}
                />
              )}
              {!!job.status && <Notice text={job.status} />}
              <View className="flex-row flex-wrap gap-1">
                <Button
                  label={gt("Runs")}
                  onPress={() => setRuns(runs === job.id ? null : job.id)}
                />
                {canManage && (
                  <>
                    {job.editable && <Button label={gt("Edit")} onPress={() => setEdit(job)} />}
                    <Button
                      label={job.enabled ? gt("Pause") : gt("Resume")}
                      disabled={command.busy || !command.online}
                      onPress={() =>
                        void command.run(
                          {
                            ...target,
                            kind: "enableJob",
                            jobId: job.id,
                            revision: job.revision,
                            enabled: !job.enabled,
                          },
                          () => q.refresh(),
                        )
                      }
                    />
                    <Button
                      tone="danger"
                      label={gt("Delete")}
                      disabled={command.busy || !command.online}
                      onPress={() =>
                        Dialog.confirm({
                          title: gt("Delete {name}?", { name: job.name }),
                          confirmText: gt("Delete"),
                          destructive: true,
                          onConfirm: () =>
                            void command.run(
                              {
                                ...target,
                                kind: "removeJob",
                                jobId: job.id,
                                revision: job.revision,
                              },
                              () => q.refresh(),
                            ),
                        })
                      }
                    />
                  </>
                )}
              </View>
              {runs === job.id && <JobRuns env={env} target={target} job={job} />}
            </View>
          ))}
          <Pages offset={offset} size={25} hasMore={q.data.hasMore} change={setOffset} />
        </>
      )}
    </>
  );
}

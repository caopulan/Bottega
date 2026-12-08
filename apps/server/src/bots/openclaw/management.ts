// @effect-diagnostics nodeBuiltinImport:off -- The Gateway protocol uses SHA-256 identities and host-independent path semantics.
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import {
  OpenClawError,
  OpenClawSchedule,
  type OpenClawAgentRef,
  type OpenClawFile,
  type OpenClawFileInput,
  type OpenClawJob,
  type OpenClawJobs,
  type OpenClawJobsInput,
  type OpenClawManage,
  type OpenClawRuns,
  type OpenClawRunsInput,
  type OpenClawRunHistoryInput,
  type OpenClawSkills,
} from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { readRecordedHistory } from "./conversations.ts";
import { flag, integer, invalid, read, readRoster, text, type GatewayRequest } from "./wire.ts";

const isOpenClawError = Schema.is(OpenClawError);
const WireJob = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  agentId: text,
  sessionKey: text,
  enabled: Schema.Boolean,
  configRevision: Schema.String,
  payload: Schema.Struct({ kind: Schema.String, message: text, text }),
  schedule: Schema.Struct({
    kind: Schema.String,
    at: text,
    expr: text,
    tz: text,
    everyMs: integer,
    anchorMs: integer,
    staggerMs: integer,
  }),
  state: Schema.optional(
    Schema.Struct({ nextRunAtMs: integer, lastRunStatus: text, lastStatus: text }),
  ),
  nextRunAtMs: integer,
  lastRunStatus: text,
});
const DeclarationPage = Schema.Struct({
  jobs: Schema.Array(Schema.Struct({ declarationKey: text, agentId: text })),
  hasMore: Schema.Boolean,
  nextOffset: integer,
});
type CreateJob = Extract<typeof OpenClawManage.Type, { kind: "createJob" }>;
function declarationKey(input: CreateJob) {
  return (
    "t3-" +
    NodeCrypto.createHash("sha256")
      .update(JSON.stringify([input.agentId, input.requestId]))
      .digest("hex")
  );
}
const JobPage = Schema.Struct({ jobs: Schema.Array(WireJob), hasMore: flag });
const RunPage = Schema.Struct({
  entries: Schema.Array(
    Schema.Struct({
      ts: Schema.Number,
      jobId: Schema.String,
      status: text,
      summary: text,
      error: text,
      sessionKey: text,
      runId: text,
      runAtMs: integer,
    }),
  ),
  hasMore: flag,
});
const Memory = Schema.Struct({
  agentId: Schema.String,
  workspace: Schema.String,
  file: Schema.Struct({
    name: Schema.String,
    missing: Schema.Boolean,
    expectedAbsent: flag,
    hash: text,
    content: text,
  }),
});
const Entry = Schema.Struct({
  skillKey: Schema.String,
  name: Schema.String,
  description: Schema.String,
  source: Schema.String,
  filePath: Schema.String,
  blockedByAgentFilter: flag,
  disabled: flag,
  blockedByAllowlist: flag,
});
const SkillReport = Schema.Struct({
  workspaceDir: Schema.String,
  agentId: text,
  skills: Schema.Array(Entry),
});
const SkillBody = Schema.Struct({ path: Schema.String, content: Schema.String });
const Source = Schema.Struct({
  workspaceId: Schema.String,
  root: Schema.NullOr(Schema.String),
  fileRoot: Schema.NullOr(Schema.String),
});
const WorkspaceSessions = Schema.Struct({
  sessions: Schema.Array(Schema.Struct({ key: Schema.String, workspaceDir: text })),
});
const SessionFile = Schema.Struct({
  sessionKey: Schema.String,
  root: text,
  source: Schema.optional(Source),
  file: Schema.Struct({
    missing: Schema.Boolean,
    path: Schema.String,
    workspacePath: text,
    hash: text,
    content: text,
    contentEncoding: text,
  }),
});
const SkillConfig = Schema.Struct({ skills: Schema.optional(Schema.Array(Schema.String)) });
const Config = Schema.Struct({
  valid: flag,
  hash: Schema.String,
  config: Schema.Struct({
    agents: Schema.optional(
      Schema.Struct({
        defaults: Schema.optional(SkillConfig),
        entries: Schema.optional(Schema.Record(Schema.String, SkillConfig)),
      }),
    ),
  }),
});

const decodeSchedule = Schema.decodeUnknownOption(OpenClawSchedule);

function projectJob(job: typeof WireJob.Type): typeof OpenClawJob.Type {
  const schedule = decodeSchedule(job.schedule);
  return {
    id: job.id,
    name: job.name,
    enabled: job.enabled,
    revision: job.configRevision,
    schedule: Option.isSome(schedule)
      ? schedule.value
      : { kind: "other", label: job.schedule.kind },
    prompt: job.payload.message ?? job.payload.text ?? "",
    editable:
      Option.isSome(schedule) &&
      (job.payload.kind === "agentTurn" || job.payload.kind === "systemEvent"),
    nextRunAt: job.nextRunAtMs ?? job.state?.nextRunAtMs ?? null,
    status: job.lastRunStatus ?? job.state?.lastRunStatus ?? job.state?.lastStatus ?? null,
  };
}
function pathApi(path: string) {
  return /^[a-z]:[\\/]/i.test(path) || path.startsWith("\\\\") ? NodePath.win32 : NodePath.posix;
}
function samePath(a: string, b: string) {
  const path = pathApi(a);
  return path.isAbsolute(a) && path.isAbsolute(b) && path.relative(a, b) === "";
}
function ownsWorkspaceSkill(report: typeof SkillReport.Type, skill: typeof Entry.Type) {
  const path = pathApi(report.workspaceDir);
  if (!path.isAbsolute(report.workspaceDir) || !path.isAbsolute(skill.filePath)) return false;
  const relative = path.relative(report.workspaceDir, skill.filePath).split(path.sep);
  return (
    relative.length === 3 &&
    relative[0] === "skills" &&
    relative[1] !== "." &&
    relative[1] !== ".." &&
    relative[2] === "SKILL.md" &&
    skill.source === "openclaw-workspace"
  );
}
function editorContent(content: string) {
  if (content.length > 128_000) throw invalid("unsupported");
  return content;
}
function standardSchedule(patch: typeof OpenClawSchedule.Type, old: typeof WireJob.Type.schedule) {
  switch (patch.kind) {
    case "every":
      return {
        ...patch,
        ...(old.kind === patch.kind && old.anchorMs != null ? { anchorMs: old.anchorMs } : {}),
      };
    case "cron":
      return {
        ...patch,
        ...(old.kind === patch.kind && old.staggerMs != null ? { staggerMs: old.staggerMs } : {}),
      };
    case "at":
      return patch;
  }
}
export function makeManagement(
  request: GatewayRequest,
  ensureEditor: (agentId: string, workspace: string) => Promise<string>,
  canReadConfig: () => boolean = () => false,
) {
  async function jobs(input: typeof OpenClawJobsInput.Type): Promise<typeof OpenClawJobs.Type> {
    const page = read(
      JobPage,
      await request("cron.list", {
        agentId: input.agentId,
        includeDisabled: true,
        includeDeliveryPreviews: false,
        limit: input.limit ?? 40,
        offset: input.offset ?? 0,
      }),
    );
    const defaultId = page.jobs.some((job) => !job.agentId)
      ? (await readRoster(request)).defaultId
      : null;
    return {
      jobs: page.jobs.filter((job) => (job.agentId ?? defaultId) === input.agentId).map(projectJob),
      hasMore: page.hasMore === true,
    };
  }
  async function jobFor(agentId: string, id: string) {
    const job = read(WireJob, await request("cron.get", { id }));
    const owner = job.agentId ?? (await readRoster(request)).defaultId;
    if (job.id !== id || owner !== agentId) throw invalid("missing");
    return job;
  }
  async function runs(input: typeof OpenClawRunsInput.Type): Promise<typeof OpenClawRuns.Type> {
    await jobFor(input.agentId, input.jobId);
    const page = read(
      RunPage,
      await request("cron.runs", {
        id: input.jobId,
        scope: "job",
        agentId: input.agentId,
        view: "summary",
        limit: 20,
        offset: input.offset ?? 0,
      }),
    );
    return {
      runs: page.entries
        .filter((r) => r.jobId === input.jobId)
        .map((r) => ({
          ...(r.runId
            ? { id: r.runId, history: { runId: r.runId } }
            : r.runAtMs != null
              ? { history: { runAtMs: r.runAtMs } }
              : {}),
          at: r.runAtMs ?? r.ts,
          status: r.status ?? "",
          summary: (r.summary ?? r.error ?? "").slice(0, 8192),
          sessionKey: r.sessionKey ?? null,
        })),
      hasMore: page.hasMore === true,
    };
  }
  async function runHistory(input: typeof OpenClawRunHistoryInput.Type) {
    await jobFor(input.agentId, input.jobId);
    return readRecordedHistory(
      await request("cron.history", {
        id: input.jobId,
        ...input.run,
        limit: 16,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      }),
    );
  }
  async function inventory(agentId: string) {
    const report = read(SkillReport, await request("skills.status", { agentId }));
    if (report.agentId && report.agentId !== agentId) throw invalid("conflict");
    return report;
  }
  async function skills(input: typeof OpenClawAgentRef.Type): Promise<typeof OpenClawSkills.Type> {
    const [report, configuration] = await Promise.all([
      inventory(input.agentId),
      canReadConfig() ? request("config.get", {}).then((value) => read(Config, value)) : null,
    ]);
    return {
      ...(configuration?.valid !== false && configuration
        ? {
            customSelection: Object.hasOwn(
              configuration.config.agents?.entries?.[input.agentId] ?? {},
              "skills",
            ),
          }
        : {}),
      skills: report.skills.map((skill) => ({
        key: skill.skillKey,
        name: skill.name,
        description: skill.description,
        enabled: !skill.blockedByAgentFilter,
        editable: ownsWorkspaceSkill(report, skill),
      })),
    };
  }
  function selectedSkill(report: typeof SkillReport.Type, key: string) {
    const found = report.skills.find((skill) => skill.skillKey === key);
    if (!found) throw invalid("missing");
    return found;
  }
  async function writableSkill(
    agentId: string,
    sessionKey: string,
    report: typeof SkillReport.Type,
    entry: typeof Entry.Type,
  ) {
    const options = { agentId, sessionKey, path: entry.filePath };
    const result = read(SessionFile, await request("sessions.files.get", options));
    if (
      result.sessionKey !== sessionKey ||
      !result.file.hash ||
      result.file.missing ||
      typeof result.file.content !== "string" ||
      result.file.contentEncoding === "base64" ||
      ![result.source?.root, result.source?.fileRoot, result.root].some(
        (root) => root && samePath(root, report.workspaceDir),
      )
    )
      return null;
    return { options, source: result.source, hash: result.file.hash };
  }
  async function workspaceSkill(
    agentId: string,
    report: typeof SkillReport.Type,
    entry: typeof Entry.Type,
  ) {
    if (!ownsWorkspaceSkill(report, entry)) throw invalid("forbidden");
    const page = read(
      WorkspaceSessions,
      await request("sessions.list", {
        agentId,
        limit: 8,
        excludeSubagents: true,
        excludeCron: true,
      }),
    );
    const current = page.sessions.find(
      (s) =>
        s.key.startsWith("agent:" + agentId + ":") &&
        (!s.workspaceDir || samePath(s.workspaceDir, report.workspaceDir)),
    );
    if (current) {
      const candidate = await writableSkill(agentId, current.key, report, entry).catch(
        (error: unknown) => {
          if (isOpenClawError(error) && error.reason === "missing") return null;
          throw error;
        },
      );
      if (candidate) return candidate;
    }
    const editor = await ensureEditor(agentId, report.workspaceDir);
    const verified = await writableSkill(agentId, editor, report, entry);
    if (!verified) throw invalid("forbidden");
    return verified;
  }
  async function file(input: typeof OpenClawFileInput.Type): Promise<typeof OpenClawFile.Type> {
    if (input.file.kind === "memory") {
      const result = read(
        Memory,
        await request("agents.files.get", { agentId: input.agentId, name: "MEMORY.md" }),
      );
      if (result.agentId !== input.agentId || result.file.name !== "MEMORY.md")
        throw invalid("conflict");
      if (!result.file.missing && (typeof result.file.content !== "string" || !result.file.hash))
        throw invalid("unsupported");
      return {
        content: editorContent(result.file.content ?? ""),
        revision: result.file.hash ?? null,
        workspace: result.workspace,
        editable: true,
      };
    }
    const report = await inventory(input.agentId);
    const skill = selectedSkill(report, input.file.key);
    const body = read(
      SkillBody,
      await request("skills.files.get", { agentId: input.agentId, path: skill.filePath }),
    );
    const editable = ownsWorkspaceSkill(report, skill) && samePath(body.path, skill.filePath);
    return {
      content: editorContent(body.content),
      revision: editable
        ? NodeCrypto.createHash("sha256").update(body.content).digest("hex")
        : null,
      workspace: report.workspaceDir,
      editable,
    };
  }
  async function saveFile(input: Extract<typeof OpenClawManage.Type, { kind: "saveFile" }>) {
    if (input.file.kind === "memory") {
      await request("agents.files.set", {
        agentId: input.agentId,
        name: "MEMORY.md",
        content: input.content,
        expectedWorkspace: input.workspace,
        ...(input.revision === null ? { expectedMissing: true } : { expectedHash: input.revision }),
      });
      return;
    }
    const report = await inventory(input.agentId);
    if (report.workspaceDir !== input.workspace) throw invalid("conflict");
    const editable = await workspaceSkill(
      input.agentId,
      report,
      selectedSkill(report, input.file.key),
    );
    if (!input.revision || editable.hash !== input.revision) throw invalid("conflict");
    await request("sessions.files.set", {
      ...editable.options,
      ...(editable.source ? { expectedSource: editable.source } : {}),
      expectedHash: editable.hash,
      content: input.content,
    });
  }
  async function enableSkill(input: Extract<typeof OpenClawManage.Type, { kind: "enableSkill" }>) {
    if (
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(input.agentId) ||
      ["constructor", "prototype"].includes(input.agentId)
    )
      throw invalid("invalid");
    const [snapshot, report] = await Promise.all([
      request("config.get", {}).then((raw) => read(Config, raw)),
      inventory(input.agentId),
    ]);
    if (snapshot.valid === false) throw invalid("conflict");
    const skill = selectedSkill(report, input.key);
    if (skill.source === "openclaw-workshop") throw invalid("unsupported");
    const config = snapshot.config.agents;
    const agent =
      config?.entries && Object.hasOwn(config.entries, input.agentId)
        ? config.entries[input.agentId]
        : undefined;
    const current = agent?.skills ?? config?.defaults?.skills;
    if ((current === undefined || current.includes(skill.name)) === input.enabled) return;
    const names = new Set(
      current ?? report.skills.filter((s) => s.source !== "openclaw-workshop").map((s) => s.name),
    );
    if (input.enabled) names.add(skill.name);
    else names.delete(skill.name);
    const patch = { agents: { entries: { [input.agentId]: { skills: [...names].sort() } } } };
    try {
      await request("config.patch", {
        baseHash: snapshot.hash,
        raw: JSON.stringify(patch),
        replacePaths: [`agents.entries.${input.agentId}.skills`],
        response: "summary",
      });
    } catch (error) {
      if (
        !isOpenClawError(error) ||
        !["unavailable", "disconnected", "unknown_delivery"].includes(error.reason)
      )
        throw error;
      const observed = selectedSkill(await inventory(input.agentId), input.key);
      if (!observed.blockedByAgentFilter !== input.enabled) throw error;
    }
  }
  async function hasJobDeclaration(input: CreateJob): Promise<boolean> {
    const key = declarationKey(input);
    let offset = 0;
    for (;;) {
      const page = read(
        DeclarationPage,
        await request("cron.list", {
          agentId: input.agentId,
          includeDisabled: true,
          includeDeliveryPreviews: false,
          limit: 200,
          offset,
          sortBy: "name",
          sortDir: "asc",
        }),
      );
      if (
        page.jobs.some(
          (row) => row.declarationKey === key && (!row.agentId || row.agentId === input.agentId),
        )
      )
        return true;
      if (!page.hasMore) return false;
      if (page.nextOffset == null || page.nextOffset <= offset) throw invalid("unavailable");
      offset = page.nextOffset;
    }
  }
  async function manage(input: typeof OpenClawManage.Type) {
    switch (input.kind) {
      case "initializeRole": {
        const name = "SOUL.md";
        const result = read(
          Memory,
          await request("agents.files.get", { agentId: input.agentId, name }),
        );
        if (result.agentId !== input.agentId || result.file.name !== name)
          throw invalid("conflict");
        if (!result.file.missing && (!result.file.hash || typeof result.file.content !== "string"))
          throw invalid("unsupported");
        const existing = result.file.content?.trimEnd() ?? "";
        const section = "## Role\n\n" + input.role.trim();
        if (existing === section || existing.endsWith("\n\n" + section)) return;
        await request("agents.files.set", {
          agentId: input.agentId,
          name,
          content: (existing ? existing + "\n\n" : "") + section + "\n",
          expectedWorkspace: result.workspace,
          ...(result.file.missing ? { expectedMissing: true } : { expectedHash: result.file.hash }),
        });
        return;
      }
      case "inheritSkills": {
        if (
          !/^[a-z0-9][a-z0-9_-]*$/.test(input.agentId) ||
          ["constructor", "prototype"].includes(input.agentId)
        )
          throw invalid("invalid");
        const config = read(Config, await request("config.get", {}));
        if (config.valid === false) throw invalid("conflict");
        if (!Object.hasOwn(config.config.agents?.entries?.[input.agentId] ?? {}, "skills")) return;
        await request("config.patch", {
          baseHash: config.hash,
          raw: JSON.stringify({ agents: { entries: { [input.agentId]: { skills: null } } } }),
          replacePaths: [`agents.entries.${input.agentId}.skills`],
          response: "summary",
        });
        return;
      }
      case "saveFile":
        return saveFile(input);
      case "enableSkill":
        return enableSkill(input);
      case "createJob": {
        if (await hasJobDeclaration(input)) return;
        await request("cron.add", {
          agentId: input.agentId,
          declarationKey: declarationKey(input),
          name: input.name,
          schedule: input.schedule,
          sessionTarget: "isolated",
          wakeMode: "now",
          payload: { kind: "agentTurn", message: input.prompt },
          delivery: { mode: "none" },
        });
        return;
      }
    }
    const job = await jobFor(input.agentId, input.jobId);
    if (job.configRevision !== input.revision) throw invalid("conflict");
    const guard = { id: job.id, expectedConfigRevision: input.revision };
    switch (input.kind) {
      case "removeJob":
        await request("cron.remove", guard);
        return;
      case "enableJob":
        await request("cron.update", { ...guard, patch: { enabled: input.enabled } });
        return;
      case "editJob": {
        if (!projectJob(job).editable) throw invalid("unsupported");
        const payload =
          job.payload.kind === "agentTurn"
            ? { kind: "agentTurn", message: input.prompt }
            : { kind: "systemEvent", text: input.prompt };
        await request("cron.update", {
          ...guard,
          patch: {
            name: input.name,
            schedule: standardSchedule(input.schedule, job.schedule),
            payload,
          },
        });
        return;
      }
    }
  }
  return { jobs, runs, runHistory, skills, file, manage, hasJobDeclaration };
}

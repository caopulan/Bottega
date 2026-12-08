// @effect-diagnostics nodeBuiltinImport:off -- Session and message identities use a synchronous SHA-256 digest.
import * as NodeCrypto from "node:crypto";
import { recoverTerminalReply } from "@openclaw/gateway-client";
import {
  isOpenClawIndependentChatKey,
  OpenClawError,
  type OpenClawChat,
  type OpenClawChatInput,
  type OpenClawOperate,
  type OpenClawReceipt,
  type OpenClawSessions,
  type OpenClawSessionsInput,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { flag, integer, invalid, read, scopedKey, text, type GatewayRequest } from "./wire.ts";
import { GatewaySessionFacts, GatewayTranscript, projectOpenClawTranscript } from "./transcript.ts";
import { hasOpenClawFailureNotice } from "./activity.ts";

const isOpenClawError = Schema.is(OpenClawError);
const strings = Schema.Array(Schema.String);
const Session = Schema.Struct({
  key: Schema.String,
  agentId: text,
  sessionId: text,
  displayName: text,
  label: text,
  derivedTitle: text,
  lastMessagePreview: text,
  title: text,
  updatedAt: integer,
  lastActivityAt: integer,
  lastInteractionAt: integer,
  hasActiveRun: flag,
  activeRunIds: Schema.optional(strings),
  unread: flag,
});
const SessionPage = Schema.Struct({
  sessions: Schema.Array(Session),
  hasMore: flag,
  nextOffset: integer,
});
const History = Schema.Struct({
  sessionKey: Schema.String,
  sessionId: text,
  ...GatewayTranscript.fields,
  nextOffset: integer,
  hasMore: flag,
  sessionInfo: Schema.optional(
    Schema.Struct({
      ...GatewaySessionFacts.fields,
      hasActiveRun: flag,
      activeRunIds: Schema.optional(strings),
      agentId: text,
      unread: flag,
      status: text,
      suppressErrorNotice: flag,
      markedUnreadAt: integer,
      lastReadAt: integer,
      lastActivityAt: integer,
      updatedAt: integer,
      endedAt: integer,
    }),
  ),
  inFlightRun: Schema.optional(Schema.Struct({ runId: Schema.String, text })),
});
const CreateResult = Schema.Struct({
  ok: Schema.Boolean,
  key: Schema.String,
  sessionId: text,
  runId: text,
});
const SendResult = Schema.Struct({ runId: Schema.String, status: text });
const Describe = Schema.Struct({ session: Schema.NullOr(Session) });
const PendingQuestion = Schema.Struct({
  id: Schema.String,
  sessionKey: text,
  agentId: text,
  runId: text,
  status: Schema.String,
  questions: Schema.Array(
    Schema.Struct({
      questionId: Schema.String,
      header: Schema.String,
      question: Schema.String,
      options: Schema.Array(Schema.Struct({ label: Schema.String, value: text })),
      multiSelect: flag,
      isOther: flag,
      isSecret: flag,
      allowEmpty: flag,
      secretStore: Schema.optional(Schema.Unknown),
    }),
  ),
});
const Questions = Schema.Struct({ questions: Schema.Array(PendingQuestion) });
const Approval = Schema.Struct({
  id: Schema.String,
  request: Schema.Struct({
    sessionKey: text,
    sessionId: text,
    runId: text,
    agentId: text,
    title: text,
    description: text,
    detail: text,
    command: text,
    commandArgv: Schema.optional(strings),
    cwd: text,
    warningText: text,
    pluginId: text,
    proposalHash: text,
    allowedDecisions: Schema.optional(Schema.NullOr(strings)),
  }),
});
const Approvals = Schema.Array(Approval);
const Event = Schema.Struct({
  sessionKey: Schema.String,
  agentId: text,
  runId: Schema.String,
  seq: Schema.Int,
  state: Schema.Literals(["status", "delta", "final", "error", "aborted"]),
  deltaText: text,
  replace: flag,
});
const Wait = Schema.Struct({
  runId: text,
  status: Schema.String,
  stopReason: text,
  error: text,
  terminalReply: Schema.optional(Schema.Struct({ disposition: Schema.String, text })),
  terminalReceipt: Schema.optional(
    Schema.Struct({ runId: text, sessionKey: text, sessionId: text }),
  ),
});

const decodeChatEvent = Schema.decodeUnknownOption(Event);

export function openClawChatEvent(payload: unknown) {
  const event = decodeChatEvent(payload);
  if (Option.isNone(event)) return null;
  const { sessionKey, agentId, runId, seq, state, deltaText, replace } = event.value;
  return {
    sessionKey,
    agentId: agentId ?? null,
    runId,
    seq,
    state,
    deltaText: deltaText ?? "",
    replace: replace === true,
  };
}

export function openClawSessionKey(
  agentId: string,
  requestId: string,
  purpose: "chat" | "project" | "skills" = "chat",
) {
  const digest = NodeCrypto.createHash("sha256").update(requestId).digest("hex");
  return `agent:${agentId}:t3-${purpose}-${digest}`;
}

type Target = { agentId: string; sessionKey: string; sessionId?: string | null | undefined };
function targets(
  target: Target,
  record: {
    sessionKey?: string | null | undefined;
    agentId?: string | null | undefined;
    sessionId?: string | null | undefined;
  },
) {
  return (
    record.sessionKey === target.sessionKey &&
    (!record.agentId || record.agentId === target.agentId) &&
    (!record.sessionId || !target.sessionId || record.sessionId === target.sessionId)
  );
}

function pendingIn(target: Target, record: Parameters<typeof targets>[1]) {
  return (
    targets(target, record) &&
    (record.agentId === target.agentId ||
      record.sessionKey?.startsWith(`agent:${target.agentId}:`) === true)
  );
}
type QuestionField = (typeof PendingQuestion.Type.questions)[number];
function optionLabel(field: QuestionField, option: QuestionField["options"][number]) {
  return option.value &&
    field.options.some((other) => other !== option && other.label === option.label)
    ? option.label + " (" + option.value + ")"
    : option.label;
}
const RecordedHistory = Schema.Struct({ ...GatewayTranscript.fields, nextCursor: text });
export function readRecordedHistory(value: unknown) {
  const page = read(RecordedHistory, value);
  return { messages: projectOpenClawTranscript(page, 16_384), nextCursor: page.nextCursor ?? null };
}
function pageOffset(cursor?: string) {
  if (cursor === undefined) return 0;
  const offset = Number(cursor);
  if (!/^\d+$/.test(cursor) || !Number.isSafeInteger(offset)) throw invalid("invalid");
  return offset;
}
function ifGranted<T>(
  permissions: readonly string[],
  scope: string,
  run: () => Promise<readonly T[]>,
): Promise<readonly T[]> {
  if (!permissions.includes("operator.admin") && !permissions.includes(scope))
    return Promise.resolve([]);
  return run().catch((error: unknown) => {
    if (isOpenClawError(error) && (error.reason === "forbidden" || error.reason === "unsupported"))
      return [];
    throw error;
  });
}
type ExactRun = { agentId: string; sessionKey: string; sessionId: string | null; runId: string };
type RunResult = {
  status: "running" | "needs_you" | "done" | "stopped" | "failed" | "unavailable";
  preview: string;
};

export function makeConversations(request: GatewayRequest, scopes: () => readonly string[]) {
  async function sessions(
    input: typeof OpenClawSessionsInput.Type,
  ): Promise<typeof OpenClawSessions.Type> {
    const pageAt = async (offset: number, limit: number, search?: string) =>
      read(
        SessionPage,
        await request("sessions.list", {
          source: "agent-roster",
          agentId: input.agentId,
          includeGlobal: true,
          offset,
          limit,
          ...(search ? { search } : {}),
          includeDerivedTitles: true,
          includeLastMessage: true,
        }),
      );
    const present = (rows: ReadonlyArray<typeof Session.Type>) =>
      rows
        .filter(
          (s) =>
            (!s.agentId || s.agentId === input.agentId) &&
            (!s.key.startsWith("agent:") || s.key.startsWith(`agent:${input.agentId}:`)),
        )
        .map((s) => {
          const lastActivityAt = Math.max(s.lastActivityAt ?? 0, s.lastInteractionAt ?? 0);
          return {
            key: s.key,
            sessionId: s.sessionId ?? null,
            title:
              [
                s.label,
                s.title,
                s.displayName,
                s.derivedTitle,
                s.lastMessagePreview?.trim().slice(0, 120),
              ].find((title) => title?.trim() && title !== s.key) ??
              (/^agent:[^:]+:t3-(?:chat|project)-[a-f0-9]{64}$/.test(s.key) ? "" : s.key),
            updatedAt: s.updatedAt ?? 0,
            ...(lastActivityAt > 0 ? { lastActivityAt } : {}),
            active: Boolean(s.hasActiveRun || s.activeRunIds?.length),
            unread: s.unread === true,
          };
        });
    const mainKey = input.conversationMainKey;
    if (mainKey === undefined) {
      const page = await pageAt(input.offset ?? 0, input.limit ?? 50);
      return { sessions: present(page.sessions), hasMore: page.hasMore === true };
    }
    scopedKey(input.agentId, mainKey);
    if (mainKey !== "global" && !mainKey.startsWith(`agent:${input.agentId}:`))
      throw invalid("invalid");
    const children = async () => {
      const rows = new Map<string, typeof Session.Type>();
      let offset = 0;
      for (;;) {
        const page = await pageAt(offset, input.limit ?? 200, `agent:${input.agentId}:t3-chat-`);
        for (const session of page.sessions) {
          if (session.key !== mainKey && isOpenClawIndependentChatKey(session.key))
            rows.set(session.key, session);
        }
        if (!page.hasMore) return [...rows.values()];
        const next = page.nextOffset ?? offset + page.sessions.length;
        if (next <= offset) throw invalid("unsupported");
        offset = next;
      }
    };
    const [described, independent] = await Promise.all([
      request("sessions.describe", { key: mainKey, agentId: input.agentId }),
      children(),
    ]);
    const { session } = read(Describe, described);
    return {
      sessions: present(session?.key === mainKey ? [session, ...independent] : independent),
      hasMore: false,
    };
  }
  async function observe(target: Target, limit: number, offset = 0) {
    scopedKey(target.agentId, target.sessionKey);
    const history = read(
      History,
      await request("chat.history", {
        agentId: target.agentId,
        sessionKey: target.sessionKey,
        limit,
        ...(offset ? { offset } : {}),
        maxBytes: 196_608,
        maxChars: 32_000,
        toolResultMaxChars: 2_048,
      }),
    );
    if (
      !targets(target, {
        sessionKey: history.sessionKey,
        agentId: history.sessionInfo?.agentId,
        sessionId: history.sessionId,
      })
    )
      throw invalid("conflict");
    return history;
  }
  async function questions(target: Target) {
    return ifGranted(scopes(), "operator.questions", async () =>
      read(Questions, await request("question.list", {})).questions.filter(
        (q) => q.status === "pending" && pendingIn(target, q),
      ),
    );
  }
  async function approvals(target: Target, kind: "exec" | "plugin" | "system-agent") {
    return ifGranted(scopes(), "operator.approvals", async () =>
      read(
        Approvals,
        await request(
          kind === "system-agent" ? "openclaw.approval.list" : kind + ".approval.list",
          {},
        ),
      )
        .filter((a) => pendingIn(target, a.request))
        .map((a) => ({ ...a, kind })),
    );
  }
  async function pending(target: Target) {
    const [prompts, exec, plugin, system] = await Promise.all([
      questions(target),
      approvals(target, "exec"),
      approvals(target, "plugin"),
      approvals(target, "system-agent"),
    ]);
    return { prompts, approvals: [...exec, ...plugin, ...system] };
  }
  async function chat(
    input: typeof OpenClawChatInput.Type,
    includePending = true,
  ): Promise<typeof OpenClawChat.Type> {
    scopedKey(input.agentId, input.sessionKey);
    const [h, p] = await Promise.all([
      observe(input, input.limit ?? 60, pageOffset(input.before)),
      includePending ? pending(input) : { prompts: [], approvals: [] },
    ]);
    const activeRunIds = new Set(h.sessionInfo?.activeRunIds ?? []);
    if (h.inFlightRun) activeRunIds.add(h.inFlightRun.runId);
    const failureNotice = hasOpenClawFailureNotice(h.sessionInfo ?? {});
    return {
      sessionKey: h.sessionKey,
      sessionId: h.sessionId ?? null,
      messages: projectOpenClawTranscript(h),
      activeRunIds: [...activeRunIds],
      active: activeRunIds.size > 0 || h.sessionInfo?.hasActiveRun === true,
      ...(h.sessionInfo && (h.sessionInfo.unread || failureNotice) && h.sessionId && !input.before
        ? {
            readMarker: {
              markedUnreadAt: h.sessionInfo.markedUnreadAt ?? null,
              activityAt:
                h.sessionInfo.endedAt ??
                h.sessionInfo.lastActivityAt ??
                h.sessionInfo.updatedAt ??
                0,
            },
          }
        : {}),
      liveReplies: h.inFlightRun?.text
        ? [{ runId: h.inFlightRun.runId, text: h.inFlightRun.text }]
        : [],
      earlier: h.hasMore && h.nextOffset != null ? String(h.nextOffset) : null,
      questions: p.prompts.map((q) => ({
        id: q.id,
        prompts: q.questions.map((f) => ({
          id: f.questionId,
          header: f.header,
          text: f.question,
          options: f.options.map((o) => optionLabel(f, o)),
          multiple: f.multiSelect === true,
          allowEmpty: f.allowEmpty === true,
          allowText: f.options.length === 0 || f.isOther === true,
          secret: f.isSecret === true || f.secretStore != null,
        })),
      })),
      approvals: p.approvals
        .filter((a) => targets({ ...input, sessionId: h.sessionId }, a.request))
        .map(({ id, kind, request: a }) => ({
          id,
          kind,
          title:
            a.title ||
            a.command ||
            (a.commandArgv?.length ? JSON.stringify(a.commandArgv) : undefined) ||
            a.pluginId ||
            kind,
          detail: [a.description, a.detail, a.cwd, a.warningText, a.proposalHash]
            .filter(Boolean)
            .join("\n"),
        })),
    };
  }
  async function needsInput(target: Target) {
    const result = await pending(target);
    return result.prompts.length > 0 || result.approvals.length > 0;
  }
  async function ensureSession(input: {
    agentId: string;
    requestId: string;
    sessionKey?: string;
    displayName?: string;
    cwd?: string;
    prefix?: "project" | "chat" | "skills";
  }): Promise<typeof OpenClawReceipt.Type> {
    const key =
      input.sessionKey ?? openClawSessionKey(input.agentId, input.requestId, input.prefix);
    scopedKey(input.agentId, key);
    const { session } = read(
      Describe,
      await request("sessions.describe", { key, agentId: input.agentId }),
    );
    if (session) {
      if (session.key !== key || (session.agentId && session.agentId !== input.agentId))
        throw invalid("conflict");
      return { sessionKey: key, sessionId: session.sessionId ?? null, runId: null };
    }
    const created = read(
      CreateResult,
      await request("sessions.create", {
        key,
        agentId: input.agentId,
        idempotencyKey: key,
        ...(input.prefix === "skills"
          ? { displayName: "Workspace skills" }
          : input.displayName
            ? { displayName: input.displayName }
            : {}),
        ...(input.cwd ? { cwd: input.cwd } : {}),
      }),
    );
    if (!created.ok || created.key !== key) throw invalid("conflict");
    return { sessionKey: key, sessionId: created.sessionId ?? null, runId: created.runId ?? null };
  }
  const sending = new Map<
    string,
    { signature: string; receipt: Promise<typeof OpenClawReceipt.Type> }
  >();
  function send(input: Extract<typeof OpenClawOperate.Type, { kind: "send" }>) {
    const signature = JSON.stringify([
      input.agentId,
      input.sessionKey,
      input.sessionId ?? null,
      input.text,
    ]);
    const previous = sending.get(input.requestId);
    if (previous) {
      if (previous.signature !== signature) throw invalid("conflict");
      return previous.receipt;
    }
    const receipt = request("chat.send", {
      sessionKey: input.sessionKey,
      agentId: input.agentId,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      message: input.text,
      deliver: false,
      idempotencyKey: input.requestId,
    })
      .then((value) => ({
        sessionKey: input.sessionKey,
        sessionId: input.sessionId ?? null,
        runId: read(SendResult, value).runId,
      }))
      .finally(() => sending.delete(input.requestId));
    sending.set(input.requestId, { signature, receipt });
    return receipt;
  }
  async function operate(
    input: Exclude<typeof OpenClawOperate.Type, { kind: "organize" }>,
  ): Promise<typeof OpenClawReceipt.Type> {
    if (input.kind === "create") return ensureSession(input);
    scopedKey(input.agentId, input.sessionKey);
    const target = {
      agentId: input.agentId,
      sessionKey: input.sessionKey,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    };
    const receipt = {
      sessionKey: input.sessionKey,
      sessionId: input.sessionId ?? null,
      runId: null,
    };
    switch (input.kind) {
      case "read": {
        await request("sessions.patch", {
          key: input.sessionKey,
          agentId: input.agentId,
          expectedSessionId: input.sessionId,
          unread: false,
          expectedMarkedUnreadAt: input.expectedMarkedUnreadAt,
        });
        return receipt;
      }
      case "send":
        return send(input);
      case "stop": {
        await request("chat.abort", { ...target, runId: input.runId });
        return { ...receipt, runId: input.runId };
      }
      case "question": {
        const prompt = (await questions(target)).find((q) => q.id === input.id);
        if (!prompt) throw invalid("missing");
        const answers: Record<string, string[]> = Object.create(null);
        for (const field of prompt.questions) {
          const selected = input.answers[field.questionId] ?? [];
          if (!selected.length && !field.allowEmpty) throw invalid("invalid");
          if (!field.multiSelect && selected.length > 1) throw invalid("invalid");
          answers[field.questionId] = selected.map((label) => {
            const opt = field.options.find((o) => optionLabel(field, o) === label);
            if (!opt && field.options.length && !field.isOther) throw invalid("invalid");
            return opt?.value ?? label;
          });
        }
        await request("question.resolve", {
          id: prompt.id,
          answers: { answers },
          resolutionId: input.requestId,
        });
        return receipt;
      }
      case "approval": {
        const entry = (await approvals(target, input.approvalKind)).find((a) => a.id === input.id);
        if (!entry) throw invalid("missing");
        if (
          entry.request.allowedDecisions &&
          !entry.request.allowedDecisions.includes(input.decision)
        )
          throw invalid("forbidden");
        await request("approval.resolve", {
          id: entry.id,
          kind: entry.kind,
          decision: input.decision,
        });
        return receipt;
      }
    }
  }
  async function runResult(target: ExactRun): Promise<RunResult> {
    const [h, p] = await Promise.all([observe(target, 1), pending(target)]);
    const active =
      h.inFlightRun?.runId === target.runId ||
      h.sessionInfo?.activeRunIds?.includes(target.runId) === true;
    if (
      p.prompts.some((q) => q.runId === target.runId || (!q.runId && active)) ||
      p.approvals.some((a) => a.request.runId === target.runId || (!a.request.runId && active))
    )
      return { status: "needs_you", preview: "" };
    if (active)
      return {
        status: "running",
        preview:
          h.inFlightRun?.runId === target.runId ? (h.inFlightRun.text ?? "").slice(-1000) : "",
      };
    const raw = await request("agent.wait", { runId: target.runId, timeoutMs: 1 });
    const result = read(Wait, raw);
    if (
      (result.runId && result.runId !== target.runId) ||
      (result.terminalReceipt?.runId && result.terminalReceipt.runId !== target.runId) ||
      (result.terminalReceipt?.sessionKey &&
        result.terminalReceipt.sessionKey !== target.sessionKey) ||
      (target.sessionId &&
        result.terminalReceipt?.sessionId &&
        result.terminalReceipt.sessionId !== target.sessionId)
    )
      return { status: "unavailable", preview: "" };
    if (result.status === "pending") return { status: "running", preview: "" };
    if (result.status === "error") {
      const stopped =
        result.stopReason &&
        ["rpc", "aborted", "cancelled", "interrupted", "superseded"].includes(result.stopReason);
      return {
        status: stopped ? "stopped" : "failed",
        preview: stopped ? "" : (result.error ?? result.stopReason ?? "").slice(0, 1500),
      };
    }
    if (result.status !== "ok") return { status: "unavailable", preview: "" };
    if (
      result.terminalReply?.disposition === "silent" ||
      result.terminalReply?.disposition === "empty"
    )
      return { status: "done", preview: "" };
    if (
      result.terminalReply?.disposition === "visible" &&
      result.terminalReply.text &&
      h.sessionId &&
      result.terminalReceipt?.sessionId === h.sessionId
    )
      return { status: "done", preview: result.terminalReply.text.slice(0, 2000) };
    const recovered = await recoverTerminalReply({
      runId: target.runId,
      scope: {
        agentId: target.agentId,
        sessionKey: target.sessionKey,
        ...(target.sessionId ? { sessionId: target.sessionId } : {}),
      },
      result: raw,
      request,
      signal: AbortSignal.timeout(15_000),
    });
    return recovered.unavailable
      ? { status: "unavailable", preview: "" }
      : { status: "done", preview: (recovered.outputText ?? "").slice(0, 2000) };
  }
  return { sessions, chat, needsInput, ensureSession, operate, runResult };
}

// @effect-diagnostics nodeBuiltinImport:off -- Session and message identities use a synchronous SHA-256 digest.
import * as NodeCrypto from "node:crypto";
import { recoverTerminalReply } from "@openclaw/gateway-client";
import {
  isOpenClawIndependentChatKey,
  isOpenClawProjectSessionKey,
  OpenClawError,
  type OpenClawChat,
  type OpenClawChatInput,
  type OpenClawOperate,
  type OpenClawProgressCard,
  type OpenClawQuestion,
  type OpenClawReceipt,
  type OpenClawSessions,
  type OpenClawSessionsInput,
} from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { flag, integer, invalid, read, scopedKey, text, type GatewayRequest } from "./wire.ts";
import {
  GatewaySessionFacts,
  GatewayTranscript,
  liveOpenClawActivity,
  projectOpenClawTranscript,
  queuedOpenClawUserMessage,
} from "./transcript.ts";
import { makeHookReports } from "./hookReports.ts";
import { hasOpenClawFailureNotice } from "./activity.ts";
import { resolveOpenClawAttachments } from "./attachmentInputs.ts";

interface ProjectWorkContext {
  readonly page: string;
  readonly title: string;
  readonly workspace?: string;
  readonly detail: Readonly<Record<string, string>>;
}

export interface ChatInputHost {
  readonly clock?: Clock.Clock;
  readonly attachmentsDir: string;
  readonly supports: (method: string) => boolean;
  readonly attachmentLimits?: () =>
    | { maxBytes: number; maxImageBytes: number; maxPayload: number }
    | undefined;
}

const isOpenClawError = Schema.is(OpenClawError);
const strings = Schema.Array(Schema.String);
const Session = Schema.Struct({
  key: Schema.String,
  agentId: text,
  sessionId: text,
  displayName: text,
  spawnedCwd: text,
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
const InputReceipts = Schema.Struct({
  sessionKey: Schema.String,
  sessionId: text,
  inputReceipts: Schema.optional(
    Schema.Array(
      Schema.Struct({
        runId: Schema.String,
        state: Schema.Literals(["pending", "consumed"]),
        queued: flag,
      }),
    ),
  ),
});
const History = Schema.Struct({
  ...InputReceipts.fields,
  ...GatewayTranscript.fields,
  nextOffset: integer,
  olderCursor: text,
  windowReset: flag,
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
  inFlightRun: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        runId: Schema.String,
        text,
        startedAt: integer,
        events: Schema.optional(Schema.Array(Schema.Unknown)),
      }),
    ),
  ),
  pendingInputs: Schema.optional(
    Schema.Struct({
      queuedCount: integer,
      items: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          runId: text,
          message: Schema.Unknown,
          state: Schema.Literals(["queued", "cancelled", "interrupted"]),
          queued: flag,
          steerNow: Schema.optional(Schema.Struct({ status: Schema.String })),
        }),
      ),
    }),
  ),
});
const CreateResult = Schema.Struct({
  ok: Schema.Boolean,
  key: Schema.String,
  sessionId: text,
  runId: text,
});
const SendResult = Schema.Struct({ runId: Schema.String, status: text });
const AbortResult = Schema.Struct({ aborted: Schema.Boolean });
const MessageGetResult = Schema.Struct({
  ok: Schema.Boolean,
  message: Schema.optional(Schema.Unknown),
  unavailableReason: text,
});
const ProgressCardResult = Schema.Struct({
  card: Schema.NullOr(
    Schema.Struct({
      revision: integer,
      updatedAt: integer,
      markdown: text,
      steps: Schema.optional(
        Schema.Array(
          Schema.Struct({
            step: text,
            status: Schema.Literals(["pending", "in_progress", "completed"]),
          }),
        ),
      ),
    }),
  ),
});
type PendingInputs = NonNullable<typeof History.Type.pendingInputs>;

function waitingInput(item: PendingInputs["items"][number], pending: PendingInputs) {
  return item.state === "queued" && (pending.queuedCount == null || item.queued === true);
}

function runningIds(history: typeof History.Type) {
  if (history.inFlightRun) return [history.inFlightRun.runId];
  if (history.sessionInfo?.status === "queued") return [];
  const pending = history.pendingInputs;
  const waiting = pending?.items.filter((item) => waitingInput(item, pending)) ?? [];
  // The Gateway returns at most one page of pending inputs. IDs beyond it may still be queued.
  if (pending?.queuedCount != null && pending.queuedCount > waiting.length) return [];
  const inactive = new Set([
    ...waiting.map((item) => item.runId),
    ...(pending?.items.filter((item) => item.state !== "queued").map((item) => item.runId) ?? []),
  ]);
  return (history.sessionInfo?.activeRunIds ?? []).filter((id) => !inactive.has(id));
}

function queuedUserInputs(pending: PendingInputs | undefined) {
  if (!pending) return [];
  return pending.items.flatMap((item) => {
    if (!waitingInput(item, pending)) return [];
    const body = queuedOpenClawUserMessage(item.message);
    if (body === null) return [];
    return [
      {
        id: item.id,
        ...(item.runId ? { runId: item.runId } : {}),
        state: "queued" as const,
        text: body,
        canSteer: item.steerNow?.status === "available",
      },
    ];
  });
}
const Describe = Schema.Struct({ session: Schema.NullOr(Session) });
const PendingQuestion = Schema.Struct({
  id: Schema.String,
  sessionKey: text,
  sessionId: text,
  agentId: text,
  runId: text,
  expiresAtMs: integer,
  status: Schema.String,
  questions: Schema.Array(
    Schema.Struct({
      questionId: Schema.String,
      header: Schema.String,
      question: Schema.String,
      options: Schema.Array(
        Schema.Struct({
          label: Schema.String,
          value: text,
          description: text,
          preview: Schema.optional(Schema.Unknown),
          thumbnail: text,
          resourceUri: text,
        }),
      ),
      url: text,
      defaultAnswers: Schema.optional(strings),
      presentation: text,
      answerFormat: text,
      resource: Schema.optional(
        Schema.Struct({
          selection: Schema.Literals(["explicit", "implicit"]),
          userOptions: Schema.optional(
            Schema.Struct({ kind: Schema.Literals(["file", "directory"]) }),
          ),
        }),
      ),
      multiSelect: flag,
      isOther: flag,
      isSecret: flag,
      allowEmpty: flag,
      secretStore: Schema.optional(
        Schema.Struct({
          name: Schema.String,
          kind: Schema.Literals(["secret", "env"]),
          allowedHosts: Schema.optional(strings),
          reason: text,
        }),
      ),
      secretStoreExisting: Schema.optional(Schema.Unknown),
    }),
  ),
});
const Questions = Schema.Struct({ questions: Schema.Array(PendingQuestion) });
const Approval = Schema.Struct({
  id: Schema.String,
  expiresAtMs: integer,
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
    toolName: text,
    severity: text,
    nodeId: text,
    host: text,
    unavailableDecisions: Schema.optional(Schema.NullOr(strings)),
    proposalHash: text,
    allowedDecisions: Schema.optional(Schema.NullOr(strings)),
  }),
});
const Approvals = Schema.Array(Approval);
const approvalDecisions = ["allow-once", "allow-always", "deny"] as const;
function offeredDecisions(
  entry: typeof Approval.Type & { kind: "exec" | "plugin" | "system-agent" },
) {
  const choices = entry.request.allowedDecisions ?? ["allow-once", "deny"];
  return approvalDecisions.filter(
    (option) =>
      choices.includes(option) &&
      !entry.request.unavailableDecisions?.includes(option) &&
      (option !== "allow-always" || entry.kind !== "system-agent"),
  );
}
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
    Schema.Struct({ runId: text, sessionKey: text, sessionId: text, agentId: text }),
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

function pendingAgent(record: Parameters<typeof targets>[1]) {
  if (!record.sessionKey) return null;
  const keyAgent = /^agent:([^:]+):/.exec(record.sessionKey)?.[1];
  if (keyAgent && record.agentId && keyAgent !== record.agentId) return null;
  return record.agentId || keyAgent || null;
}

function pendingIn(target: Target, record: Parameters<typeof targets>[1]) {
  return pendingAgent(record) === target.agentId && targets(target, record);
}

function approvalRequest(
  kind: "exec" | "plugin" | "system-agent",
  request: typeof Approval.Type.request,
) {
  const { agentId, sessionKey, sessionId } = request;
  if (kind !== "system-agent" || !agentId || !sessionKey || !sessionId?.startsWith("delegate-"))
    return request;
  // OpenClaw's stableDelegationSessionId identifies the system agent's workspace, not the caller's chat.
  const digest = NodeCrypto.createHash("sha256")
    .update(agentId + "\0" + sessionKey.trim())
    .digest("hex");
  return sessionId === "delegate-" + digest.slice(0, 32)
    ? { ...request, sessionId: null, delegated: true }
    : request;
}

function matchesDelegatedRun(
  request: { runId?: string | null | undefined },
  session: Pick<typeof Session.Type, "activeRunIds" | "hasActiveRun"> | null | undefined,
  inFlight?: string | null,
) {
  if (!("delegated" in request) || !request.runId) return true;
  if (inFlight === request.runId) return true;
  if (session?.activeRunIds) return session.activeRunIds.includes(request.runId);
  return !inFlight && session?.hasActiveRun !== false;
}

type QuestionField = (typeof PendingQuestion.Type.questions)[number];
function optionLabels(field: QuestionField) {
  const labels = field.options.map((option) => option.label);
  // Distinguish repeated labels without exposing Gateway resource handles.
  return new Set(labels).size === labels.length
    ? labels
    : labels.map((label, index) => index + 1 + ". " + label);
}
function presentPrompt(field: QuestionField): (typeof OpenClawQuestion.Type.prompts)[number] {
  const store = field.secretStore;
  const secret = field.isSecret === true || store != null;
  const options = optionLabels(field);
  const allowText =
    !field.resource?.userOptions && (field.options.length === 0 || field.isOther === true);
  const defaults = secret
    ? []
    : field.defaultAnswers?.flatMap((value) => {
        const selected = field.options.findIndex((o) => (o.value ?? o.label) === value);
        if (selected >= 0) return [options[selected]!];
        return allowText || options.includes(value) ? [value] : [];
      });
  const url = field.url && URL.parse(field.url);
  const preview = field.options.some((o) => o.preview || o.thumbnail || o.resourceUri);
  return {
    id: field.questionId,
    header: field.header,
    text: field.question,
    options,
    ...(field.options.some((o) => o.description) && {
      optionDescriptions: field.options.map((o) => o.description ?? null),
    }),
    ...(defaults?.length && { defaultAnswers: defaults }),
    ...(field.presentation === "form" && { presentation: field.presentation }),
    ...(field.answerFormat === "lines" && { answerFormat: field.answerFormat }),
    ...(url &&
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password && { url: url.href }),
    ...((field.resource || preview) && {
      resource: {
        selection: field.resource?.selection ?? "explicit",
        ...(field.resource?.userOptions && { upload: field.resource.userOptions.kind }),
        preview,
      },
    }),
    ...(store && {
      secretStore: {
        name: store.name,
        kind: store.kind,
        existing: field.secretStoreExisting != null,
        ...(store.allowedHosts && { allowedHosts: store.allowedHosts }),
        ...(store.reason && { reason: store.reason }),
      },
    }),
    multiple: field.multiSelect === true,
    allowEmpty: !store && field.allowEmpty === true,
    allowText,
    secret,
  };
}
const RecordedHistory = Schema.Struct({ ...GatewayTranscript.fields, nextCursor: text });
export function readRecordedHistory(value: unknown) {
  const page = read(RecordedHistory, value);
  return {
    messages: projectOpenClawTranscript(page, 16_384, "automationRun"),
    nextCursor: page.nextCursor ?? null,
  };
}
type HistoryPageCursor =
  | { readonly kind: "latest" }
  | { readonly kind: "offset"; readonly offset: number }
  | { readonly kind: "cursor"; readonly cursor: string };

const HISTORY_CURSOR_PREFIX = "cursor:";

function parseHistoryCursor(before?: string): HistoryPageCursor {
  if (before === undefined) return { kind: "latest" };
  if (before.startsWith(HISTORY_CURSOR_PREFIX)) {
    const cursor = before.slice(HISTORY_CURSOR_PREFIX.length).trim();
    if (!cursor || cursor.length > 1024) throw invalid("invalid");
    return { kind: "cursor", cursor };
  }
  const offset = Number(before);
  if (!/^\d+$/.test(before) || !Number.isSafeInteger(offset)) throw invalid("invalid");
  return { kind: "offset", offset };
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

export function makeConversations(
  request: GatewayRequest,
  scopes: () => readonly string[],
  inputHost?: ChatInputHost,
) {
  const reports = makeHookReports(request);
  const clock = inputHost?.clock ?? Clock.Clock.defaultValue();
  const unexpired = (entry: { expiresAtMs?: number | null | undefined }) =>
    entry.expiresAtMs == null || entry.expiresAtMs > clock.currentTimeMillisUnsafe();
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
  async function observe(
    target: Target,
    limit: number,
    cursor: HistoryPageCursor = { kind: "latest" },
    inputRunId?: string,
  ) {
    scopedKey(target.agentId, target.sessionKey);
    const history = read(
      History,
      await request("chat.history", {
        agentId: target.agentId,
        sessionKey: target.sessionKey,
        limit,
        ...(cursor.kind === "cursor"
          ? { cursor: cursor.cursor }
          : cursor.kind === "offset" && cursor.offset > 0
            ? { offset: cursor.offset }
            : {}),
        ...(inputRunId ? { inputRunIds: [inputRunId] } : {}),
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
  async function questions(target?: Target) {
    return ifGranted(scopes(), "operator.questions", async () =>
      read(Questions, await request("question.list", {})).questions.filter(
        (q) => q.status === "pending" && unexpired(q) && (!target || pendingIn(target, q)),
      ),
    );
  }
  async function approvals(target: Target | undefined, kind: "exec" | "plugin" | "system-agent") {
    return ifGranted(scopes(), "operator.approvals", async () =>
      read(
        Approvals,
        await request(
          kind === "system-agent" ? "openclaw.approval.list" : kind + ".approval.list",
          {},
        ),
      )
        .map((a) => ({ ...a, kind, request: approvalRequest(kind, a.request) }))
        .filter((a) => unexpired(a) && (!target || pendingIn(target, a.request))),
    );
  }
  async function progressCard(target: Target): Promise<OpenClawProgressCard | null> {
    try {
      const { card } = read(
        ProgressCardResult,
        await request("progressCard.get", {
          sessionKey: target.sessionKey,
          agentId: target.agentId,
        }),
      );
      if (!card) return null;
      const steps = card.steps
        ?.flatMap((entry) => {
          const step = entry.step?.trim();
          return step ? [{ step: step.slice(0, 512), status: entry.status }] : [];
        })
        .slice(0, 50);
      const markdown = card.markdown?.trim() ? card.markdown.slice(0, 32_000) : undefined;
      if (!markdown && !steps?.length) return null;
      return {
        revision: Math.max(0, card.revision ?? 0),
        updatedAt: card.updatedAt ?? 0,
        ...(markdown ? { markdown } : {}),
        ...(steps?.length ? { steps } : {}),
      };
    } catch (error) {
      if (
        isOpenClawError(error) &&
        ["unsupported", "forbidden", "missing", "unavailable"].includes(error.reason)
      )
        return null;
      throw error;
    }
  }
  async function chatMessage(input: { agentId: string; sessionKey: string; messageId: string }) {
    scopedKey(input.agentId, input.sessionKey);
    const result = read(
      MessageGetResult,
      await request("chat.message.get", {
        agentId: input.agentId,
        sessionKey: input.sessionKey,
        messageId: input.messageId,
        maxChars: 262_144,
      }),
    );
    if (!result.ok || result.message === undefined) {
      return { ok: false as const, reason: result.unavailableReason ?? "not_found" };
    }
    const projected = projectOpenClawTranscript({ messages: [result.message] }, 262_144);
    const fullText = projected
      .map((row) => row.text)
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 262_144);
    return { ok: true as const, text: fullText };
  }
  async function pending(target?: Target) {
    const [prompts, exec, plugin, system] = await Promise.all([
      questions(target),
      approvals(target, "exec"),
      approvals(target, "plugin"),
      approvals(target, "system-agent"),
    ]);
    return { prompts, approvals: [...exec, ...plugin, ...system] };
  }
  async function receivedInput(target: Target, runId: string) {
    scopedKey(target.agentId, target.sessionKey);
    const result = read(
      InputReceipts,
      await request("chat.history", {
        agentId: target.agentId,
        sessionKey: target.sessionKey,
        sessionId: target.sessionId,
        limit: 1,
        maxBytes: 16_384,
        inputRunIds: [runId],
      }),
    );
    if (result.sessionId !== target.sessionId || result.sessionKey !== target.sessionKey)
      throw invalid("conflict");
    return result.inputReceipts?.some((receipt) => receipt.runId === runId) === true;
  }
  async function chat(
    input: typeof OpenClawChatInput.Type,
    includePending = true,
  ): Promise<typeof OpenClawChat.Type> {
    scopedKey(input.agentId, input.sessionKey);
    const pageCursor = parseHistoryCursor(input.before);
    const [h, p, card] = await Promise.all([
      observe(input, input.limit ?? 60, pageCursor),
      includePending ? pending(input) : { prompts: [], approvals: [] },
      includePending && !input.before ? progressCard(input) : Promise.resolve(undefined),
    ]);
    const windowReset = input.before !== undefined && h.windowReset === true;
    const olderCursor = h.olderCursor?.trim();
    const earlier = windowReset
      ? null
      : olderCursor &&
          olderCursor.length <= 1024 - HISTORY_CURSOR_PREFIX.length &&
          h.hasMore !== false
        ? `${HISTORY_CURSOR_PREFIX}${olderCursor}`
        : h.hasMore && h.nextOffset != null
          ? String(h.nextOffset)
          : null;
    const activeRunIds = runningIds(h);
    const failureNotice = hasOpenClawFailureNotice(h.sessionInfo ?? {});
    const attachmentLimits = inputHost?.attachmentLimits?.();
    return {
      sessionKey: h.sessionKey,
      sessionId: h.sessionId ?? null,
      messages: windowReset
        ? []
        : await reports.present(input.agentId, projectOpenClawTranscript(h)),
      activeRunIds: activeRunIds.length === 1 ? activeRunIds : [],
      active: activeRunIds.length > 0 || h.sessionInfo?.hasActiveRun === true,
      ...(card !== undefined && { progressCard: card }),
      ...(inputHost && {
        inputCapabilities: {
          attachments: inputHost.supports("chat.send"),
          ...(attachmentLimits && {
            maxAttachmentBytes: attachmentLimits.maxBytes,
            maxImageBytes: attachmentLimits.maxImageBytes,
          }),
          queue: true,
          steer: inputHost.supports("chat.steerNow"),
          dismiss: inputHost.supports("chat.pendingInputs.dismiss"),
        },
        pendingInputs: queuedUserInputs(h.pendingInputs),
      }),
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
      liveReplies: h.inFlightRun
        ? [
            {
              runId: h.inFlightRun.runId,
              text: h.inFlightRun.text ?? "",
              ...(h.inFlightRun.startedAt != null && { startedAt: h.inFlightRun.startedAt }),
              ...liveOpenClawActivity(h.inFlightRun.events, h.inFlightRun.runId),
            },
          ]
        : [],
      earlier,
      questions: p.prompts
        .filter((q) => targets({ ...input, sessionId: h.sessionId }, q))
        .map((q) => ({
          id: q.id,
          ...(q.expiresAtMs != null && { expiresAtMs: q.expiresAtMs }),
          ...(q.runId && { runId: q.runId }),
          prompts: q.questions.map(presentPrompt),
        })),
      approvals: p.approvals
        .filter(
          (a) =>
            targets({ ...input, sessionId: h.sessionId }, a.request) &&
            matchesDelegatedRun(a.request, h.sessionInfo, h.inFlightRun?.runId),
        )
        .map((entry) => {
          const a = entry.request;
          const command =
            entry.kind === "system-agent" && a.command === a.description
              ? undefined
              : a.command || (a.commandArgv?.length ? JSON.stringify(a.commandArgv) : undefined);
          return {
            id: entry.id,
            kind: entry.kind,
            title: a.title || command || a.pluginId || entry.kind,
            detail: [a.description, a.detail, a.cwd, a.warningText, a.proposalHash]
              .filter(Boolean)
              .join("\n"),
            description: [a.description, a.detail, a.proposalHash].filter(Boolean).join("\n"),
            ...(command && { command }),
            ...(a.cwd && { cwd: a.cwd }),
            ...(a.warningText && { warning: a.warningText }),
            ...(a.host && { host: a.host }),
            ...(a.nodeId && { nodeId: a.nodeId }),
            ...(a.pluginId && { pluginId: a.pluginId }),
            ...(a.toolName && { toolName: a.toolName }),
            ...((a.severity === "critical" ||
              a.severity === "warning" ||
              a.severity === "info") && { severity: a.severity }),
            ...(a.runId && { runId: a.runId }),
            ...(entry.expiresAtMs != null && { expiresAtMs: entry.expiresAtMs }),
            allowedDecisions: offeredDecisions(entry),
          };
        }),
    };
  }
  async function currentSession(target: Target) {
    try {
      const { session } = read(
        Describe,
        await request("sessions.describe", { agentId: target.agentId, key: target.sessionKey }),
      );
      return session?.key === target.sessionKey &&
        (!session.agentId || session.agentId === target.agentId)
        ? session
        : null;
    } catch (error) {
      if (isOpenClawError(error) && ["forbidden", "missing", "unsupported"].includes(error.reason))
        return null;
      throw error;
    }
  }
  async function pendingSessions(target?: Target) {
    const { prompts, approvals } = await pending(target);
    const result = new Map<string, Set<string>>();
    const checked = new Map<string, typeof Session.Type | null>();
    for (const record of [...prompts, ...approvals.map((entry) => entry.request)]) {
      const agentId = pendingAgent(record);
      const key = record.sessionKey;
      if (!agentId || !key) continue;
      const waiting = result.get(agentId) ?? new Set<string>();
      if (waiting.has(key)) continue;
      if (record.sessionId || "delegated" in record) {
        const id = JSON.stringify([agentId, key]);
        if (!checked.has(id)) checked.set(id, await currentSession({ agentId, sessionKey: key }));
        const session = checked.get(id);
        if (
          !session ||
          (record.sessionId && session.sessionId !== record.sessionId) ||
          (target?.sessionId && session.sessionId !== target.sessionId) ||
          !matchesDelegatedRun(record, session)
        )
          continue;
      }
      waiting.add(key);
      result.set(agentId, waiting);
    }
    return result;
  }
  async function needsInput(target: Target) {
    return (await pendingSessions(target)).get(target.agentId)?.has(target.sessionKey) ?? false;
  }
  async function ensureSession(input: {
    agentId: string;
    requestId: string;
    sessionKey?: string;
    displayName?: string;
    cwd?: string;
    prefix?: "project" | "chat" | "skills";
  }): Promise<typeof OpenClawReceipt.Type & { readonly cwdBound?: boolean }> {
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
      return {
        sessionKey: key,
        sessionId: session.sessionId ?? null,
        runId: null,
        ...(input.cwd && { cwdBound: !!session.spawnedCwd }),
      };
    }
    const baseParams = {
      key,
      agentId: input.agentId,
      idempotencyKey: key,
      ...(input.prefix === "skills"
        ? { displayName: "Workspace skills" }
        : input.displayName
          ? { displayName: input.displayName }
          : {}),
    };
    const createWithCwd = async (cwd: string | undefined) =>
      read(
        CreateResult,
        await request("sessions.create", {
          ...baseParams,
          ...(cwd ? { cwd } : {}),
        }),
      );
    let cwdBound = Boolean(input.cwd);
    const created = await createWithCwd(input.cwd).catch((error: unknown) => {
      if (
        !input.cwd ||
        input.prefix !== "project" ||
        !isOpenClawError(error) ||
        (error.reason !== "invalid" && error.reason !== "forbidden")
      )
        throw error;
      cwdBound = false;
      return createWithCwd(undefined);
    });
    if (!created.ok || created.key !== key) throw invalid("conflict");
    return {
      sessionKey: key,
      sessionId: created.sessionId ?? null,
      runId: created.runId ?? null,
      ...(input.cwd && { cwdBound }),
    };
  }
  const sending = new Map<
    string,
    { signature: string; receipt: Promise<typeof OpenClawReceipt.Type> }
  >();
  function send(
    input: Extract<typeof OpenClawOperate.Type, { kind: "send" }> & {
      readonly workContext?: ProjectWorkContext;
    },
    ownedBy?: string,
  ) {
    if (!input.text.trim() && !input.attachments?.length) throw invalid("invalid");
    const signature = JSON.stringify([
      input.agentId,
      input.sessionKey,
      input.sessionId ?? null,
      input.text,
      input.attachments ?? [],
      input.queueMode ?? null,
      input.replyToId ?? null,
      input.workContext ?? null,
    ]);
    const previous = sending.get(input.requestId);
    if (previous) {
      if (previous.signature !== signature) throw invalid("conflict");
      return previous.receipt;
    }
    const receipt = (async () => {
      if (input.attachments?.length && !inputHost?.supports("chat.send"))
        throw invalid("unsupported");
      const attachments =
        input.attachments?.length && inputHost
          ? await resolveOpenClawAttachments(
              inputHost.attachmentsDir,
              input.attachments,
              ownedBy,
              inputHost.attachmentLimits?.(),
            )
          : undefined;
      return request("chat.send", {
        sessionKey: input.sessionKey,
        agentId: input.agentId,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        message: input.text,
        ...(input.workContext && { workContext: input.workContext }),
        ...(attachments && { attachments }),
        ...(input.replyToId && { replyToId: input.replyToId }),
        ...(input.queueMode && { queueMode: input.queueMode }),
        deliver: false,
        idempotencyKey: input.requestId,
      });
    })()
      .then((value) => {
        const result = read(SendResult, value);
        if (result.status === "error") throw invalid("invalid");
        if (result.status === "timeout") throw invalid("unknown_delivery");
        return {
          sessionKey: input.sessionKey,
          sessionId: input.sessionId ?? null,
          runId: result.runId,
        };
      })
      .finally(() => sending.delete(input.requestId));
    sending.set(input.requestId, { signature, receipt });
    return receipt;
  }
  async function operate(
    input: Exclude<
      typeof OpenClawOperate.Type,
      { kind: "organize" | "outbox" | "rename" | "regenerateTitle" }
    > & { readonly workContext?: ProjectWorkContext },
    ownedBy?: string,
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
      case "fork": {
        const purpose = isOpenClawProjectSessionKey(input.sessionKey) ? "project" : "chat";
        const key = openClawSessionKey(input.agentId, input.requestId, purpose);
        scopedKey(input.agentId, key);
        const created = read(
          CreateResult,
          await request("sessions.create", {
            key,
            agentId: input.agentId,
            idempotencyKey: key,
            parentSessionKey: input.sessionKey,
            fork: true,
            ...(input.title ? { displayName: input.title } : {}),
          }),
        );
        if (!created.ok || created.key !== key) throw invalid("conflict");
        return {
          sessionKey: key,
          sessionId: created.sessionId ?? null,
          runId: created.runId ?? null,
        };
      }
      case "refreshProgress": {
        const refreshed = read(
          SendResult,
          await request("progressCard.refresh", {
            sessionKey: input.sessionKey,
            agentId: input.agentId,
            idempotencyKey: input.requestId,
          }),
        );
        return { ...receipt, runId: refreshed.runId };
      }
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
        return send(input, ownedBy);
      case "pendingInput": {
        const history = await observe(target, 60);
        if (history.sessionId !== input.sessionId) throw invalid("conflict");
        const item = history.pendingInputs?.items.find((entry) => entry.id === input.inputId);
        if (!item) throw invalid("conflict");
        if (input.action === "dismiss") {
          if (item.state === "queued") throw invalid("conflict");
          const result = read(
            Schema.Struct({ dismissedIds: strings, missingIds: strings }),
            await request("chat.pendingInputs.dismiss", { ...target, inputIds: [item.id] }),
          );
          if (!result.dismissedIds.includes(item.id) && !result.missingIds.includes(item.id))
            throw invalid("conflict");
        } else {
          if (!item.runId || item.state !== "queued") throw invalid("conflict");
          if (input.action === "steer") {
            if (item.steerNow?.status !== "available") throw invalid("conflict");
            const result = read(
              Schema.Struct({ status: Schema.String }),
              await request("chat.steerNow", { ...target, runId: item.runId }),
            );
            if (!["interrupted", "idle", "settled"].includes(result.status))
              throw invalid("conflict");
          } else {
            const result = read(
              AbortResult,
              await request("chat.abort", {
                ...target,
                runId: item.runId,
                userInitiated: true,
                ...(history.pendingInputs?.queuedCount != null && { discardPendingInput: true }),
              }),
            );
            if (!result.aborted) throw invalid("conflict");
          }
        }
        return receipt;
      }
      case "stop": {
        const history = await observe(target, 20, { kind: "latest" }, input.runId);
        const pending = history.pendingInputs;
        if (
          history.inFlightRun?.runId !== input.runId &&
          (history.sessionInfo?.status === "queued" ||
            history.inputReceipts?.some((entry) => entry.runId === input.runId && entry.queued) ||
            pending?.items.some(
              (entry) =>
                entry.runId === input.runId &&
                (entry.state !== "queued" || waitingInput(entry, pending)),
            ))
        )
          return receipt;
        const result = read(
          AbortResult,
          await request("chat.abort", { ...target, runId: input.runId, userInitiated: true }),
        );
        return result.aborted ? { ...receipt, runId: input.runId } : receipt;
      }
      case "stopAll": {
        const state = await observe(target, 20);
        await Promise.all(
          runningIds(state).map((runId) =>
            request("chat.abort", { ...target, runId, userInitiated: true }),
          ),
        );
        return receipt;
      }
      case "cancelQuestion":
      case "question": {
        const prompt = (await questions(target)).find((q) => q.id === input.id);
        if (!prompt) throw invalid("missing");
        if (
          (input.runId && input.runId !== prompt.runId) ||
          (input.expiresAtMs !== undefined && input.expiresAtMs !== prompt.expiresAtMs) ||
          (input.sessionId && (await currentSession(target))?.sessionId !== input.sessionId)
        )
          throw invalid("conflict");
        if (input.kind === "cancelQuestion") {
          await request("question.resolve", { id: prompt.id, cancel: true });
          return receipt;
        }
        if (
          input.secretStoreAllowedHosts !== undefined &&
          (prompt.questions.length !== 1 || prompt.questions[0]?.secretStore?.kind !== "secret")
        )
          throw invalid("invalid");
        const answers: Record<string, string[]> = Object.create(null);
        for (const field of prompt.questions) {
          const selected = Object.hasOwn(input.answers, field.questionId)
            ? input.answers[field.questionId]!
            : [];
          if (!selected.length && (!field.allowEmpty || field.secretStore))
            throw invalid("invalid");
          const labels = optionLabels(field);
          if (!field.multiSelect && selected.length > 1) throw invalid("invalid");
          answers[field.questionId] = selected.map((label) => {
            if (
              !label.length ||
              (!field.isSecret &&
                !field.secretStore &&
                field.presentation !== "form" &&
                !label.trim())
            )
              throw invalid("invalid");
            const opt = field.options[labels.indexOf(label)];
            if (!opt && field.resource?.userOptions) throw invalid("unsupported");
            if (!opt && field.options.length && !field.isOther) throw invalid("invalid");
            return opt?.value ?? label;
          });
        }
        await request("question.resolve", {
          id: prompt.id,
          answers: { answers },
          ...(input.secretStoreAllowedHosts !== undefined && {
            secretStoreAllowedHosts: input.secretStoreAllowedHosts,
          }),
          resolutionId: input.requestId,
        });
        return receipt;
      }
      case "approval": {
        const entry = (await approvals(target, input.approvalKind)).find((a) => a.id === input.id);
        if (!entry) throw invalid("missing");
        if (input.runId && input.runId !== entry.request.runId) throw invalid("conflict");
        if (!offeredDecisions(entry).includes(input.decision)) throw invalid("forbidden");
        if (input.sessionId || entry.request.sessionId || "delegated" in entry.request) {
          const session = await currentSession(target);
          if (
            !session ||
            (input.sessionId && session.sessionId !== input.sessionId) ||
            (entry.request.sessionId && session.sessionId !== entry.request.sessionId) ||
            !matchesDelegatedRun(entry.request, session)
          )
            throw invalid("conflict");
        }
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
      p.approvals.some(
        (a) =>
          matchesDelegatedRun(a.request, h.sessionInfo, h.inFlightRun?.runId) &&
          (a.request.runId === target.runId || (!a.request.runId && active)),
      )
    )
      return { status: "needs_you", preview: "" };
    if (active)
      return {
        status: "running",
        preview:
          h.inFlightRun?.runId === target.runId ? (h.inFlightRun.text ?? "").slice(-1000) : "",
      };
    const raw = await request("agent.wait", { runId: target.runId, timeoutMs: 1 });
    return terminalResult(target, raw, read(Wait, raw), h.sessionId);
  }

  function conflictingReceipt(target: ExactRun, result: typeof Wait.Type) {
    const receipt = result.terminalReceipt;
    return (
      (result.runId && result.runId !== target.runId) ||
      (receipt?.runId && receipt.runId !== target.runId) ||
      (receipt?.agentId && receipt.agentId !== target.agentId) ||
      (receipt?.sessionKey && receipt.sessionKey !== target.sessionKey) ||
      (target.sessionId && receipt?.sessionId && receipt.sessionId !== target.sessionId)
    );
  }

  // sessions.changed end has already settled the run; agent.wait can wait for its terminal receipt.
  async function completedRunResult(
    target: ExactRun,
    publication: "chat.final" | "sessions.changed" = "sessions.changed",
  ): Promise<RunResult> {
    scopedKey(target.agentId, target.sessionKey);
    const early = publication === "chat.final";
    const raw = await request("agent.wait", {
      runId: target.runId,
      timeoutMs: early ? 150 : 1_000,
    });
    const result = read(Wait, raw);
    if (conflictingReceipt(target, result)) return { status: "unavailable", preview: "" };
    const receipt = result.terminalReceipt;
    const bound = Boolean(
      target.sessionId && receipt?.runId === target.runId && receipt.sessionId === target.sessionId,
    );
    if (early) {
      const visible = result.terminalReply;
      if (bound && result.status === "ok" && visible?.disposition === "visible" && visible.text)
        return { status: "done", preview: visible.text.slice(0, 2000) };
      return { status: "unavailable", preview: "" };
    }
    if (result.status !== "ok" || bound)
      return terminalResult(target, raw, result, target.sessionId);
    // Older Gateways can omit the receipt's session binding; verify it against the scoped history.
    const history = await observe(target, 1);
    return terminalResult(target, raw, result, history.sessionId);
  }

  async function terminalResult(
    target: ExactRun,
    raw: unknown,
    result: typeof Wait.Type,
    sessionId: string | null | undefined,
  ): Promise<RunResult> {
    if (conflictingReceipt(target, result)) return { status: "unavailable", preview: "" };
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
      sessionId &&
      result.terminalReceipt?.sessionId === sessionId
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
  return {
    sessions,
    observeHookSession: reports.observeSession,
    chat,
    chatMessage,
    needsInput,
    pendingSessions,
    ensureSession,
    operate,
    runResult,
    completedRunResult,
    receivedInput,
  };
}

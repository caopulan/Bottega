// @effect-diagnostics nodeBuiltinImport:off -- Older Gateways can omit transcript IDs.
import * as NodeCrypto from "node:crypto";
import {
  mergeOpenClawLiveActivity,
  type OpenClawLiveActivity,
  type OpenClawChatMessage,
  type OpenClawMessageOrigin,
  type OpenClawToolCategory,
  type OpenClawToolDiff,
} from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { flag, integer, text } from "./wire.ts";
import { readT3SessionNotification } from "./t3Notification.ts";

const Metadata = Schema.Struct({
  id: text,
  truncated: flag,
  replyToId: Schema.optional(Schema.Unknown),
  replyToMessage: Schema.optional(Schema.Unknown),
  seq: integer,
  runId: text,
  recordTimestampMs: integer,
  kind: text,
  tokensBefore: integer,
  tokensAfter: integer,
  steerTargetRunId: text,
  media: Schema.optional(Schema.Array(Schema.Unknown)),
  mediaImageLayout: Schema.optional(
    Schema.Struct({ suppressedFactIndexes: Schema.optional(Schema.Array(Schema.Number)) }),
  ),
});
const ToolFields = {
  name: text,
  toolName: text,
  toolCallId: text,
  tool_call_id: text,
  toolUseId: text,
  tool_use_id: text,
  isError: flag,
  is_error: flag,
  details: Schema.optional(Schema.Unknown),
  content: Schema.optional(Schema.Unknown),
};
const Message = Schema.Struct({
  ...ToolFields,
  role: Schema.String,
  id: text,
  timestamp: Schema.optional(Schema.NullOr(Schema.Union([Schema.Number, Schema.String]))),
  text,
  runId: text,
  senderLabel: text,
  openclawDelivery: Schema.optional(Schema.Unknown),
  provenance: Schema.optional(Schema.Unknown),
  display: flag,
  excludeFromContext: Schema.optional(Schema.Unknown),
  isReasoning: flag,
  phase: text,
  customType: text,
  errorMessage: text,
  stopReason: text,
  openclawRunError: Schema.optional(Schema.NullOr(Schema.Struct({ summary: text }))),
  __openclaw: Schema.optional(Metadata),
});
const deliveryReply = Schema.decodeUnknownOption(Schema.Struct({ replyToId: text }));
const gatewayQuote = Schema.decodeUnknownOption(
  Schema.Struct({
    ok: Schema.Literal(true),
    message: Schema.Struct({
      role: Schema.Literals(["user", "assistant"]),
      display: flag,
      isReasoning: flag,
      text,
      content: Schema.optional(Schema.Unknown),
    }),
  }),
);
const inputProvenance = Schema.decodeUnknownOption(
  Schema.Struct({
    kind: Schema.String,
    sourceTool: text,
    sourceSessionKey: text,
    sourceRole: text,
    jobId: text,
  }),
);

type GatewayOrigin = Extract<OpenClawMessageOrigin, { kind: "gateway" }>;
function gatewayMessageOrigin(value: unknown): GatewayOrigin | undefined {
  const provenance = Option.getOrUndefined(inputProvenance(value));
  if (!provenance) return undefined;
  const tool = provenance.sourceTool ?? null;
  let event: GatewayOrigin["event"] | undefined;
  if (provenance.kind === "inter_session") {
    event =
      provenance.sourceRole === "subagent" || tool?.startsWith("subagent_")
        ? "subagent"
        : "session";
  } else if (provenance.kind === "internal_system") {
    switch (tool) {
      case "hook":
        event = "webhook";
        break;
      case "cron":
      case "plugin-command-schedule":
        event = "schedule";
        break;
      case "heartbeat":
        event = "heartbeat";
        break;
      case "session_goal_continue":
      case "session_goal_resume":
        event = "goal";
        break;
      case "exec":
      case "exec_approval_followup":
        event = "execution";
        break;
      case "session-companion":
      case "stalled-turn-recovery":
        event = "system";
        break;
    }
  }
  return event
    ? {
        kind: "gateway",
        event,
        sessionKey: provenance.sourceSessionKey ?? null,
        tool,
        jobId: provenance.jobId ?? null,
      }
    : undefined;
}
const Activity = Schema.Struct({
  itemId: Schema.String,
  toolCallId: text,
  kind: text,
  title: Schema.String,
  name: text,
  status: text,
  commandBearing: flag,
  unpairedCall: flag,
  phase: text,
  meta: text,
  summary: text,
  error: text,
  delegation: Schema.optional(
    Schema.Array(
      Schema.Struct({
        runId: text,
        childSessionKey: text,
        label: text,
        status: text,
      }),
    ),
  ),
});
const ActivityGroup = Schema.Struct({
  messageId: Schema.String,
  items: Schema.Array(Schema.Unknown),
});
const liveActivityEvent = Schema.decodeUnknownOption(
  Schema.Struct({
    runId: Schema.String,
    seq: integer,
    ts: integer,
    stream: Schema.Literals(["tool", "thinking"]),
    data: Schema.Struct({
      phase: text,
      name: text,
      toolCallId: text,
      itemId: text,
      text,
      display: flag,
      redacted: flag,
    }),
  }),
);
export function readOpenClawLiveActivity(raw: unknown) {
  const event = Option.getOrUndefined(liveActivityEvent(raw));
  if (
    !event ||
    !event.runId.trim() ||
    event.runId.length > 256 ||
    event.data.redacted ||
    event.data.display === false
  )
    return null;
  const { data, runId } = event;
  let change: OpenClawLiveActivity;
  if (event.stream === "thinking") {
    if (
      !data.itemId ||
      data.itemId !== data.itemId.trim() ||
      data.itemId.length > 256 ||
      data.phase === "persisted" ||
      typeof data.text !== "string"
    )
      return null;
    change = { kind: "thinking", id: data.itemId, text: clip(data.text, 4096) };
  } else {
    const id = data.toolCallId;
    if (!id || id !== id.trim() || id.length > 256) return null;
    if (data.phase === "result" || data.phase === "end") change = { kind: "tool", id, name: null };
    else if (data.phase === "start" && data.name)
      change = { kind: "tool", id, name: clip(data.name, 120) };
    else return null;
  }
  return { runId, seq: event.seq, at: event.ts, change };
}
export function liveOpenClawActivity(events: readonly unknown[] | undefined, runId: string) {
  let activity: readonly OpenClawLiveActivity[] = [];
  for (const raw of events ?? []) {
    const event = readOpenClawLiveActivity(raw);
    if (event?.runId === runId) activity = mergeOpenClawLiveActivity(activity, event.change);
  }
  return activity.length ? { activity } : {};
}
export const GatewaySessionFacts = Schema.Struct({
  key: text,
  createdVia: text,
  classification: text,
  systemSent: flag,
  createdActor: Schema.optional(Schema.NullOr(Schema.Struct({ type: text }))),
});
export const GatewayTranscript = Schema.Struct({
  messages: Schema.Array(Schema.Unknown),
  activity: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
  sessionInfo: Schema.optional(GatewaySessionFacts),
});

function externalWebhookBody(body: string) {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const begin = lines.findIndex((line) =>
    /^<<<EXTERNAL_UNTRUSTED_CONTENT id="[a-f0-9]+">>>$/u.test(line),
  );
  const marker = /^<<<EXTERNAL_UNTRUSTED_CONTENT id="([a-f0-9]+)">>>$/u.exec(
    lines[begin] ?? "",
  )?.[1];
  const end = marker
    ? lines.indexOf(`<<<END_EXTERNAL_UNTRUSTED_CONTENT id="${marker}">>>`, begin + 1)
    : -1;
  const task = lines[begin + 2];
  if (
    begin < 0 ||
    end <= begin + 4 ||
    lines[begin + 1] !== "Source: Webhook" ||
    !task?.startsWith("Task: ") ||
    lines[begin + 3] !== "---"
  )
    return null;
  return {
    body: lines.slice(begin + 4, end).join("\n"),
    sender: task.slice("Task: ".length),
  };
}

function mirroredAutomationInput(
  body: string,
  facts: typeof GatewaySessionFacts.Type | undefined,
  sequence: number | null | undefined,
) {
  if (
    !facts ||
    facts.createdVia !== "cron" ||
    facts.classification !== "cron" ||
    facts.systemSent !== true ||
    facts.createdActor?.type !== "system" ||
    sequence !== 1
  )
    return null;
  const job = /^agent:[^:]+:cron:([^:]+)(?::run:[^:]+)?$/u.exec(facts.key ?? "")?.[1];
  const received = /^Job ID: ([^\s|]+) \| Received: [^\r\n]+/u.exec(body)?.[1];
  if (!job || received !== job) return null;
  const webhook = externalWebhookBody(body);
  const origin: GatewayOrigin = {
    kind: "gateway",
    event: webhook ? "webhook" : "schedule",
    sessionKey: null,
    tool: webhook ? "hook" : "cron",
    jobId: job,
  };
  return {
    origin,
    body: webhook?.body ?? body,
    sender: webhook?.sender,
  };
}

export function hookAnnouncementDigest(text: string) {
  return NodeCrypto.createHash("sha256").update(text).digest("hex");
}

export function readHookReport(page: typeof GatewayTranscript.Type, final?: unknown) {
  if (page.messages.length !== 2) return null;
  const first = Option.getOrUndefined(decodeMessage(page.messages[0]));
  if (first?.role !== "user" || first.display === false || first.__openclaw?.truncated) return null;
  const hook = mirroredAutomationInput(
    publicText(first.content) || first.text || "",
    page.sessionInfo,
    first.__openclaw?.seq,
  );
  if (hook?.origin.event !== "webhook" || !hook.sender) return null;
  const report = readT3SessionNotification(hook.body);
  if (!report || (!report.origin.thread && !report.origin.unscopedThreadId)) return null;
  if (
    !["T3", "Bottega"].some(
      (name) => (name + " / " + report.origin.sender).slice(0, 120) === hook.sender,
    )
  )
    return null;
  if (final !== undefined) {
    const initial = Option.getOrUndefined(decodeMessage(page.messages[1]));
    const last = Option.getOrUndefined(decodeMessage(final));
    const run = initial?.__openclaw?.runId ?? initial?.runId;
    if (
      !run ||
      initial?.role !== "assistant" ||
      !last ||
      (last.__openclaw?.runId ?? last.runId) !== run
    )
      return null;
  }
  const reply = projectOpenClawTranscript({ messages: [final ?? page.messages[1]] }).at(-1);
  if (reply?.role !== "assistant" || !reply.text || reply.truncated || reply.stopped || !reply.at)
    return null;
  const prefix = "Hook " + hook.sender + ": ";
  // The isolated runner's pickSummaryFromOutput clips at 2,000 UTF-16 units before appending an ellipsis.
  const output = reply.text.trim();
  const summary =
    output.length > 2000 ? output.slice(0, 2000).replace(/[\uD800-\uDBFF]$/u, "") + "…" : output;
  return {
    origin: report.origin,
    at: reply.at,
    prefixLength: prefix.length,
    digest: hookAnnouncementDigest(prefix + summary),
  };
}

const Block = Schema.Struct({
  ...ToolFields,
  type: Schema.String,
  text,
  thinking: text,
  phase: text,
  display: flag,
  redacted: flag,
  id: text,
  alt: text,
  fileName: text,
  filename: text,
  mimeType: text,
  artifactId: text,
  url: text,
  viewId: text,
  title: text,
  preferredHeight: Schema.optional(Schema.Number),
  sizeBytes: Schema.optional(Schema.Number),
  preview: Schema.optional(Schema.Unknown),
  attachment: Schema.optional(Schema.Unknown),
  arguments: Schema.optional(Schema.Unknown),
  args: Schema.optional(Schema.Unknown),
  input: Schema.optional(Schema.Unknown),
  output: Schema.optional(Schema.Unknown),
});
const decodeBlock = Schema.decodeUnknownOption(Block);
const decodeMessage = Schema.decodeUnknownOption(Message);
const decodeActivityGroup = Schema.decodeUnknownOption(ActivityGroup);
const decodeActivity = Schema.decodeUnknownOption(Activity);
const decodeAttachment = Schema.decodeUnknownOption(
  Schema.Struct({
    label: text,
    filename: text,
    fileName: text,
    kind: text,
    mimeType: text,
    artifactId: text,
    url: text,
    sizeBytes: Schema.optional(Schema.Number),
  }),
);
const mediaFact = Schema.decodeUnknownOption(
  Schema.Struct({
    url: text,
    fileName: text,
    kind: text,
    contentType: text,
    sizeBytes: Schema.optional(Schema.Number),
  }),
);
const decodeArgs = Schema.decodeUnknownOption(
  Schema.Struct({
    command: text,
    path: text,
    file_path: text,
    query: text,
  }),
);

type Presentation = NonNullable<OpenClawChatMessage["presentation"]>;
type Part = Extract<Presentation, { kind: "content" }>["parts"][number];
type Media = Exclude<Part, { type: "text" }>;
type ActivityItem = typeof Activity.Type;
type Tool = Extract<Presentation, { kind: "tool" }>;
type ToolSource = Pick<typeof Block.Type, keyof typeof ToolFields>;
function clip(value: string, limit: number) {
  return value.length <= limit ? value : value.slice(0, limit - 1) + "…";
}

function isGatewayTruncatedText(value: string) {
  return (
    value.includes("[chat.history omitted:") ||
    /\n(?:\.\.\.|…)\(truncated\)(?:\.\.\.|…)?\s*$/u.test(value)
  );
}

const VALID_CANVAS_DOC_ID = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,256}$/;
const decodeCanvasPreview = Schema.decodeUnknownOption(
  Schema.Struct({
    kind: text,
    viewId: text,
    docId: text,
    id: text,
    url: text,
    entryUrl: text,
    title: text,
    preferredHeight: Schema.optional(Schema.Number),
  }),
);
const decodeCanvasToolEnvelope = Schema.decodeUnknownOption(
  Schema.Struct({
    kind: text,
    view: Schema.optional(Schema.Unknown),
    preview: Schema.optional(Schema.Unknown),
  }),
);

function parseCanvasDocId(viewId?: string | null, url?: string | null): string | null {
  const direct = viewId?.trim();
  if (direct && VALID_CANVAS_DOC_ID.test(direct)) return direct;
  const rawUrl = url?.trim();
  if (!rawUrl) return null;
  const match = /^\/__openclaw__\/canvas\/documents\/([^/?#]+)\/index\.html$/u.exec(rawUrl);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    return VALID_CANVAS_DOC_ID.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function normalizeWidgetHeight(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return rounded >= 80 && rounded <= 1200 ? rounded : undefined;
}

function canvasWidgetPart(input: {
  viewId?: string | null | undefined;
  url?: string | null | undefined;
  title?: string | null | undefined;
  preferredHeight?: number | undefined;
}): Media | null {
  const docId = parseCanvasDocId(input.viewId, input.url);
  if (!docId) return null;
  const preferredHeight = normalizeWidgetHeight(input.preferredHeight);
  const name = clip((input.title || "Widget").replace(/[\r\n]/g, " ").trim() || "Widget", 180);
  return {
    type: "widget",
    name,
    ...(preferredHeight !== undefined && { preferredHeight }),
    reference: { kind: "canvas", docId },
  };
}

function extractToolCanvasWidget(rawResult: unknown, detailText: string): Media | null {
  const candidates: unknown[] = [rawResult];
  if (detailText.trim().startsWith("{")) {
    try {
      candidates.push(JSON.parse(detailText));
    } catch {
      // Non-JSON tool output cannot carry a structured canvas descriptor.
    }
  }
  for (const candidate of candidates) {
    const envelope = Option.getOrUndefined(decodeCanvasToolEnvelope(candidate));
    const inner = Option.getOrUndefined(
      decodeCanvasPreview(envelope?.view ?? envelope?.preview ?? candidate),
    );
    if (!inner && envelope?.kind !== "canvas") continue;
    const widget = canvasWidgetPart({
      viewId: inner?.viewId ?? inner?.docId ?? inner?.id,
      url: inner?.url ?? inner?.entryUrl,
      title: inner?.title,
      preferredHeight: inner?.preferredHeight,
    });
    if (widget) return widget;
  }
  return null;
}

function extractCanvasShortcodes(rawText: string): { text: string; widgets: Media[] } {
  if (!rawText.includes("[embed")) return { text: rawText, widgets: [] };
  const codeRanges: Array<[number, number]> = [];
  for (const fence of [/```[\s\S]*?```/g, /`[^`\n]+`/g]) {
    let match: RegExpExecArray | null;
    while ((match = fence.exec(rawText)) !== null) {
      codeRanges.push([match.index, match.index + match[0].length]);
    }
  }
  const inCode = (index: number) =>
    codeRanges.some(([start, end]) => index >= start && index < end);
  const matches: Array<{ start: number; end: number; attrs: string }> = [];
  for (const pattern of [
    /\[embed\s+([^\]]*?[^\]/])\]([\s\S]*?)\[\/embed\]/gi,
    /\[embed\s+([^\]]*?)\/\]/gi,
  ]) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rawText)) !== null) {
      if (!inCode(match.index)) {
        matches.push({
          start: match.index,
          end: match.index + match[0].length,
          attrs: match[1] ?? "",
        });
      }
    }
  }
  if (!matches.length) return { text: rawText, widgets: [] };
  matches.sort((a, b) => a.start - b.start);
  const widgets: Media[] = [];
  let cursor = 0;
  let out = "";
  for (const entry of matches) {
    if (entry.start < cursor) continue;
    out += rawText.slice(cursor, entry.start);
    const attrs: Record<string, string> = {};
    const attrRe = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(entry.attrs)) !== null) {
      const key = attrMatch[1]?.toLowerCase();
      const val = (attrMatch[2] ?? attrMatch[3] ?? "").trim();
      if (key && val) attrs[key] = val;
    }
    const widget =
      !attrs.target || attrs.target === "assistant_message"
        ? canvasWidgetPart({
            viewId: attrs.ref,
            url: attrs.url,
            title: attrs.title,
            preferredHeight: attrs.height ? Number(attrs.height) : undefined,
          })
        : null;
    if (widget) widgets.push(widget);
    else out += rawText.slice(entry.start, entry.end);
    cursor = entry.end;
  }
  out += rawText.slice(cursor);
  return { text: out.trim() ? out : "", widgets };
}

function mediaPart(block: typeof Block.Type): Media | null {
  if (block.type === "canvas") {
    const preview = Option.getOrUndefined(decodeCanvasPreview(block.preview));
    return canvasWidgetPart({
      viewId: preview?.viewId ?? preview?.docId ?? preview?.id ?? block.viewId,
      url: preview?.url ?? preview?.entryUrl ?? block.url,
      title: preview?.title ?? block.title ?? block.name,
      preferredHeight: preview?.preferredHeight ?? block.preferredHeight,
    });
  }
  const a = Option.getOrUndefined(decodeAttachment(block.attachment));
  const kind = a?.kind || a?.mimeType?.split("/")[0] || block.mimeType?.split("/")[0];
  let type: Media["type"];
  switch (block.type) {
    case "image":
    case "image_url":
    case "input_image":
      type = "image";
      break;
    case "audio":
    case "input_audio":
      type = "audio";
      break;
    case "video":
    case "input_video":
      type = "video";
      break;
    case "attachment_error":
      type = "attachment_error";
      break;
    case "attachment":
    case "document":
    case "file":
    case "input_file":
      type = kind === "image" || kind === "audio" || kind === "video" ? kind : "file";
      break;
    default:
      return null;
  }
  const filename =
    a?.label || a?.filename || a?.fileName || block.filename || block.fileName || block.name;
  const name = filename?.split(/[\\/]/).pop() || block.alt || "";
  const artifactId = a?.artifactId || block.artifactId;
  const source = a?.url || block.url;
  const url = source && source.length <= 4096 ? URL.parse(source) : null;
  const mimeType = a?.mimeType || block.mimeType;
  const sizeBytes = a?.sizeBytes ?? block.sizeBytes;
  const reference =
    type === "attachment_error"
      ? undefined
      : artifactId && artifactId.length <= 1024
        ? { kind: "artifact" as const, artifactId }
        : url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
          ? { kind: "external" as const, url: url.href }
          : undefined;
  return {
    type,
    name: clip(name.replace(/[\r\n]/g, " ").trim(), 180),
    ...(mimeType && { mimeType: clip(mimeType, 200) }),
    ...(sizeBytes !== undefined &&
      Number.isSafeInteger(sizeBytes) &&
      sizeBytes >= 0 && { sizeBytes }),
    ...(reference && { reference }),
  };
}

function persistedMediaParts(metadata: typeof Metadata.Type | undefined): Media[] {
  if (!metadata?.id || !metadata.media?.length) return [];
  const messageId = metadata.id;
  const hidden = new Set(metadata.mediaImageLayout?.suppressedFactIndexes ?? []);
  return metadata.media
    .flatMap((raw, index): Media[] => {
      if (hidden.has(index)) return [];
      const entry = Option.getOrUndefined(mediaFact(raw));
      if (
        !entry?.url ||
        !/^media:\/\/inbound\/[a-z0-9%._~-]+$/iu.test(entry.url) ||
        entry.url.length > 1024
      )
        return [];
      const type =
        entry.kind === "image" || entry.kind === "audio" || entry.kind === "video"
          ? entry.kind
          : "file";
      const name = (entry.fileName ?? "").split(/[\\/]/).at(-1)?.slice(0, 180) ?? "";
      return [
        {
          type,
          name,
          ...(entry.contentType && { mimeType: clip(entry.contentType, 200) }),
          ...(entry.sizeBytes !== undefined &&
            Number.isSafeInteger(entry.sizeBytes) &&
            entry.sizeBytes >= 0 && { sizeBytes: entry.sizeBytes }),
          reference: { kind: "message-media", source: entry.url, messageId },
        },
      ];
    })
    .slice(0, 32);
}
function partText(part: Part) {
  if (part.type === "text") return part.text;
  const labels = {
    image: "Image",
    audio: "Audio",
    video: "Video",
    file: "File",
    widget: "Widget",
    attachment_error: "Attachment unavailable",
  };
  return "[" + labels[part.type] + (part.name ? ": " + part.name : "") + "]";
}

function boundedParts(parts: Part[], limit: number) {
  let remaining = limit;
  const bounded: Part[] = [];
  for (const part of parts) {
    if (remaining <= 0) break;
    const value = part.type === "text" ? { ...part, text: clip(part.text, remaining) } : part;
    bounded.push(value);
    remaining -= partText(value).length + 1;
  }
  return bounded;
}

function visibleBlocks(content: unknown) {
  if (!Array.isArray(content)) return [];
  return content.flatMap((raw) => {
    const block = Option.getOrUndefined(decodeBlock(raw));
    return block && block.display !== false && !block.redacted ? [block] : [];
  });
}

function publicText(content: unknown) {
  if (typeof content === "string") return content;
  return visibleBlocks(content)
    .map((b) => {
      if (isText(b.type)) return b.text;
      const media = mediaPart(b);
      return media ? partText(media) : undefined;
    })
    .filter(Boolean)
    .join("\n");
}

export function queuedOpenClawUserMessage(raw: unknown) {
  const message = Option.getOrUndefined(decodeMessage(raw));
  if (message?.role !== "user" || message.display === false) return null;
  const provenance = Option.getOrUndefined(inputProvenance(message.provenance));
  if (provenance?.kind === "internal_system" || provenance?.kind === "inter_session") return null;
  return clip(publicText(message.content) || message.text || "", 32_000);
}

function isText(type: string) {
  return type === "text" || type === "input_text" || type === "output_text";
}

function toolType(type: string) {
  switch (type.toLowerCase()) {
    case "toolcall":
    case "tool_call":
    case "tooluse":
    case "tool_use":
      return "call";
    case "tool":
    case "function":
    case "toolresult":
    case "tool_result":
      return "result";
    default:
      return null;
  }
}

function toolId(source: ToolSource) {
  return source.toolCallId || source.tool_call_id || source.toolUseId || source.tool_use_id;
}

function toolStatus(
  item: ActivityItem | undefined,
  source: ToolSource,
  result: boolean,
): Tool["status"] {
  if (item?.unpairedCall) return undefined;
  switch (item?.status) {
    case "running":
    case "completed":
    case "failed":
    case "blocked":
    case "skipped":
      return item.status;
  }
  const error = source.isError ?? source.is_error;
  return result && error != null ? (error ? "failed" : "completed") : undefined;
}

function normalizeToolKey(rawName: string | null | undefined): string {
  const trimmed = rawName?.trim().toLowerCase();
  if (!trimmed) return "";
  const firstToken = trimmed.split(/\s+/)[0] ?? trimmed;
  const tail = firstToken.split(/[/:.]/).at(-1) ?? firstToken;
  return tail.replace(/-/g, "_");
}

function classifyToolCategory(
  rawName: string | null | undefined,
  commandBearing?: boolean | null,
): OpenClawToolCategory | undefined {
  const key = normalizeToolKey(rawName);
  switch (key) {
    case "exec":
    case "bash":
    case "shell":
    case "run_command":
    case "run_terminal_cmd":
    case "terminal":
    case "process":
      return "command";
    case "read":
    case "read_file":
    case "readfile":
    case "notebookread":
    case "notebook_read":
    case "view_image":
      return "read";
    case "edit":
    case "apply_patch":
    case "applypatch":
    case "patch":
    case "edit_file":
    case "multiedit":
    case "multi_edit":
    case "notebookedit":
    case "notebook_edit":
    case "replace_string":
      return "edit";
    case "write":
    case "write_file":
    case "create_file":
      return "write";
    case "grep":
    case "glob":
    case "find":
    case "ls":
    case "list":
    case "search":
    case "codebase_search":
    case "web_search":
    case "web_fetch":
    case "webfetch":
    case "fetch":
    case "sessions_search":
    case "memory_search":
      return "search";
    case "sessions_spawn":
    case "subagents":
    case "agents_wait":
    case "delegate_task":
      return "subagent";
    default:
      return commandBearing ? "command" : undefined;
  }
}

function parseUnifiedPatchDiff(patchText: string): OpenClawToolDiff | undefined {
  if (!patchText.includes("@@") && !patchText.includes("*** Begin Patch")) return undefined;
  const oldLines: string[] = [];
  const newLines: string[] = [];
  let inHunk = false;
  for (const line of patchText.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("@@")) {
      inHunk = true;
      continue;
    }
    if (
      line.startsWith("*** ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("diff --git ")
    ) {
      inHunk = false;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("-")) oldLines.push(line.slice(1));
    else if (line.startsWith("+")) newLines.push(line.slice(1));
    else if (line.startsWith(" ")) {
      oldLines.push(line.slice(1));
      newLines.push(line.slice(1));
    }
  }
  if (!oldLines.length && !newLines.length) return undefined;
  const oldText = oldLines.join("\n").slice(0, 16_384);
  const newText = newLines.join("\n").slice(0, 16_384);
  return oldText === newText ? undefined : { oldText, newText };
}

function readDiffPair(
  record: Record<string, unknown>,
): { oldText: string; newText: string } | null {
  const oldVal =
    record.oldText ?? record.old_string ?? record.old_text ?? record.Target ?? record.target;
  const newVal =
    record.newText ??
    record.new_string ??
    record.new_text ??
    record.Replacement ??
    record.replacement;
  if (typeof oldVal === "string" && typeof newVal === "string") {
    return { oldText: oldVal, newText: newVal };
  }
  return null;
}

function extractToolDiff(
  rawArgs: unknown,
  category: OpenClawToolCategory | undefined,
): OpenClawToolDiff | undefined {
  let parsed = rawArgs;
  if (typeof rawArgs === "string") {
    const trimmed = rawArgs.trim();
    if (trimmed.startsWith("{")) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return parseUnifiedPatchDiff(trimmed);
      }
    } else {
      return parseUnifiedPatchDiff(trimmed);
    }
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  const direct = readDiffPair(record);
  if (direct) {
    const oldText = direct.oldText.slice(0, 16_384);
    const newText = direct.newText.slice(0, 16_384);
    return oldText === newText ? undefined : { oldText, newText };
  }
  const edits = Array.isArray(record.edits)
    ? record.edits
    : Array.isArray(record.Edits)
      ? record.Edits
      : null;
  if (edits?.length) {
    const pairs = edits
      .flatMap((entry) =>
        typeof entry === "object" && entry !== null
          ? [readDiffPair(entry as Record<string, unknown>)]
          : [],
      )
      .filter((pair): pair is { oldText: string; newText: string } => pair !== null);
    if (pairs.length) {
      const oldText = pairs
        .map((p) => p.oldText)
        .join("\n…\n")
        .slice(0, 16_384);
      const newText = pairs
        .map((p) => p.newText)
        .join("\n…\n")
        .slice(0, 16_384);
      return oldText === newText ? undefined : { oldText, newText };
    }
  }
  const patchText =
    typeof record.patch === "string"
      ? record.patch
      : typeof record.diff === "string"
        ? record.diff
        : typeof record.input === "string"
          ? record.input
          : undefined;
  if (patchText) {
    const patchDiff = parseUnifiedPatchDiff(patchText);
    if (patchDiff) return patchDiff;
  }
  if (category === "write" && typeof record.content === "string" && record.content.trim()) {
    return { oldText: "", newText: record.content.slice(0, 16_384) };
  }
  return undefined;
}

const resultFacts = Schema.decodeUnknownOption(
  Schema.Struct({
    exitCode: integer,
    childSessionKey: text,
  }),
);
function displayedToolFields(
  args:
    | {
        command?: string | null | undefined;
        path?: string | null | undefined;
        file_path?: string | null | undefined;
      }
    | undefined,
  rawResult: unknown,
  rawArgs?: unknown,
  rawToolName?: string | null,
  item?: ActivityItem,
) {
  const result = Option.getOrUndefined(resultFacts(rawResult));
  const filePath = args?.path || args?.file_path;
  const category = classifyToolCategory(
    rawToolName || item?.name || item?.title,
    item?.commandBearing,
  );
  const diff =
    category === "edit" || category === "write" ? extractToolDiff(rawArgs, category) : undefined;
  const delegationChild = item?.delegation?.find(
    (d) =>
      d.childSessionKey &&
      /^agent:[a-z0-9_-]+:[^\s]+$/u.test(d.childSessionKey) &&
      d.childSessionKey.length <= 1024,
  )?.childSessionKey;
  const validResultChild =
    result?.childSessionKey &&
    /^agent:[a-z0-9_-]+:[^\s]+$/u.test(result.childSessionKey) &&
    result.childSessionKey.length <= 1024
      ? result.childSessionKey
      : delegationChild;
  const subagentCount = item?.delegation?.length
    ? item.delegation.length
    : normalizeToolKey(rawToolName || item?.name) === "sessions_spawn"
      ? 1
      : undefined;
  return {
    ...(category && { category }),
    ...(args?.command && { command: clip(args.command, 4096) }),
    ...(filePath && { filePath: clip(filePath, 1024) }),
    ...(diff && { diff }),
    ...(result?.exitCode != null && { exitCode: result.exitCode }),
    ...(validResultChild && { childSessionKey: validResultChild }),
    ...(subagentCount !== undefined && subagentCount > 0 && { subagentCount }),
  };
}

// The Gateway exposes this nested tool even when it suppresses the enclosing scheduled reply.
const decodeNoChangeReceipt = Schema.decodeUnknownOption(
  Schema.Struct({
    arguments: Schema.Struct({
      action: Schema.Literal("record_result"),
      outcome: Schema.Literal("no_change"),
    }),
    details: Schema.Struct({ ok: Schema.Literal(true) }),
    content: Schema.Tuple([
      Schema.Struct({
        type: Schema.Literal("text"),
        text: Schema.fromJsonString(
          Schema.Struct({ ok: Schema.Literal(true), outcome: Schema.Literal("no_change") }),
        ),
      }),
    ]),
  }),
  { onExcessProperty: "error" },
);

function isNoChangeReceipt(
  message: typeof Message.Type,
  blocks: readonly (typeof Block.Type)[],
  items: readonly ActivityItem[],
) {
  if (
    message.role !== "custom" ||
    message.customType !== "openclaw.nested-tool.v1" ||
    message.excludeFromContext !== true ||
    !(message.__openclaw?.runId || message.runId) ||
    message.__openclaw?.truncated ||
    message.__openclaw?.media?.length ||
    message.errorMessage ||
    message.openclawRunError ||
    message.isError ||
    message.is_error ||
    message.stopReason ||
    message.text ||
    !Array.isArray(message.content) ||
    message.content.length !== 2
  )
    return false;
  const [item] = items;
  if (
    items.length !== 1 ||
    !item?.toolCallId ||
    item.unpairedCall ||
    item.name !== "automations" ||
    item.phase !== "end" ||
    item.status !== "completed" ||
    item.error ||
    item.summary ||
    item.meta ||
    item.delegation?.length ||
    item.commandBearing
  )
    return false;
  const [call, result] = blocks;
  return (
    call?.type === "toolCall" &&
    call.name === "automations" &&
    call.id === item.toolCallId &&
    !call.isError &&
    !call.is_error &&
    result?.type === "toolResult" &&
    result.toolName === "automations" &&
    result.toolCallId === call.id &&
    result.isError === false &&
    !result.is_error &&
    !result.text &&
    result.output === undefined &&
    Option.isSome(
      decodeNoChangeReceipt({
        arguments: call.arguments,
        details: result.details,
        content: result.content,
      }),
    )
  );
}

type ToolFragment = {
  index: number;
  details: string[];
  rawDetails: string[];
  presentation: Tool;
  result: boolean;
};

function mergeToolResults(
  rows: OpenClawChatMessage[],
  pairs: Map<string, ToolFragment[]>,
  mergedLimit = 8192,
) {
  const merged = new Set<number>();
  for (const fragments of pairs.values()) {
    // Older transcripts reuse call IDs. Only one ordered call/result pair establishes an outcome.
    const [call, result] = fragments;
    if (fragments.length !== 2 || !call || !result || call.result || !result.result) continue;
    const row = rows[call.index]!;
    const resultRow = rows[result.index]!;
    const combinedRaw = [...new Set([...call.rawDetails, ...result.rawDetails])].join("\n");
    const resultRaw = result.rawDetails.join("\n");
    const resultTruncated = Boolean(
      resultRow.truncated || resultRaw.length > mergedLimit || isGatewayTruncatedText(resultRaw),
    );
    const mergedTruncated = Boolean(
      row.truncated ||
      resultTruncated ||
      combinedRaw.length > mergedLimit ||
      isGatewayTruncatedText(combinedRaw),
    );
    const fullSourceId =
      resultTruncated &&
      resultRow.sourceMessageId &&
      resultRow.sourceMessageId !== row.sourceMessageId
        ? resultRow.sourceMessageId
        : row.fullSourceId;
    rows[call.index] = {
      ...row,
      ...(resultRow.id !== row.id ? { mergedResultId: resultRow.id } : {}),
      ...(mergedTruncated ? { truncated: true } : {}),
      ...(fullSourceId ? { fullSourceId } : {}),
      text: clip([...new Set([...call.details, ...result.details])].join("\n"), mergedLimit),
      presentation: {
        ...call.presentation,
        ...result.presentation,
        title: result.presentation.title || call.presentation.title,
      },
    };
    merged.add(result.index);
  }
  return merged.size ? rows.filter((_, index) => !merged.has(index)) : rows;
}

function activityGroups(
  page: typeof GatewayTranscript.Type,
  messages: ReadonlyArray<typeof Message.Type>,
) {
  const groups = new Map<
    string,
    { items: ActivityItem[]; unused: Set<ActivityItem>; last?: typeof Message.Type }
  >();
  for (const raw of page.activity ?? []) {
    const group = Option.getOrUndefined(decodeActivityGroup(raw));
    if (!group) continue;
    let entries = groups.get(group.messageId);
    if (!entries) {
      entries = { items: [], unused: new Set() };
      groups.set(group.messageId, entries);
    }
    for (const item of group.items) {
      const decoded = Option.getOrUndefined(decodeActivity(item));
      if (decoded) {
        entries.items.push(decoded);
        entries.unused.add(decoded);
      }
    }
  }
  for (const message of messages) {
    const sourceId = message.__openclaw?.id || message.id;
    const group = sourceId && groups.get(sourceId);
    if (group) group.last = message;
  }
  return groups;
}

export function projectOpenClawTranscript(
  page: typeof GatewayTranscript.Type,
  limit = 32_000,
  view: "chat" | "automationRun" = "chat",
): OpenClawChatMessage[] {
  const messages = page.messages.flatMap((raw) => {
    const message = Option.getOrUndefined(decodeMessage(raw));
    return message && message.display !== false && message.customType !== "openclaw.runtime-context"
      ? [message]
      : [];
  });
  const groups = activityGroups(page, messages);
  const rows: OpenClawChatMessage[] = [];
  const siblings = new Map<string, number>();
  const pairs = new Map<string, ToolFragment[]>();
  let turn = 0;
  const yieldedTurn: { current: { detail?: string } | null } = { current: null };
  for (const m of messages) {
    const meta = m.__openclaw;
    const resultEnvelope = toolType(m.role) === "result";
    const role = resultEnvelope
      ? "tool"
      : m.role === "custom" && m.display === true
        ? "system"
        : m.role;
    if (role !== "user" && role !== "assistant" && role !== "system" && role !== "tool") continue;
    const origin =
      role === "user" || role === "system" ? gatewayMessageOrigin(m.provenance) : undefined;
    const preserveEnvelope =
      origin?.event === "webhook" ||
      (!origin && role === "user" && meta?.seq === 1 && page.sessionInfo?.createdVia === "cron");
    if ((role === "user" && !meta?.steerTargetRunId) || meta?.kind === "reset") turn++;
    const runId = meta?.runId || m.runId;
    const stopped =
      role === "assistant" &&
      (m.stopReason === "aborted" ||
        m.stopReason === "cancelled" ||
        m.stopReason === "interrupted");
    const sourceId = meta?.id || m.id;
    const replyId =
      typeof meta?.replyToId === "string" && meta.replyToId.trim()
        ? meta.replyToId
        : Option.getOrUndefined(deliveryReply(m.openclawDelivery))?.replyToId;
    const quoted = replyId && Option.getOrUndefined(gatewayQuote(meta?.replyToMessage))?.message;
    const quoteText =
      quoted && quoted.display !== false && !quoted.isReasoning
        ? clip(publicText(quoted.content) || quoted.text || "", 180)
        : "";
    const base =
      sourceId ??
      String(meta?.seq ?? NodeCrypto.createHash("sha256").update(JSON.stringify(m)).digest("hex"));
    const sibling = siblings.get(base) ?? 0;
    siblings.set(base, sibling + 1);
    const id = base + ":" + sibling;
    let ordinal = 0;
    const startIndex = rows.length;
    const stamp =
      typeof m.timestamp === "number"
        ? m.timestamp
        : (meta?.recordTimestampMs ?? (m.timestamp ? Date.parse(m.timestamp) : 0));
    const at = Number.isFinite(stamp) && Math.abs(stamp) <= 8.64e15 ? stamp : 0;
    const add = (
      rowRole: OpenClawChatMessage["role"],
      body: string,
      presentation?: Presentation,
      wasTruncated?: boolean,
    ) => {
      const index = ordinal++;
      const plainContent =
        !presentation ||
        (presentation.kind === "content" &&
          presentation.parts.length === 1 &&
          presentation.parts[0]?.type === "text");
      const mirrored =
        !origin && role === "user" && rowRole === role && plainContent
          ? mirroredAutomationInput(body, page.sessionInfo, meta?.seq)
          : null;
      const externalInput =
        (origin && rowRole === role && (!presentation || presentation.kind === "content")
          ? origin
          : undefined) ?? mirrored?.origin;
      const externalBody = mirrored?.body ?? body;
      const notification =
        externalInput?.event === "webhook" && plainContent
          ? (readT3SessionNotification(externalBody) ??
            readT3SessionNotification(externalWebhookBody(externalBody)?.body ?? ""))
          : null;
      const effectiveBody = notification?.body ?? externalBody;
      const displayed = clip(effectiveBody, limit);
      const isTruncated = Boolean(
        wasTruncated ||
        meta?.truncated === true ||
        effectiveBody.length > limit ||
        isGatewayTruncatedText(effectiveBody),
      );
      const displayedPresentation: Presentation | undefined =
        notification || (mirrored?.body !== undefined && mirrored.body !== body)
          ? { kind: "content", parts: [{ type: "text", text: displayed }] }
          : presentation;
      rows.push({
        id: index ? id + ":" + index : id,
        ...(sourceId &&
          sourceId === sourceId.trim() &&
          sourceId.length <= 1024 && { sourceMessageId: sourceId }),
        ...(isTruncated && { truncated: true }),
        ...(replyId &&
          replyId === replyId.trim() &&
          replyId.length <= 1024 && {
            replyToId: replyId,
            ...(quoteText && { replyPreview: quoteText }),
          }),
        at,
        role: externalInput ? "system" : rowRole,
        ...(externalInput?.event === "webhook" && { source: "webhook" as const }),
        ...(externalInput && { origin: notification?.origin ?? externalInput }),
        text: displayed,
        ...(displayedPresentation && { presentation: displayedPresentation }),
        ...((notification?.origin.sender || mirrored?.sender || m.senderLabel) && {
          senderLabel: notification?.origin.sender || mirrored?.sender || m.senderLabel || "",
        }),
        ...(runId && { runId }),
      });
    };
    if (meta?.kind === "compaction" || meta?.kind === "reset" || meta?.kind === "resume") {
      if (meta.kind === "reset" || meta.kind === "resume") yieldedTurn.current = null;
      const resumeText = (publicText(m.content) || m.text || "").trim();
      add(
        "system",
        resumeText || meta.kind,
        meta.kind === "reset"
          ? { kind: "reset" }
          : meta.kind === "resume"
            ? {
                kind: "resume",
                ...(resumeText && { detail: clip(resumeText, 256) }),
              }
            : {
                kind: "compaction",
                ...(meta.tokensBefore != null && { beforeTokenCount: meta.tokensBefore }),
                ...(meta.tokensAfter != null && { afterTokenCount: meta.tokensAfter }),
              },
      );
      continue;
    }
    const group = sourceId ? groups.get(sourceId) : undefined;
    const blocks = visibleBlocks(m.content);
    if (
      view === "chat" &&
      sibling === 0 &&
      group?.last === m &&
      isNoChangeReceipt(m, blocks, group.items)
    )
      continue;
    if (yieldedTurn.current && !resultEnvelope && role !== "tool") {
      const resumeDetail =
        origin?.event === "subagent"
          ? "Subagent completed"
          : origin?.event === "goal"
            ? "Goal continuation"
            : yieldedTurn.current.detail;
      yieldedTurn.current = null;
      rows.push({
        id: id + ":resume",
        at,
        role: "system",
        text: resumeDetail || "Resumed",
        presentation: {
          kind: "resume",
          ...(resumeDetail ? { detail: clip(resumeDetail, 256) } : {}),
        },
      });
    }
    if (
      m.customType === "run-failed-before-reply" ||
      (role === "assistant" && m.stopReason === "error")
    ) {
      const body = m.openclawRunError?.summary || m.errorMessage || publicText(m.content) || m.text;
      add("system", body || "", { kind: "error" });
      continue;
    }
    if (m.isReasoning) {
      const thinkingText = blocks
        .map((b) => (b.type === "thinking" ? b.thinking : isText(b.type) ? b.text : undefined))
        .filter((v): v is string => Boolean(v?.trim()))
        .join("\n");
      const body = thinkingText || (typeof m.content === "string" ? m.content : "") || m.text || "";
      if (body.trim()) {
        add("assistant", body, { kind: "reasoning" }, body.length > limit);
      }
      continue;
    }
    const toolWidgets: Media[] = [];
    const addTool = (
      source: ToolSource,
      callId: string | null | undefined,
      result: boolean,
      detail: string,
      item?: ActivityItem,
      args?: Parameters<typeof displayedToolFields>[0],
      rawArgs?: unknown,
      rawResult?: unknown,
    ) => {
      if (group && !item) {
        const matches = (candidate: ActivityItem) =>
          !callId || candidate.toolCallId === callId || candidate.itemId === "tool:" + callId;
        for (const candidate of group.unused) {
          if (matches(candidate)) {
            item = candidate;
            break;
          }
        }
        item ??= callId ? group.items.find(matches) : undefined;
        if (!item) return;
      }
      if (item) group?.unused.delete(item);
      const pair = item?.toolCallId || callId || item?.itemId;
      const status = toolStatus(item, source, result);
      const rawToolName = source.toolName || source.name || item?.name;
      const name = item?.title || rawToolName || "";
      if (normalizeToolKey(rawToolName || name) === "sessions_yield") {
        const hint = (item?.summary || item?.meta || detail || "").trim();
        yieldedTurn.current = hint ? { detail: clip(hint, 256) } : {};
      }
      const title = clip([name, item?.meta].filter(Boolean).join(" "), 512);
      const toolLimit = limit > 32_000 ? limit : 4096;
      const rawDetails = [
        item?.summary,
        item?.error,
        result || !item?.meta?.includes(detail) ? detail : "",
      ].filter((value): value is string => Boolean(value));
      const details = rawDetails.map((value) => clip(value, toolLimit));
      const toolTruncated = rawDetails.some(
        (value) => value.length > toolLimit || isGatewayTruncatedText(value),
      );
      const resolvedFields = displayedToolFields(
        args,
        rawResult,
        rawArgs,
        rawToolName || name,
        item,
      );
      const presentation: Tool = {
        kind: "tool",
        title,
        ...(status && { status }),
        ...resolvedFields,
      };
      if (pair && !item?.unpairedCall) {
        const key = JSON.stringify([turn, runId || "", pair]);
        const fragments = pairs.get(key) ?? [];
        fragments.push({ index: rows.length, details, rawDetails, presentation, result });
        pairs.set(key, fragments);
      }
      add("tool", clip([...new Set(details)].join("\n"), toolLimit), presentation, toolTruncated);
      if (result) {
        const widget = extractToolCanvasWidget(rawResult, detail);
        if (widget) toolWidgets.push(widget);
      }
    };
    if (resultEnvelope) {
      const nested = blocks.find((block) => toolType(block.type) === "result");
      const body =
        publicText(m.content) ||
        publicText(nested?.content ?? nested?.output) ||
        nested?.text ||
        m.text ||
        "";
      const rawOut = m.details ?? nested?.output;
      addTool(
        m,
        toolId(m) || (nested && toolId(nested)),
        true,
        body,
        undefined,
        undefined,
        undefined,
        rawOut,
      );
      if (toolWidgets.length) {
        add("assistant", toolWidgets.map(partText).join("\n"), {
          kind: "content",
          parts: [...toolWidgets],
        });
      }
    } else {
      let parts: Part[] = [];
      let rawTextTruncated = false;
      const seenCanvasDocs = new Set<string>();
      const pushWidget = (widget: Media) => {
        if (widget.reference?.kind === "canvas") {
          if (seenCanvasDocs.has(widget.reference.docId)) return;
          seenCanvasDocs.add(widget.reference.docId);
        }
        parts.push(widget);
      };
      const pushTextWithShortcodes = (rawValue: string) => {
        const { text: stripped, widgets } =
          role === "assistant"
            ? extractCanvasShortcodes(rawValue)
            : { text: rawValue, widgets: [] };
        if (stripped) {
          if (!preserveEnvelope && stripped.length > limit) rawTextTruncated = true;
          parts.push({ type: "text", text: preserveEnvelope ? stripped : clip(stripped, limit) });
        }
        for (const widget of widgets) pushWidget(widget);
      };
      const flush = () => {
        if (!parts.length) return;
        const totalUnboundedLen = parts.reduce((acc, p) => acc + partText(p).length + 1, 0);
        if (!preserveEnvelope && totalUnboundedLen > limit + 1) rawTextTruncated = true;
        const bounded =
          preserveEnvelope && parts.every((part) => part.type === "text")
            ? parts
            : boundedParts(parts, limit);
        const body = bounded.map(partText).join("\n");
        const rich = bounded.some((p) => p.type !== "text");
        add(
          role,
          body,
          rich
            ? { kind: "content", parts: bounded }
            : m.phase === "commentary" && role === "assistant"
              ? { kind: "commentary" }
              : undefined,
          rawTextTruncated,
        );
        parts = [];
        rawTextTruncated = false;
      };
      if (typeof m.content === "string" || !m.content) {
        const value = typeof m.content === "string" ? m.content : m.text;
        if (value) pushTextWithShortcodes(value);
      }
      for (const b of blocks) {
        const op = toolType(b.type);
        if (op) {
          flush();
          const rawArgs = b.arguments ?? b.args ?? b.input;
          const args = Option.getOrUndefined(decodeArgs(rawArgs));
          const rawOut = b.output ?? b.details;
          const detail =
            op === "result"
              ? publicText(b.content ?? b.output) || b.text
              : args?.command || args?.path || args?.file_path || args?.query;
          addTool(
            b,
            toolId(b) || b.id,
            op === "result",
            detail || "",
            undefined,
            args,
            rawArgs,
            rawOut,
          );
        } else if (role === "assistant" && b.type === "thinking" && b.thinking) {
          flush();
          add("assistant", b.thinking, { kind: "reasoning" }, b.thinking.length > limit);
        } else if (isText(b.type) && b.text) {
          if (role === "assistant" && b.phase === "commentary") {
            flush();
            add(role, b.text, { kind: "commentary" }, b.text.length > limit);
          } else pushTextWithShortcodes(b.text);
        } else {
          const media = mediaPart(b);
          if (media) {
            if (media.type === "widget") pushWidget(media);
            else parts.push(media);
          }
        }
      }
      for (const widget of toolWidgets) pushWidget(widget);
      if (role === "assistant" || role === "user") {
        for (const media of persistedMediaParts(meta)) {
          const matching = parts.findIndex(
            (part) => part.type !== "text" && part.type === media.type && part.name === media.name,
          );
          if (matching < 0) parts.push(media);
          else {
            const previous = parts[matching];
            if (previous && previous.type !== "text" && !previous.reference)
              parts[matching] = media;
          }
        }
      }
      flush();
    }
    if (group?.last === m) {
      for (const item of group.unused)
        addTool(m, item.toolCallId, item.phase === "end" && !item.unpairedCall, "", item);
    }
    if (stopped) {
      const end = rows.findLastIndex(
        (row, index) =>
          index >= startIndex &&
          row.role === "assistant" &&
          (!row.presentation || row.presentation.kind === "content"),
      );
      if (end < 0) add("assistant", "");
      const index = end < 0 ? rows.length - 1 : end;
      rows[index] = { ...rows[index]!, stopped: true };
    }
  }
  return mergeToolResults(rows, pairs, limit > 32_000 ? limit : 8192);
}

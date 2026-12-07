import type {
  CollaborationMessage,
  CollaborationLiveReply,
  OpenClawAgentRef,
  OpenClawChat,
  OpenClawMediaPart,
  OpenClawPanelRequest,
  EnvironmentId,
  OpenClawChatMessage,
  OpenClawMessageOrigin,
  OpenClawNotificationStatus,
} from "@t3tools/contracts";
import type { ToolCallVisibility } from "@t3tools/contracts/settings";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import { contextCompactionLabel } from "./work-log/presentation.ts";
import { openClawProjectName } from "./openClawChat.ts";

const mediaLabels = {
  image: msg("Image"),
  audio: msg("Audio"),
  video: msg("Video"),
  file: msg("File"),
  attachment_error: msg("Attachment unavailable"),
};
const toolStatuses = {
  running: msg("Running"),
  completed: msg("Completed"),
  failed: msg("Failed"),
  blocked: msg("Blocked"),
  skipped: msg("Skipped"),
};

function messageParts(message: OpenClawChatMessage, resolve: MFunctionType) {
  return message.presentation?.kind === "content"
    ? message.presentation.parts.map((part, ordinal) =>
        part.type === "text"
          ? { ...part, key: ordinal }
          : { ...part, key: ordinal, name: part.name || resolve(mediaLabels[part.type]) },
      )
    : [{ type: "text" as const, key: 0, text: message.text }];
}

function skipBlankLines(text: string) {
  return text.replace(/^(?:[ \t]*(?:\r\n?|\n))+/u, "");
}

export type BotAttachmentTarget = typeof OpenClawAgentRef.Type & {
  readonly environmentId: EnvironmentId;
  readonly sessionKey: string;
};
export type BotTimelineMessage = OpenClawChatMessage & {
  readonly participantId?: string;
  readonly streaming?: boolean;
  readonly attachmentTarget?: BotAttachmentTarget;
};

export function timelineWithLiveReplies(
  messages: readonly BotTimelineMessage[],
  replies: typeof OpenClawChat.Type.liveReplies | undefined,
): readonly BotTimelineMessage[] {
  if (!replies?.length) return messages;
  return [
    ...messages,
    ...replies
      .filter((r) => r.text)
      .map((r): BotTimelineMessage => ({
        id: r.runId,
        runId: r.runId,
        role: "assistant",
        at: 0,
        text: r.text,
        streaming: true,
      })),
  ];
}

const gatewayEventLabels = {
  webhook: msg("Webhook"),
  session: msg("Session message"),
  subagent: msg("Subagent"),
  schedule: msg("Scheduled task"),
  heartbeat: msg("Heartbeat"),
  goal: msg("Goal update"),
  execution: msg("Execution event"),
  system: msg("System event"),
};
const notificationStatuses = {
  completed: { label: msg("Completed"), tone: "success" },
  blocked: { label: msg("Blocked"), tone: "warning" },
  failed: { label: msg("Failed"), tone: "danger" },
  needs_user: { label: msg("Needs you"), tone: "warning" },
  update: { label: msg("Progress"), tone: "neutral" },
  test: { label: msg("Connection test"), tone: "neutral" },
} as const satisfies Record<
  OpenClawNotificationStatus,
  { label: ReturnType<typeof msg>; tone: string }
>;

type EventKind =
  | Extract<OpenClawMessageOrigin, { kind: "gateway" }>["event"]
  | "mcp"
  | "worker-result";

function messageEvent(
  message: OpenClawChatMessage,
  resolve: MFunctionType,
): {
  event: EventKind;
  label: string;
  sender: string;
  sourceThread: Extract<OpenClawMessageOrigin, { kind: "t3-session" }>["thread"] | null;
  status?: { label: string; tone: "neutral" | "success" | "warning" | "danger" } | undefined;
} | null {
  const origin = message.origin;
  if (origin?.kind === "t3-notification") {
    const status = notificationStatuses[origin.status];
    return {
      event: "mcp",
      label: resolve(msg("MCP notification")),
      sender: origin.sender,
      sourceThread: origin.thread,
      status: { label: resolve(status.label), tone: status.tone },
    };
  }
  if (origin?.kind === "gateway")
    return {
      event: origin.event,
      label: resolve(gatewayEventLabels[origin.event]),
      sender: message.senderLabel?.trim() || origin.sessionKey || "",
      sourceThread: null,
    };
  if (origin?.kind === "t3-session" && origin.via !== "user")
    return {
      event: origin.via === "mcp" ? ("mcp" as const) : ("session" as const),
      label: resolve(origin.via === "mcp" ? msg("MCP") : msg("Session message")),
      sender: origin.thread.title || message.senderLabel || "",
      sourceThread: origin.thread,
    };
  if (origin?.kind === "worker-result")
    return {
      event: "worker-result" as const,
      label: resolve(msg("Worker result · Read-only")),
      sender: origin.thread.title || message.senderLabel || "",
      sourceThread: origin.thread,
    };
  if (message.source === "webhook")
    return {
      event: "webhook" as const,
      label: resolve(msg("Webhook")),
      sender: message.senderLabel?.trim() ?? "",
      sourceThread: null,
    };
  return null;
}

function eventView(
  message: OpenClawChatMessage,
  source: NonNullable<ReturnType<typeof messageEvent>>,
  resolve: MFunctionType,
) {
  const parts = messageParts(message, resolve).filter(
    (part) => part.type !== "text" || part.text.trim(),
  );
  const media = parts.filter((part) => part.type !== "text");
  const firstText = parts.find((part) => part.type === "text");
  const start = skipBlankLines(firstText?.text ?? "");
  const [firstLine = ""] = start.split(/\r\n?|\n/, 1);
  const rest = skipBlankLines(start.slice(firstLine.length));
  const heading = firstLine
    .trim()
    .replace(/^#{1,6}[ \t]+/u, "")
    .replace(/^(\*\*|__)(.+)\1$/u, "$2");
  const plainPreview = (heading || media[0]?.name || "")
    .slice(0, 512)
    .replace(/!?\[([^[\]]+)\]\((?:[^()\s]|\([^()]*\))+\)/gu, "$1")
    .replace(/(\x60+)(.+?)\1/gu, "$2")
    .replace(/(\*\*|__)(.+?)\1/gu, "$2")
    .normalize("NFC");
  const characters = Array.from(plainPreview);
  const summary = characters.length > 160 ? characters.slice(0, 159).join("") + "…" : plainPreview;
  // A promoted line leaves the Markdown document. Keep links, code and other structured syntax in the body.
  const promote =
    firstText !== undefined &&
    firstText === parts[0] &&
    !!summary &&
    summary === heading.normalize("NFC") &&
    (rest.trim().length > 0 || parts.length > 1) &&
    !/^(?: {4}|\t)/u.test(firstLine) &&
    !/^(?:[-+]\s|\d+[.)]\s|[-=]+$)|[[\]\x60*_~|<>\\$@#]|:\/\/|\bwww\./iu.test(heading) &&
    !/^(?:=+|-+)[ \t]*(?:\r?\n|$)/u.test(rest);
  const details = promote ? parts.slice(1) : parts;
  if (promote && rest.trim()) details.unshift({ ...firstText, text: rest });
  return {
    kind: "event",
    ...source,
    summary,
    keepSummaryOpen: promote,
    mediaCount: media.length,
    mediaLabel: media.length
      ? resolve(
          msg("{count, plural, one {{count} attachment} other {{count} attachments}}", {
            count: media.length,
          }),
        )
      : "",
    parts: details,
  } as const;
}

function messageView(
  message: OpenClawChatMessage,
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
) {
  const { presentation, text, role } = message;
  const event = messageEvent(message, resolve);
  if (event) return eventView(message, event, resolve);
  if (presentation?.kind === "tool" || role === "tool") {
    const tool = presentation?.kind === "tool" ? presentation : undefined;
    const status = tool?.status;
    if (
      visibility === "hideAll" ||
      visibility === "zen" ||
      (visibility === "hideSuccessful" && status === "completed")
    )
      return null;
    return {
      kind: "work",
      activity: "tool",
      title: tool?.title || resolve(msg("Tool output")),
      status: status ? resolve(toolStatuses[status]) : "",
      failed: status === "failed" || status === "blocked",
    } as const;
  }
  if (presentation?.kind === "reasoning" || presentation?.kind === "commentary") {
    if (visibility === "zen") return null;
    return {
      kind: "work",
      activity: "reasoning",
      title: resolve(presentation.kind === "reasoning" ? msg("Reasoning") : msg("Progress")),
      status: "",
      failed: false,
    } as const;
  }
  if (role === "system") {
    switch (presentation?.kind) {
      case "compaction":
        return {
          kind: "divider",
          title: contextCompactionLabel({ ...presentation, status: "completed" }, resolve),
          detail: "",
          failed: false,
        } as const;
      case "reset":
        return {
          kind: "divider",
          title: resolve(msg("Session reset")),
          detail: "",
          failed: false,
        } as const;
      case "error":
        return {
          kind: "divider",
          title: resolve(msg("Failed")),
          detail: text,
          failed: true,
        } as const;
      default:
        return {
          kind: "divider",
          title: resolve(msg("System message")),
          detail: text,
          failed: false,
        } as const;
    }
  }
  return { kind: "message", user: role === "user", parts: messageParts(message, resolve) } as const;
}

export type OpenClawMessageView = NonNullable<ReturnType<typeof messageView>>;

export function openClawHistoryRows(
  messages: readonly BotTimelineMessage[],
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
) {
  const rows = messages.flatMap((message) => {
    const view = messageView(message, visibility, resolve);
    return view ? [{ message, view, showMeta: true, showAuthor: true }] : [];
  });
  const replies = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    if (
      row.message.role === "user" ||
      row.view.kind === "event" ||
      row.message.presentation?.kind === "reset"
    )
      replies.clear();
    if (row.view.kind === "message" && !row.view.user) {
      const run = JSON.stringify([
        row.message.participantId ?? row.message.senderLabel ?? "",
        row.message.runId ?? "",
      ]);
      row.showMeta = !replies.has(run);
      replies.add(run);
    }
  }
  const visible = visibility === "zen" ? rows.filter((row) => row.showMeta) : rows;
  let previousActor: string | null = null;
  for (const row of visible) {
    if (row.view.kind === "message" && !row.view.user) {
      const actor = JSON.stringify([
        row.message.participantId ?? row.message.senderLabel ?? "",
        row.message.runId ?? "",
      ]);
      row.showAuthor = previousActor !== actor;
      previousActor = actor;
    } else if (row.view.kind !== "work") {
      previousActor = null;
    }
  }
  return visible;
}

export function collaborationTranscriptMessages(
  messages: readonly CollaborationMessage[],
  environmentId: EnvironmentId,
  liveReplies: readonly CollaborationLiveReply[] = [],
): BotTimelineMessage[] {
  const recorded = messages.map((message): BotTimelineMessage => {
    const { author, id, at, text } = message;
    const base = { id, at, text };
    if (author.kind === "system" || message.kind === "notice") {
      return {
        ...base,
        role: "system",
        ...(author.kind === "system" && author.severity === "error"
          ? { presentation: { kind: "error" as const } }
          : {}),
      };
    }
    if (author.kind === "worker") {
      const thread = { environmentId, threadId: author.threadId, title: author.name };
      return {
        ...base,
        role: "system",
        senderLabel: author.name,
        origin:
          message.kind === "worker-result"
            ? { kind: "worker-result", thread }
            : { kind: "t3-session", via: "mcp", thread },
      };
    }
    if (author.kind === "bot") {
      return {
        ...base,
        role: "assistant",
        senderLabel: openClawProjectName({ id: author.agent.agentId, name: author.name }),
        participantId: author.memberId,
        runId: message.id,
        attachmentTarget: {
          ...author.agent,
          sessionKey: `agent:${author.agent.agentId}:t3:group:${message.roomId}`,
        },
        ...(message.attachments?.length && {
          presentation: {
            kind: "content",
            parts: [...(text ? [{ type: "text" as const, text }] : []), ...message.attachments],
          },
        }),
      };
    }
    return {
      ...base,
      role: "user",
      ...(author.name !== "You" ? { senderLabel: author.name } : {}),
    };
  });
  const seen = new Set(recorded.map((message) => message.id));
  return [
    ...recorded,
    ...liveReplies.flatMap((reply): BotTimelineMessage[] =>
      reply.text && !seen.has(reply.id)
        ? [
            {
              id: reply.id,
              runId: reply.id,
              at: 0,
              role: "assistant",
              text: reply.text,
              senderLabel: openClawProjectName({
                id: reply.author.agent.agentId,
                name: reply.author.name,
              }),
              participantId: reply.author.memberId,
              streaming: true,
            },
          ]
        : [],
    ),
  ];
}

type HistoryRow = ReturnType<typeof openClawHistoryRows>[number];
type WorkRow = {
  readonly message: BotTimelineMessage;
  readonly view: Extract<OpenClawMessageView, { kind: "work" }>;
};
export type OpenClawTimelineBlock =
  | { readonly kind: "row"; readonly row: HistoryRow }
  | { readonly kind: "work-group"; readonly id: string; readonly entries: readonly WorkRow[] };

export function openClawTimelineBlocks(
  messages: readonly BotTimelineMessage[],
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
): OpenClawTimelineBlock[] {
  const blocks: OpenClawTimelineBlock[] = [];
  let work: HistoryRow[] = [];
  const flush = () => {
    if (work.length === 1) blocks.push({ kind: "row", row: work[0]! });
    else if (work.length > 1) {
      const entries = work.flatMap((row) =>
        row.view.kind === "work" ? [{ message: row.message, view: row.view }] : [],
      );
      blocks.push({ kind: "work-group", id: work[0]!.message.id, entries });
    }
    work = [];
  };
  for (const row of openClawHistoryRows(messages, visibility, resolve)) {
    if (row.view.kind === "work") {
      if (
        work.length &&
        (work[0]!.message.runId !== row.message.runId ||
          work[0]!.message.participantId !== row.message.participantId)
      )
        flush();
      work.push(row);
    } else {
      flush();
      blocks.push({ kind: "row", row });
    }
  }
  flush();
  return blocks;
}

export function openClawAttachmentRequest(
  target: BotAttachmentTarget,
  part: OpenClawMediaPart,
  reference: Exclude<NonNullable<OpenClawMediaPart["reference"]>, { kind: "external" }>,
) {
  const scope = {
    bindingId: target.bindingId,
    agentId: target.agentId,
    fileSession: target.sessionKey,
  };
  return (
    reference.kind === "artifact"
      ? {
          ...scope,
          method: "artifacts.download",
          params: { artifactId: reference.artifactId },
        }
      : {
          ...scope,
          method: "assistant.media.get",
          params: {
            source: reference.source,
            messageId: reference.messageId,
            filename: part.name || "attachment",
          },
        }
  ) satisfies typeof OpenClawPanelRequest.Type;
}

export function openClawExternalAttachmentUrl(value: string): string | null {
  const url = URL.parse(value);
  return url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
    ? url.href
    : null;
}

export function openClawAttachmentDownload(base: string, value: unknown, part: OpenClawMediaPart) {
  if (!value || typeof value !== "object" || !("url" in value) || typeof value.url !== "string")
    return null;
  const { url } = value;
  if (!url.startsWith("/api/assets/")) {
    const href = openClawExternalAttachmentUrl(url);
    return href ? { kind: "external" as const, url: href } : null;
  }
  const origin = URL.parse(base);
  const resolved = URL.parse(url, base);
  if (
    !origin ||
    !resolved ||
    resolved.origin !== origin.origin ||
    !resolved.pathname.startsWith("/api/assets/")
  )
    return null;
  const artifact =
    "artifact" in value && value.artifact && typeof value.artifact === "object"
      ? value.artifact
      : null;
  const name =
    "filename" in value && typeof value.filename === "string"
      ? value.filename
      : artifact && "title" in artifact && typeof artifact.title === "string"
        ? artifact.title
        : part.name;
  const mimeType =
    artifact && "mimeType" in artifact && typeof artifact.mimeType === "string"
      ? artifact.mimeType
      : "mimeType" in value && typeof value.mimeType === "string"
        ? value.mimeType
        : part.mimeType;
  return { kind: "file" as const, url: resolved.href, name, ...(mimeType && { mimeType }) };
}

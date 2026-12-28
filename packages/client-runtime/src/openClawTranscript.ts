import { makeCollaborationMentionFormatter } from "@renaissancemind/shared/collaborationMentions";
import type {
  CollaborationMember,
  CollaborationMessage,
  CollaborationLiveReply,
  CollaborationWorkStep,
  ChatAttachment,
  OpenClawAgentAvatar,
  OpenClawAgentRef,
  OpenClawChat,
  OpenClawMediaPart,
  OpenClawPanelRequest,
  EnvironmentId,
  OpenClawChatMessage,
  OpenClawMessageOrigin,
  OpenClawNotificationStatus,
  OpenClawToolCategory,
  OpenClawToolDiff,
} from "@renaissancemind/contracts";
import type { ToolCallVisibility } from "@renaissancemind/contracts/settings";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import { contextCompactionLabel } from "./work-log/presentation.ts";
import { openClawProjectName } from "./openClawChat.ts";
import type { BotSourceThread } from "./openClawSource.ts";

const mediaLabels = {
  image: msg("Image"),
  audio: msg("Audio"),
  video: msg("Video"),
  file: msg("File"),
  widget: msg("Widget"),
  attachment_error: msg("Attachment unavailable"),
};
const toolStatuses = {
  running: msg("Running"),
  completed: msg("Completed"),
  failed: msg("Failed"),
  blocked: msg("Blocked"),
  skipped: msg("Skipped"),
};

export type BotOptimisticDeliveryState =
  | { readonly status: "sending" }
  | {
      readonly status: "failed";
      readonly error: string | null;
      readonly requestId: string;
    };

export type BotTranscriptMode = "compact" | "expanded" | "hidden";
export interface BotTranscriptOptions {
  readonly focusMessageId?: string | null | undefined;
  readonly botAvatar?: OpenClawAgentAvatar | undefined;
  readonly participantAvatars?: ReadonlyMap<string, OpenClawAgentAvatar> | undefined;
  readonly activeRunIds?: readonly string[] | undefined;
  readonly activityMode?: BotTranscriptMode | undefined;
  readonly quoteMessages?: readonly BotTimelineMessage[] | undefined;
  readonly onRevealMessage?: ((id: string) => void) | undefined;
  readonly onReply?: ((message: BotTimelineMessage) => void) | undefined;
  readonly onStopMember?: ((memberId: string) => void) | undefined;
  readonly onRetryMessage?: ((requestId: string) => void) | undefined;
  readonly onDismissMessage?: ((requestId: string) => void) | undefined;
}

export type BotMediaSource = {
  readonly url: string;
  readonly name: string;
  readonly mimeType: string;
  readonly external: boolean;
};

export function botMediaKey(part: BotMediaPart, target?: BotAttachmentTarget) {
  return JSON.stringify([
    target?.environmentId,
    target?.bindingId,
    target?.agentId,
    target?.sessionKey,
    part.reference,
    part.type,
    part.name,
    part.mimeType,
  ]);
}

export function botUploadResource(part: BotMediaPart, attachmentId: string) {
  return {
    _tag: "attachment" as const,
    attachmentId,
    fileName: part.name,
    ...(part.mimeType && { mimeType: part.mimeType }),
    ...(part.type === "image" || part.type === "audio" || part.type === "video"
      ? { disposition: "inline" as const }
      : {}),
  };
}

export async function resolveBotMedia(
  part: BotMediaPart,
  target: BotAttachmentTarget | undefined,
  base: string | null,
  read: (target: BotAttachmentTarget, input: typeof OpenClawPanelRequest.Type) => Promise<unknown>,
  upload: (
    env: EnvironmentId,
    resource: ReturnType<typeof botUploadResource>,
  ) => Promise<string | null>,
): Promise<BotMediaSource | null> {
  const ref = part.reference;
  if (!ref || ref.kind === "canvas") return null;
  const mimeType =
    part.mimeType || (part.type === "file" ? "application/octet-stream" : part.type + "/*");
  if (ref.kind === "external" || ref.kind === "upload") {
    const url =
      ref.kind === "external"
        ? openClawExternalAttachmentUrl(ref.url)
        : await upload(ref.environmentId, botUploadResource(part, ref.attachmentId));
    return url ? { url, name: part.name, mimeType, external: ref.kind === "external" } : null;
  }
  if (!target || !base) return null;
  const input: typeof OpenClawPanelRequest.Type =
    ref.kind === "session-file"
      ? {
          bindingId: target.bindingId,
          agentId: target.agentId,
          fileSession: target.sessionKey,
          method: "sessions.files.download",
          params: { path: ref.path },
        }
      : openClawAttachmentRequest(target, part, ref);
  const value = await read(target, input);
  const file = openClawAttachmentDownload(base, value, part);
  if (!file) return null;
  return file.kind === "external"
    ? { url: file.url, name: part.name, mimeType, external: true }
    : { url: file.url, name: file.name, mimeType: file.mimeType || mimeType, external: false };
}

export type BotMediaPart = Omit<OpenClawMediaPart, "reference"> & {
  readonly reference?:
    | { readonly kind: "session-file"; readonly path: string }
    | OpenClawMediaPart["reference"]
    | {
        readonly kind: "upload";
        readonly environmentId: EnvironmentId;
        readonly attachmentId: string;
      };
};
export type BotDisplayMedia = BotMediaPart & { readonly key: number };
type DisplayPart = (BotMediaPart | { readonly type: "text"; readonly text: string }) & {
  readonly key: number;
};

function messageParts(message: BotTimelineMessage, resolve: MFunctionType): DisplayPart[] {
  const parts: DisplayPart[] =
    message.presentation?.kind === "content"
      ? message.presentation.parts.map((part, ordinal) =>
          part.type === "text"
            ? { ...part, key: ordinal }
            : { ...part, key: ordinal, name: part.name || resolve(mediaLabels[part.type]) },
        )
      : [{ type: "text" as const, key: 0, text: message.text }];
  if (message.uploads) {
    for (const file of message.uploads.files) {
      const kind = file.mimeType.split("/")[0];
      parts.push({
        key: parts.length,
        type: kind === "image" || kind === "audio" || kind === "video" ? kind : "file",
        name: file.name,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        reference: {
          kind: "upload",
          environmentId: message.uploads.environmentId,
          attachmentId: file.id,
        },
      });
    }
  }
  return parts;
}

export function groupBotContentParts(parts: readonly DisplayPart[]) {
  const groups: (
    | Extract<DisplayPart, { type: "text" }>
    | { type: "media"; key: number; images: boolean; parts: BotDisplayMedia[] }
  )[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      groups.push(part);
      continue;
    }
    const previous = groups.at(-1);
    if (part.type === "image" && previous?.type === "media" && previous.images)
      previous.parts.push(part);
    else
      groups.push({ type: "media", key: part.key, images: part.type === "image", parts: [part] });
  }
  return groups;
}

const avatarColors = ["#365B75", "#714D6F", "#396157", "#755337", "#525680", "#774B53"];
export function openClawAvatarFallback(name: string, identity = name) {
  let hash = 0;
  for (const character of identity) hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  const words = name
    .trim()
    .split(/[\s._-]+/u)
    .filter(Boolean);
  const initials =
    words.length > 1
      ? [words[0], words.at(-1)].map((w) => Array.from(w ?? "")[0]).join("")
      : Array.from(words[0] ?? "•")
          .slice(0, 2)
          .join("");
  return { initials: initials.toUpperCase(), color: avatarColors[hash % avatarColors.length]! };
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
  readonly startedAt?: number;
  readonly liveTool?: string;
  readonly authorAgentId?: string;
  readonly remoteEnvironmentId?: EnvironmentId;
  readonly thinking?: string;
  readonly thinkingEndedAt?: number;
  readonly canStop?: boolean;
  readonly attachmentTarget?: BotAttachmentTarget;
  readonly uploads?: { environmentId: EnvironmentId; files: readonly ChatAttachment[] };
  readonly delivery?: BotOptimisticDeliveryState | undefined;
};

export function summarizeBotQuoteText(
  message: Pick<BotTimelineMessage, "text" | "presentation" | "uploads"> | null | undefined,
  fallback = "",
): string {
  if (!message) return fallback;
  const cleaned = message.text
    .replace(/```([a-z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/giu, (_m, lang: string, inner: string) => {
      const normalized = lang.toLowerCase();
      if (
        normalized === "html" ||
        normalized === "htm" ||
        normalized === "svg" ||
        normalized === "mermaid"
      ) {
        return `[${normalized}]`;
      }
      const firstLine = inner
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .find(Boolean);
      return firstLine ?? "";
    })
    .replace(/`{3,}[a-z0-9_-]*/giu, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gmu, "")
    .replace(/^[ \t]*>[ \t]*/gmu, "")
    .replace(/!\[([^[\]]*)\]\((?:[^()\s]|\([^()]*\))+\)/gu, (_m, alt: string) => alt || "")
    .replace(/\[([^[\]]+)\]\((?:[^()\s]|\([^()]*\))+\)/gu, "$1")
    .replace(/(\x60+)(.+?)\1/gu, "$2")
    .replace(/(\*\*|__|~~)(.+?)\1/gu, "$2")
    .replace(/\s+/gu, " ")
    .trim()
    .normalize("NFC");
  if (cleaned) {
    const chars = Array.from(cleaned);
    return chars.length > 140 ? chars.slice(0, 139).join("") + "…" : cleaned;
  }
  const uploadName = message.uploads?.files[0]?.name;
  if (uploadName) return uploadName;
  if (message.presentation?.kind === "content") {
    const media = message.presentation.parts.find((part) => part.type !== "text");
    if (media?.name) return media.name;
  }
  return fallback;
}

export function botMessageAuthorName(
  message: Pick<BotTimelineMessage, "role" | "senderLabel">,
  userLabel: string,
  botLabel?: string,
): string {
  return message.senderLabel || (message.role === "user" ? userLabel : botLabel || "OpenClaw");
}

export function timelineWithLiveReplies(
  messages: readonly BotTimelineMessage[],
  replies: typeof OpenClawChat.Type.liveReplies | undefined,
  activeRunIds: readonly string[] = [],
): readonly BotTimelineMessage[] {
  const runId = activeRunIds[0] ?? replies?.[0]?.runId;
  if (!runId) return messages;
  const live = replies?.find((reply) => reply.runId === runId);
  const tool = live?.activity?.findLast((entry) => entry.kind === "tool");
  const thinking = live?.activity?.findLast((entry) => entry.kind === "thinking");
  const rawLiveText = live?.text ?? "";
  const trimmedLiveText = rawLiveText.trim();
  const lastPersistedRunMessage = trimmedLiveText
    ? messages.findLast(
        (message) =>
          message.runId === runId &&
          message.role === "assistant" &&
          (!message.presentation || message.presentation.kind === "content"),
      )
    : undefined;
  const duplicatedLiveText =
    trimmedLiveText.length > 0 && lastPersistedRunMessage?.text.trim() === trimmedLiveText;
  return [
    ...messages,
    {
      id: runId,
      runId,
      role: "assistant",
      at: 0,
      text: duplicatedLiveText ? "" : rawLiveText,
      ...(live?.startedAt != null && { startedAt: live.startedAt }),
      ...(tool?.name && { liveTool: tool.name }),
      ...(thinking?.text && { thinking: thinking.text }),
      ...(live?.thinkingEndedAt != null && { thinkingEndedAt: live.thinkingEndedAt }),
      streaming: true,
    },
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
  sourceThread: BotSourceThread | null;
  status?: { label: string; tone: "neutral" | "success" | "warning" | "danger" } | undefined;
} | null {
  const origin = message.origin;
  if (origin?.kind === "t3-notification") {
    const status = notificationStatuses[origin.status];
    return {
      event: "mcp",
      label: resolve(msg("Session message")),
      sender: origin.sender,
      sourceThread:
        origin.thread ??
        (origin.unscopedThreadId
          ? { environmentId: null, threadId: origin.unscopedThreadId, title: origin.sender }
          : null),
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
      label: resolve(msg("Worker result")),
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
  message: BotTimelineMessage,
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
  mode?: BotTranscriptMode,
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
      (mode === "compact" && role === "tool" && tool?.noChangeReceipt && status === "completed") ||
      (visibility === "hideSuccessful" && status === "completed")
    )
      return null;
    return {
      kind: "work",
      activity: "tool",
      title: tool?.title || resolve(msg("Tool output")),
      status: status ? resolve(toolStatuses[status]) : "",
      failed: status === "failed" || status === "blocked",
      category: tool?.category,
      diff: tool?.diff,
      subagentCount: tool?.subagentCount,
      command: tool?.command,
      filePath: tool?.filePath,
      exitCode: tool?.exitCode,
      childSessionKey: tool?.childSessionKey,
    } as const;
  }
  if (presentation?.kind === "reasoning" || presentation?.kind === "commentary") {
    if (visibility === "zen") return null;
    return {
      kind: "work",
      activity: "reasoning",
      category: undefined,
      diff: undefined,
      subagentCount: undefined,
      command: undefined,
      filePath: undefined,
      exitCode: undefined,
      childSessionKey: undefined,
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
      case "resume":
        return {
          kind: "divider",
          title: resolve(msg("Resumed")),
          detail: presentation.detail ?? "",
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
  mode?: BotTranscriptMode,
) {
  const toolVisibility = mode ? "showAll" : visibility;
  const rows = messages.flatMap((message) => {
    const view = messageView(message, toolVisibility, resolve, mode);
    if (mode === "hidden" && view?.kind === "work") return [];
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
  const visible = toolVisibility === "zen" ? rows.filter((row) => row.showMeta) : rows;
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

function collaborationWorkStepMessage(
  step: CollaborationWorkStep,
  index: number,
  parent: {
    readonly id: string;
    readonly at: number;
    readonly senderLabel: string;
    readonly participantId: string;
    readonly authorAgentId: string;
    readonly remoteEnvironmentId?: EnvironmentId | undefined;
    readonly attachmentTarget: BotAttachmentTarget;
  },
): BotTimelineMessage {
  const base = {
    id: `${parent.id}:work:${index}:${step.id}`,
    runId: parent.id,
    at: step.at ?? parent.at,
    text: step.text,
    senderLabel: parent.senderLabel,
    participantId: parent.participantId,
    authorAgentId: parent.authorAgentId,
    ...(parent.remoteEnvironmentId && { remoteEnvironmentId: parent.remoteEnvironmentId }),
    attachmentTarget: parent.attachmentTarget,
  };
  if (step.kind === "tool") {
    return {
      ...base,
      role: "tool",
      presentation: {
        kind: "tool",
        title: step.title ?? "",
        ...(step.status && { status: step.status }),
        ...(step.command && { command: step.command }),
        ...(step.filePath && { filePath: step.filePath }),
        ...(step.exitCode !== undefined && { exitCode: step.exitCode }),
        ...(step.childSessionKey && { childSessionKey: step.childSessionKey }),
      },
    };
  }
  return {
    ...base,
    role: "assistant",
    presentation: { kind: step.kind },
  };
}

export interface CollaborationOptimisticMessageMeta {
  readonly delivery: BotOptimisticDeliveryState;
  readonly replyPreview?: string | undefined;
}

export function collaborationTranscriptMessages(
  messages: readonly CollaborationMessage[],
  environmentId: EnvironmentId,
  liveReplies: readonly CollaborationLiveReply[] = [],
  members: readonly CollaborationMember[] = [],
  optimisticMeta?: ReadonlyMap<string, CollaborationOptimisticMessageMeta>,
  explicitRoomId?: string,
): BotTimelineMessage[] {
  const formatMentions = makeCollaborationMentionFormatter(members);
  const seen = new Set<string>();
  const recorded = messages.flatMap((message): BotTimelineMessage[] => {
    const { author, id, at } = message;
    seen.add(id);
    const text = formatMentions(message.text);
    const meta = optimisticMeta?.get(id);
    const base = {
      id,
      at,
      text,
      ...(!meta && { sourceMessageId: id }),
      ...(message.replyToId && { replyToId: message.replyToId }),
      ...(meta?.replyPreview && { replyPreview: meta.replyPreview }),
      ...(message.uploads?.length && { uploads: { environmentId, files: message.uploads } }),
      ...(meta && { delivery: meta.delivery }),
    };
    if (author.kind === "system" || message.kind === "notice") {
      return [
        {
          ...base,
          role: "system",
          ...(author.kind === "system" && author.severity === "error"
            ? { presentation: { kind: "error" as const } }
            : {}),
        },
      ];
    }
    if (author.kind === "worker") {
      const thread = { environmentId, threadId: author.threadId, title: author.name };
      return [
        {
          ...base,
          role: "system",
          senderLabel: author.name,
          origin:
            message.kind === "worker-result"
              ? { kind: "worker-result", thread }
              : { kind: "t3-session", via: "mcp", thread },
        },
      ];
    }
    if (author.kind === "bot") {
      const senderLabel = openClawProjectName({ id: author.agent.agentId, name: author.name });
      const remoteEnvironmentId =
        author.agent.environmentId !== environmentId ? author.agent.environmentId : undefined;
      const attachmentTarget: BotAttachmentTarget = {
        ...author.agent,
        sessionKey: `agent:${author.agent.agentId}:t3:group:${message.roomId}`,
      };
      const workRows = (message.activity ?? []).map((step, index) =>
        collaborationWorkStepMessage(step, index, {
          id: message.id,
          at,
          senderLabel,
          participantId: author.memberId,
          authorAgentId: author.agent.agentId,
          remoteEnvironmentId,
          attachmentTarget,
        }),
      );
      const hasBody = Boolean(text.trim() || message.attachments?.length || !workRows.length);
      return [
        ...workRows,
        ...(hasBody
          ? [
              {
                ...base,
                role: "assistant" as const,
                senderLabel,
                participantId: author.memberId,
                authorAgentId: author.agent.agentId,
                ...(remoteEnvironmentId && { remoteEnvironmentId }),
                runId: message.id,
                attachmentTarget,
                ...(message.attachments?.length && {
                  presentation: {
                    kind: "content" as const,
                    parts: [
                      ...(text ? [{ type: "text" as const, text }] : []),
                      ...message.attachments,
                    ],
                  },
                }),
              },
            ]
          : []),
      ];
    }
    return [
      {
        ...base,
        role: "user",
        ...(author.name !== "You" ? { senderLabel: author.name } : {}),
      },
    ];
  });
  const roomId = explicitRoomId ?? messages[0]?.roomId ?? "";
  return [
    ...recorded,
    ...liveReplies.flatMap((reply): BotTimelineMessage[] => {
      if (seen.has(reply.id)) return [];
      const senderLabel = openClawProjectName({
        id: reply.author.agent.agentId,
        name: reply.author.name,
      });
      const remoteEnvironmentId =
        reply.author.agent.environmentId !== environmentId
          ? reply.author.agent.environmentId
          : undefined;
      const attachmentTarget: BotAttachmentTarget = {
        ...reply.author.agent,
        sessionKey: `agent:${reply.author.agent.agentId}:t3:group:${roomId}`,
      };
      const workRows = (reply.activity ?? []).map((step, index) =>
        collaborationWorkStepMessage(step, index, {
          id: reply.id,
          at: step.at ?? 0,
          senderLabel,
          participantId: reply.author.memberId,
          authorAgentId: reply.author.agent.agentId,
          remoteEnvironmentId,
          attachmentTarget,
        }),
      );
      return [
        ...workRows,
        {
          id: reply.id,
          runId: reply.id,
          at: 0,
          role: "assistant",
          text: formatMentions(reply.text),
          ...(reply.startedAt != null && { startedAt: reply.startedAt }),
          ...(reply.tool && { liveTool: reply.tool }),
          ...(reply.thinking && { thinking: reply.thinking }),
          ...(reply.thinkingEndedAt != null && { thinkingEndedAt: reply.thinkingEndedAt }),
          ...(reply.canStop === true && { canStop: true }),
          senderLabel,
          participantId: reply.author.memberId,
          authorAgentId: reply.author.agent.agentId,
          ...(remoteEnvironmentId && { remoteEnvironmentId }),
          ...(roomId && { attachmentTarget }),
          streaming: true,
        },
      ];
    }),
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
  mode?: BotTranscriptMode,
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
  for (const row of openClawHistoryRows(messages, visibility, resolve, mode)) {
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

export type OpenClawWorkEntry = WorkRow;

export type OpenClawBotTurnSegment =
  | {
      readonly kind: "work";
      readonly id: string;
      readonly entries: readonly OpenClawWorkEntry[];
    }
  | {
      readonly kind: "message";
      readonly message: BotTimelineMessage;
      readonly view: Extract<OpenClawMessageView, { kind: "message" }>;
      readonly showMeta: boolean;
    };

export interface OpenClawBotTurn {
  readonly id: string;
  readonly runId: string | undefined;
  readonly participantId: string | undefined;
  readonly authorAgentId: string | undefined;
  readonly senderLabel: string | undefined;
  readonly remoteEnvironmentId: EnvironmentId | undefined;
  readonly attachmentTarget: BotAttachmentTarget | undefined;
  readonly sourceMessageIds: readonly string[];
  readonly primaryMessage: BotTimelineMessage;
  readonly replyToId: string | undefined;
  readonly replyPreview: string | undefined;
  readonly streamingMessage: BotTimelineMessage | undefined;
  readonly stopped: boolean;
  readonly canStop: boolean;
  readonly durationMs: number | undefined;
  readonly subagentCount: number;
  readonly segments: readonly OpenClawBotTurnSegment[];
}

export type OpenClawConversationItem =
  | {
      readonly kind: "divider";
      readonly message: BotTimelineMessage;
      readonly view: Extract<OpenClawMessageView, { kind: "divider" }>;
    }
  | {
      readonly kind: "event";
      readonly message: BotTimelineMessage;
      readonly view: Extract<OpenClawMessageView, { kind: "event" }>;
    }
  | {
      readonly kind: "user";
      readonly message: BotTimelineMessage;
      readonly view: Extract<OpenClawMessageView, { kind: "message" }>;
    }
  | {
      readonly kind: "bot-turn";
      readonly turn: OpenClawBotTurn;
    };

export function openClawConversationTurns(
  messages: readonly BotTimelineMessage[],
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
  mode?: BotTranscriptMode,
): OpenClawConversationItem[] {
  const items: OpenClawConversationItem[] = [];
  const usedTurnIds = new Map<string, number>();
  let precedingUserAt: number | undefined;
  let active: {
    id: string;
    runId: string | undefined;
    participantId: string | undefined;
    authorAgentId: string | undefined;
    senderLabel: string | undefined;
    remoteEnvironmentId: EnvironmentId | undefined;
    attachmentTarget: BotAttachmentTarget | undefined;
    sourceMessageIds: string[];
    primaryMessage: BotTimelineMessage;
    replyToId: string | undefined;
    replyPreview: string | undefined;
    streamingMessage: BotTimelineMessage | undefined;
    stopped: boolean;
    canStop: boolean;
    startedAt: number | undefined;
    latestAt: number | undefined;
    subagentCount: number;
    segments: OpenClawBotTurnSegment[];
  } | null = null;

  const flush = () => {
    if (!active) return;
    if (active.segments.length > 0 || active.streamingMessage || active.stopped) {
      const baseId = active.runId
        ? `${active.participantId ?? "bot"}:run:${active.runId}`
        : active.primaryMessage.id;
      const seenCount = usedTurnIds.get(baseId) ?? 0;
      usedTurnIds.set(baseId, seenCount + 1);
      const id = seenCount === 0 ? baseId : `${baseId}:${seenCount}`;
      const elapsed =
        !active.streamingMessage &&
        active.startedAt !== undefined &&
        active.latestAt !== undefined &&
        active.latestAt > active.startedAt
          ? active.latestAt - active.startedAt
          : undefined;
      const durationMs =
        elapsed !== undefined && elapsed >= 1_000 && elapsed <= 86_400_000 ? elapsed : undefined;
      const { startedAt: _startedAt, latestAt: _latestAt, ...rest } = active;
      items.push({
        kind: "bot-turn",
        turn: { ...rest, id, durationMs },
      });
    }
    active = null;
  };

  const canJoinTurn = (
    current: NonNullable<typeof active>,
    candidate: BotTimelineMessage,
  ): boolean => {
    if ((current.participantId ?? "") !== (candidate.participantId ?? "")) return false;
    if (
      current.authorAgentId &&
      candidate.authorAgentId &&
      current.authorAgentId !== candidate.authorAgentId
    )
      return false;
    if (
      current.senderLabel &&
      candidate.senderLabel &&
      current.senderLabel !== candidate.senderLabel
    )
      return false;
    return (current.runId ?? "") === (candidate.runId ?? "");
  };

  for (const row of openClawHistoryRows(messages, visibility, resolve, mode)) {
    const { message, view } = row;
    if (view.kind === "divider") {
      flush();
      precedingUserAt = undefined;
      items.push({ kind: "divider", message, view });
      continue;
    }
    if (view.kind === "event") {
      flush();
      precedingUserAt = message.at > 0 ? message.at : undefined;
      items.push({ kind: "event", message, view });
      continue;
    }
    if (view.kind === "message" && view.user) {
      flush();
      precedingUserAt = message.at > 0 ? message.at : undefined;
      items.push({ kind: "user", message, view });
      continue;
    }
    if (active && !canJoinTurn(active, message)) {
      flush();
    }
    if (!active) {
      const initialStart =
        precedingUserAt ??
        (message.startedAt && message.startedAt > 0
          ? message.startedAt
          : message.at > 0
            ? message.at
            : undefined);
      precedingUserAt = undefined;
      active = {
        id: message.id,
        runId: message.runId,
        participantId: message.participantId,
        authorAgentId: message.authorAgentId,
        senderLabel: message.senderLabel,
        remoteEnvironmentId: message.remoteEnvironmentId,
        attachmentTarget: message.attachmentTarget,
        sourceMessageIds: [],
        primaryMessage: message,
        replyToId: message.replyToId,
        replyPreview: message.replyPreview,
        streamingMessage: undefined,
        stopped: Boolean(message.stopped),
        canStop: Boolean(message.canStop),
        startedAt: initialStart,
        latestAt: !message.streaming && message.at > 0 ? message.at : undefined,
        subagentCount: 0,
        segments: [],
      };
    } else {
      active.authorAgentId ??= message.authorAgentId;
      active.senderLabel ??= message.senderLabel;
      active.remoteEnvironmentId ??= message.remoteEnvironmentId;
      active.attachmentTarget ??= message.attachmentTarget;
      if (message.stopped) active.stopped = true;
      if (message.canStop) active.canStop = true;
      if (!message.streaming && message.at > 0) {
        active.startedAt =
          active.startedAt !== undefined ? Math.min(active.startedAt, message.at) : message.at;
        active.latestAt =
          active.latestAt !== undefined ? Math.max(active.latestAt, message.at) : message.at;
      }
    }

    if (message.sourceMessageId && !active.sourceMessageIds.includes(message.sourceMessageId)) {
      active.sourceMessageIds.push(message.sourceMessageId);
    }

    if (view.kind === "work") {
      if (view.subagentCount) active.subagentCount += view.subagentCount;
      else if (view.childSessionKey) active.subagentCount += 1;
      const last = active.segments.at(-1);
      if (last?.kind === "work") {
        active.segments[active.segments.length - 1] = {
          ...last,
          entries: [...last.entries, { message, view }],
        };
      } else {
        active.segments.push({
          kind: "work",
          id: message.id,
          entries: [{ message, view }],
        });
      }
      continue;
    }

    active.primaryMessage = message;
    if (message.replyToId) {
      active.replyToId = message.replyToId;
      active.replyPreview = message.replyPreview;
    }
    const hasVisibleContent =
      Boolean(message.text.trim()) || view.parts.some((part) => part.type !== "text");
    if (message.streaming) {
      active.streamingMessage = message;
      if (hasVisibleContent) {
        active.segments.push({
          kind: "message",
          message,
          view,
          showMeta: false,
        });
      }
    } else if (hasVisibleContent || active.segments.length === 0) {
      active.segments.push({
        kind: "message",
        message,
        view,
        showMeta: row.showMeta,
      });
    }
  }
  flush();
  return items;
}

export function openClawToolFile(path: string): BotDisplayMedia | null {
  if (
    !path ||
    path.startsWith("/") ||
    path.startsWith("~") ||
    path.includes("\\") ||
    /^[A-Za-z]:/u.test(path) ||
    path.split("/").includes("..")
  )
    return null;
  return { key: 0, type: "file", name: path, reference: { kind: "session-file", path } };
}

const WORKSPACE_FILE_EXT_RE =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|txt|py|rs|go|java|kt|swift|rb|php|c|cc|cpp|h|hpp|cs|css|scss|html|htm|svg|xml|yml|yaml|toml|ini|env|sh|bash|zsh|sql|graphql|proto|vue|svelte|astro|dockerfile|makefile|lock)$/iu;

export function openClawRelativeFileLink(raw: string): BotDisplayMedia | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || /^[a-z][a-z0-9+.-]*:/iu.test(trimmed)) return null;
  if (trimmed.startsWith("#") || trimmed.startsWith("?") || /\s/u.test(trimmed)) return null;
  const withoutHash = trimmed.split("#")[0]?.split("?")[0] ?? "";
  const withoutLine = withoutHash.replace(/:(\d+)(?::\d+)?$/u, "").replace(/^\.\//u, "");
  if (!withoutLine || !WORKSPACE_FILE_EXT_RE.test(withoutLine)) return null;
  return openClawToolFile(withoutLine);
}

export function formatOpenClawDuration(durationMs: number): string {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (totalMinutes < 60) return seconds > 0 ? `${totalMinutes}m ${seconds}s` : `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function summarizeOpenClawWorkEntries(
  entries: readonly OpenClawWorkEntry[],
  resolve: MFunctionType,
): string {
  if (entries.length === 1 && entries[0]?.view.activity === "reasoning") {
    return entries[0].view.title;
  }
  const counts: Record<OpenClawToolCategory, number> = {
    command: 0,
    read: 0,
    edit: 0,
    write: 0,
    search: 0,
    subagent: 0,
  };
  let uncategorizedTools = 0;
  for (const entry of entries) {
    if (entry.view.activity !== "tool") continue;
    const cat = entry.view.category;
    if (cat === "subagent") {
      counts.subagent += entry.view.subagentCount ?? 1;
    } else if (cat) {
      counts[cat] += 1;
    } else {
      uncategorizedTools += 1;
    }
  }
  const editsTotal = counts.edit + counts.write;
  const parts: string[] = [];
  if (counts.command > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} command} other {{count} commands}}", {
          count: counts.command,
        }),
      ),
    );
  }
  if (counts.read > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} read} other {{count} reads}}", {
          count: counts.read,
        }),
      ),
    );
  }
  if (editsTotal > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} edit} other {{count} edits}}", {
          count: editsTotal,
        }),
      ),
    );
  }
  if (counts.search > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} search} other {{count} searches}}", {
          count: counts.search,
        }),
      ),
    );
  }
  if (counts.subagent > 0) {
    parts.push(
      resolve(
        msg("{count, plural, one {{count} subagent} other {{count} subagents}}", {
          count: counts.subagent,
        }),
      ),
    );
  }
  if (parts.length > 0) {
    if (uncategorizedTools > 0) {
      parts.push(
        resolve(
          msg("{count, plural, one {{count} tool} other {{count} tools}}", {
            count: uncategorizedTools,
          }),
        ),
      );
    }
    return parts.join(" · ");
  }
  return resolve(msg("Run activity ({count})", { count: entries.length }));
}

export interface OpenClawDiffLine {
  readonly key: string;
  readonly kind: "context" | "add" | "del" | "gap";
  readonly text: string;
}

export interface OpenClawInlineDiffView {
  readonly added: number;
  readonly removed: number;
  readonly lines: readonly OpenClawDiffLine[];
}

export function computeOpenClawInlineDiff(
  diff: OpenClawToolDiff,
  maxDisplayLines = 80,
): OpenClawInlineDiffView {
  const split = (s: string) => {
    if (!s) return [];
    const normalized = s.replace(/\r\n/g, "\n");
    const lines = normalized.split("\n");
    if (lines.length > 1 && lines.at(-1) === "") lines.pop();
    return lines;
  };
  const oldLines = split(diff.oldText);
  const newLines = split(diff.newText);
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix++;
  }
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const oldMid = oldLines.slice(prefix, oldEnd);
  const newMid = newLines.slice(prefix, newEnd);
  const rawOps: Array<OpenClawDiffLine> = [];
  let oldLineNo = 0;
  let newLineNo = 0;
  const pushContext = (text: string) => {
    oldLineNo++;
    newLineNo++;
    rawOps.push({ key: `c:${oldLineNo}:${newLineNo}`, kind: "context", text });
  };
  const pushDel = (text: string) => {
    oldLineNo++;
    rawOps.push({ key: `d:${oldLineNo}`, kind: "del", text });
  };
  const pushAdd = (text: string) => {
    newLineNo++;
    rawOps.push({ key: `a:${newLineNo}`, kind: "add", text });
  };
  for (let i = 0; i < prefix; i++) pushContext(oldLines[i]!);

  if (oldMid.length * newMid.length <= 40_000) {
    const m = oldMid.length;
    const n = newMid.length;
    const dp = new Uint16Array((m + 1) * (n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i * (n + 1) + j] =
          oldMid[i] === newMid[j]
            ? (dp[(i + 1) * (n + 1) + (j + 1)] ?? 0) + 1
            : Math.max(dp[(i + 1) * (n + 1) + j] ?? 0, dp[i * (n + 1) + (j + 1)] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldMid[i] === newMid[j]) {
        pushContext(oldMid[i]!);
        i++;
        j++;
      } else if ((dp[(i + 1) * (n + 1) + j] ?? 0) >= (dp[i * (n + 1) + (j + 1)] ?? 0)) {
        pushDel(oldMid[i]!);
        i++;
      } else {
        pushAdd(newMid[j]!);
        j++;
      }
    }
    while (i < m) pushDel(oldMid[i++]!);
    while (j < n) pushAdd(newMid[j++]!);
  } else {
    for (const line of oldMid) pushDel(line);
    for (const line of newMid) pushAdd(line);
  }

  for (let i = oldEnd; i < oldLines.length; i++) {
    pushContext(oldLines[i]!);
  }

  let added = 0;
  let removed = 0;
  for (const op of rawOps) {
    if (op.kind === "add") added++;
    else if (op.kind === "del") removed++;
  }

  const CONTEXT_RADIUS = 2;
  const keep = new Uint8Array(rawOps.length);
  for (let i = 0; i < rawOps.length; i++) {
    if (rawOps[i]!.kind !== "context") {
      const start = Math.max(0, i - CONTEXT_RADIUS);
      const end = Math.min(rawOps.length - 1, i + CONTEXT_RADIUS);
      for (let k = start; k <= end; k++) keep[k] = 1;
    }
  }

  const lines: OpenClawDiffLine[] = [];
  let inGap = false;
  for (let i = 0; i < rawOps.length; i++) {
    if (!keep[i]) {
      if (!inGap && lines.length > 0) {
        lines.push({ key: `g:${i}`, kind: "gap", text: "⋯" });
        inGap = true;
      }
      continue;
    }
    inGap = false;
    if (lines.length >= maxDisplayLines) {
      lines.push({ key: `g:end:${i}`, kind: "gap", text: "⋯" });
      break;
    }
    lines.push(rawOps[i]!);
  }

  return { added, removed, lines };
}

export interface OpenClawTranscriptMatch {
  readonly itemIndex: number;
  readonly messageId: string;
  readonly preview: string;
}

export function findOpenClawTranscriptMatches(
  items: readonly OpenClawConversationItem[],
  rawQuery: string,
): OpenClawTranscriptMatch[] {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) return [];
  const matches: OpenClawTranscriptMatch[] = [];
  const check = (itemIndex: number, messageId: string, candidateText: string) => {
    const lower = candidateText.toLowerCase();
    const pos = lower.indexOf(needle);
    if (pos === -1) return;
    const start = Math.max(0, pos - 24);
    const end = Math.min(candidateText.length, pos + needle.length + 48);
    const snippet = candidateText.slice(start, end).replace(/\s+/gu, " ").trim();
    matches.push({
      itemIndex,
      messageId,
      preview: (start > 0 ? "…" : "") + snippet + (end < candidateText.length ? "…" : ""),
    });
  };
  items.forEach((item, itemIndex) => {
    switch (item.kind) {
      case "user":
      case "event":
        check(item.kind === "user" ? itemIndex : itemIndex, item.message.id, item.message.text);
        break;
      case "divider":
        check(itemIndex, item.message.id, `${item.view.title} ${item.view.detail}`);
        break;
      case "bot-turn": {
        let matchedTurn = false;
        for (const segment of item.turn.segments) {
          if (segment.kind === "message") {
            const before = matches.length;
            check(itemIndex, segment.message.id, segment.message.text);
            if (matches.length > before) matchedTurn = true;
          } else {
            for (const entry of segment.entries) {
              const hay = [
                entry.view.title,
                entry.view.command,
                entry.view.filePath,
                entry.message.text,
              ]
                .filter(Boolean)
                .join(" ");
              const before = matches.length;
              check(itemIndex, item.turn.primaryMessage.id, hay);
              if (matches.length > before) {
                matchedTurn = true;
                break;
              }
            }
          }
          if (matchedTurn && segment.kind === "work") break;
        }
        if (!matchedTurn && item.turn.streamingMessage?.text) {
          check(itemIndex, item.turn.streamingMessage.id, item.turn.streamingMessage.text);
        }
        break;
      }
    }
  });
  return matches;
}

export function formatOpenClawQuotedSelection(rawSelection: string): string {
  const lines = rawSelection.replace(/\r\n/g, "\n").trim().split("\n");
  if (!lines.length || (lines.length === 1 && !lines[0])) return "";
  return lines.map((line) => `> ${line}`).join("\n") + "\n\n";
}
export function openClawAttachmentRequest(
  target: BotAttachmentTarget,
  part: Pick<OpenClawMediaPart, "name">,
  reference: Exclude<NonNullable<OpenClawMediaPart["reference"]>, { kind: "external" | "canvas" }>,
): typeof OpenClawPanelRequest.Type {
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

function openClawExternalAttachmentUrl(value: string): string | null {
  const url = URL.parse(value);
  return url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
    ? url.href
    : null;
}

export function openClawAttachmentDownload(
  base: string,
  value: unknown,
  part: Pick<OpenClawMediaPart, "name" | "mimeType">,
) {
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

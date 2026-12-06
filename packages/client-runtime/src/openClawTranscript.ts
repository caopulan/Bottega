import type { OpenClawChatMessage } from "@t3tools/contracts";
import type { ToolCallVisibility } from "@t3tools/contracts/settings";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import { contextCompactionLabel } from "./work-log/presentation.ts";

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

function webhookView(message: OpenClawChatMessage, resolve: MFunctionType) {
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
    kind: "webhook",
    label: resolve(msg("Webhook")),
    sender: message.senderLabel?.trim() ?? "",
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
  if (message.source === "webhook") return webhookView(message, resolve);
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
  messages: readonly OpenClawChatMessage[],
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
) {
  const rows = messages.flatMap((message) => {
    const view = messageView(message, visibility, resolve);
    return view ? [{ message, view, showMeta: true }] : [];
  });
  const replies = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    if (
      row.message.role === "user" ||
      row.message.source === "webhook" ||
      row.message.presentation?.kind === "reset"
    )
      replies.clear();
    if (row.view.kind === "message" && !row.view.user) {
      const run = row.message.runId ?? "";
      row.showMeta = !replies.has(run);
      replies.add(run);
    }
  }
  return visibility === "zen" ? rows.filter((row) => row.showMeta) : rows;
}

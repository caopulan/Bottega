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

function messageView(
  message: OpenClawChatMessage,
  visibility: ToolCallVisibility,
  resolve: MFunctionType,
) {
  const { presentation, text, role } = message;
  if (message.source === "webhook") {
    const preview = (
      message.senderLabel?.trim() ||
      text.trimStart().split(/\r?\n/, 1)[0] ||
      ""
    ).slice(0, 160);
    return {
      kind: "work",
      activity: "webhook",
      title: [resolve(msg("Webhook")), preview].filter(Boolean).join(" · "),
      status: "",
      failed: false,
      parts: messageParts(message, resolve),
    } as const;
  }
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

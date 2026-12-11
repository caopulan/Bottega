import {
  OpenClawNotificationStatus,
  ThreadId,
  type OpenClawMessageOrigin,
} from "@renaissancemind/contracts";
import { parseThreadLinkHref } from "@renaissancemind/shared/threadLinks";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const status = Schema.decodeUnknownOption(OpenClawNotificationStatus);
const threadId = Schema.decodeUnknownOption(ThreadId);
const headings = new Set([
  "收到来自 T3 会话的通知，请用简洁中文转达或跟进处理：",
  "收到来自 Bottega 会话的通知，请用简洁中文转达或跟进处理：",
]);
const labels = {
  completed: "已完成",
  blocked: "受阻",
  failed: "失败",
  needs_user: "需要用户处理",
  update: "重要进展",
  test: "连通性测试",
};

// Only called for a Gateway-attested Hook input. The envelope describes the
// notification sender's report, not the authority or runtime state of that session.
export function readT3SessionNotification(text: string): {
  origin: Extract<OpenClawMessageOrigin, { kind: "t3-notification" }>;
  body: string;
} | null {
  const lines = text.replace(/\r\n/g, "\n").trim().split("\n");
  const start = lines.findIndex((line) => headings.has(line));
  if (
    start < 0 ||
    start > 3 ||
    lines
      .slice(0, start)
      .some((line, index) => line.trim() && !(index === 0 && line.startsWith("Hook: ")))
  )
    return null;
  const trailer = lines.findLastIndex((line) => line.startsWith("状态："));
  if (trailer <= start + 1) return null;
  const match = /^状态：([^（）]+)（([a-z_]+)）$/u.exec(lines[trailer] ?? "");
  const decoded = status(match?.[2]);
  if (!match || Option.isNone(decoded) || labels[decoded.value] !== match[1]) return null;
  const fromMatch = /^来自：(T3|Bottega)(?: \/ (.+))?$/u.exec(lines[trailer + 1] ?? "");
  if (!fromMatch) return null;
  const sender = fromMatch[2] ?? fromMatch[1]!;
  let declaredThreadId: string | undefined;
  let href: string | undefined;
  for (const line of lines.slice(trailer + 2)) {
    if (line.startsWith("线程 ID：") && !declaredThreadId && !href)
      declaredThreadId = line.slice("线程 ID：".length);
    else if (line.startsWith("线程链接：") && !href) {
      const value = line.slice("线程链接：".length);
      href =
        /^\[[^\]\r\n]+\]\(<?([^()<>\s]+)>?\)$/u.exec(value)?.[1] ??
        value.replace(/^<([^<>\s]+)>$/, "$1");
    } else return null;
  }
  const link = href ? parseThreadLinkHref(href) : null;
  if (href && (!link || (declaredThreadId && link.threadId !== declaredThreadId))) return null;
  const unscopedThreadId = link?.threadId ?? Option.getOrUndefined(threadId(declaredThreadId));
  const thread = link?.environmentId
    ? { environmentId: link.environmentId, threadId: link.threadId, title: sender }
    : null;
  const content = lines
    .slice(start + 1, trailer)
    .join("\n")
    .trim();
  if (!content) return null;
  const legacyLink = link && !thread && href ? `\n\n[来源会话](${href})` : "";
  return {
    origin: {
      kind: "t3-notification",
      status: decoded.value,
      sender,
      thread,
      ...(!thread && unscopedThreadId && { unscopedThreadId }),
    },
    body: content + legacyLink,
  };
}

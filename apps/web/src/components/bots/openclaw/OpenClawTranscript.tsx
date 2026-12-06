import {
  openClawHistoryRows,
  type OpenClawMessageView,
} from "@t3tools/client-runtime/openClawTranscript";
import type { OpenClawChat, OpenClawChatMessage } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import {
  AudioLinesIcon,
  BrainIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileIcon,
  FileWarningIcon,
  ImageIcon,
  VideoIcon,
  WrenchIcon,
  WebhookIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { AssistantMessageBody, AssistantMessageFrame } from "../../chat/AssistantMessageBody";
import { MessageCopyButton } from "../../chat/MessageCopyButton";
import { MessageAuthorHeading, TimelineRowTimestamp } from "../../chat/TimelineRowParts";
import { TimelineSystemDivider } from "../../chat/TimelineSystemDivider";
import { CollapsibleUserMessageBody, UserMessageBubble } from "../../chat/UserMessageBubble";
import { WorkLogButton, WorkLogDetails, WorkLogRow } from "../../chat/WorkLog";

const mediaIcons = {
  image: ImageIcon,
  audio: AudioLinesIcon,
  video: VideoIcon,
  file: FileIcon,
  attachment_error: FileWarningIcon,
};

function MessageContent({
  parts,
  role = "assistant",
  streaming = false,
}: {
  parts: Extract<OpenClawMessageView, { kind: "message" }>["parts"];
  role?: "user" | "assistant" | "webhook";
  streaming?: boolean;
}) {
  return parts.map((p) => {
    if (p.type === "text")
      return role === "user" ? (
        <CollapsibleUserMessageBody key={p.key} text={p.text} />
      ) : (
        <AssistantMessageBody
          key={p.key}
          text={p.text}
          cwd={undefined}
          parseRawHtml={false}
          isStreaming={streaming}
          {...(role === "webhook" && { lineBreaks: true })}
          renderInsights
        />
      );
    const Icon = mediaIcons[p.type];
    return (
      <div key={p.key} className="flex min-w-0 items-center gap-2 py-1 text-sm">
        <Icon className="size-4 shrink-0" />
        <span className="break-all">{p.name}</span>
      </div>
    );
  });
}

function MessageMeta({
  message,
  timestampFormat,
  hover = false,
}: {
  message: OpenClawChatMessage;
  timestampFormat: TimestampFormat;
  hover?: boolean;
}) {
  const createdAt = message.at > 0 ? new Date(message.at).toJSON() : null;
  return (
    <div
      className={cn(
        "flex items-center gap-1 text-xs",
        hover &&
          "opacity-0 transition-opacity group-focus-within/timeline-row:opacity-100 group-hover/timeline-row:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      {createdAt && (
        <TimelineRowTimestamp
          alwaysVisible
          createdAt={createdAt}
          timestampFormat={timestampFormat}
        />
      )}
      {message.text && <MessageCopyButton text={message.text} variant="ghost" />}
    </div>
  );
}

function ActivityRow({
  view,
  message,
  timestampFormat,
}: {
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  message: OpenClawChatMessage;
  timestampFormat: TimestampFormat;
}) {
  const { text } = message;
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const Icon = { webhook: WebhookIcon, reasoning: BrainIcon, tool: WrenchIcon }[view.activity];
  const icon = <Icon className="size-3.5 text-muted-foreground" />;
  const label = <span className={cn(view.failed && "text-destructive")}>{view.title}</span>;
  const status = view.status && (
    <span
      className={cn("shrink-0 text-xs text-muted-foreground", view.failed && "text-destructive")}
    >
      {view.status}
    </span>
  );
  if (!text) return <WorkLogRow icon={icon} label={label} trailing={status} />;
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  return (
    <div className="min-w-0">
      <WorkLogButton
        icon={icon}
        label={label}
        trailing={
          <>
            {status}
            <Chevron className="size-3 text-muted-foreground" />
          </>
        }
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
      />
      <div id={id}>
        {expanded && (
          <WorkLogDetails>
            {view.activity === "webhook" ? (
              <>
                <MessageContent parts={view.parts} role="webhook" />
                <MessageMeta message={message} timestampFormat={timestampFormat} />
              </>
            ) : view.activity === "reasoning" ? (
              <AssistantMessageBody text={text} cwd={undefined} parseRawHtml={false} />
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs">{text}</pre>
            )}
          </WorkLogDetails>
        )}
      </div>
    </div>
  );
}

function MessageRow({
  view,
  message,
  streaming = false,
  showMeta = false,
  timestampFormat,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: OpenClawChatMessage;
  streaming?: boolean;
  showMeta?: boolean;
  timestampFormat: TimestampFormat;
}) {
  const gt = useGT();
  const author =
    message.senderLabel ||
    (view.user ? gt("You", { $context: "author of the user's own message" }) : "OpenClaw");
  const content = (
    <MessageContent
      parts={view.parts}
      role={view.user ? "user" : "assistant"}
      streaming={streaming}
    />
  );
  const footer = showMeta && (
    <MessageMeta message={message} timestampFormat={timestampFormat} hover />
  );
  const sender = message.senderLabel && (
    <span className="text-xs text-muted-foreground">{message.senderLabel}</span>
  );
  return view.user ? (
    <div className="group/timeline-row flex min-w-0 flex-col items-end gap-1">
      {sender}
      <UserMessageBubble>
        <MessageAuthorHeading>{author}</MessageAuthorHeading>
        {content}
      </UserMessageBubble>
      {footer}
    </div>
  ) : (
    <AssistantMessageFrame author={author} className="group/timeline-row flex flex-col gap-1">
      {sender}
      {content}
      {footer}
    </AssistantMessageFrame>
  );
}

export function OpenClawTranscript({
  messages,
  liveReplies,
}: {
  messages: readonly OpenClawChatMessage[];
  liveReplies?: typeof OpenClawChat.Type.liveReplies | undefined;
}) {
  const resolve = useMessages();
  const visibility = useClientSettings((s) => s.toolCallVisibility);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  return (
    <>
      {openClawHistoryRows(messages, visibility, resolve).map(({ message, view, showMeta }) => {
        if (view.kind === "divider")
          return (
            <TimelineSystemDivider
              key={message.id}
              label={view.title}
              detail={view.detail}
              wrapDetail
              tone={view.failed ? "danger" : "neutral"}
            />
          );
        if (view.kind === "work")
          return (
            <ActivityRow
              key={message.id}
              message={message}
              timestampFormat={timestampFormat}
              view={view}
            />
          );
        return (
          <MessageRow
            key={message.id}
            view={view}
            message={message}
            showMeta={showMeta}
            timestampFormat={timestampFormat}
          />
        );
      })}
      {liveReplies?.map(
        ({ runId, text }) =>
          text && (
            <MessageRow
              key={runId}
              view={{ kind: "message", user: false, parts: [{ type: "text", key: 0, text }] }}
              message={{ id: runId, role: "assistant", text, at: 0 }}
              streaming
              timestampFormat={timestampFormat}
            />
          ),
      )}
    </>
  );
}

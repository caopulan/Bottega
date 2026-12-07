import {
  openClawTimelineBlocks,
  timelineWithLiveReplies,
  type BotAttachmentTarget,
  type OpenClawTimelineBlock,
  type OpenClawMessageView,
  type BotTimelineMessage,
} from "@t3tools/client-runtime/openClawTranscript";
import type { OpenClawChat, OpenClawChatMessage, OpenClawMessageOrigin } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CalendarClockIcon,
  GitBranchIcon,
  MessagesSquareIcon,
  TerminalIcon,
  ActivityIcon,
  TargetIcon,
  InfoIcon,
  BrainIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PaperclipIcon,
  WebhookIcon,
  WrenchIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "~/timestampFormat";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { AssistantMessageBody, AssistantMessageFrame } from "../../chat/AssistantMessageBody";
import { MessageCopyButton } from "../../chat/MessageCopyButton";
import { MessageAuthorHeading, TimelineRowTimestamp } from "../../chat/TimelineRowParts";
import { TimelineSystemDivider } from "../../chat/TimelineSystemDivider";
import { CollapsibleUserMessageBody, UserMessageBubble } from "../../chat/UserMessageBubble";
import { WorkLogButton, WorkLogDetails, WorkLogRow } from "../../chat/WorkLog";
import { ClawAvatar } from "./OpenClawDirectory";

import { OpenClawAttachment } from "./OpenClawAttachment";

function MessageContent({
  parts,
  role = "assistant",
  streaming = false,
  attachmentTarget,
}: {
  parts: Extract<OpenClawMessageView, { kind: "message" }>["parts"];
  role?: "user" | "assistant" | "event";
  streaming?: boolean;
  attachmentTarget?: BotAttachmentTarget | undefined;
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
          {...(role === "event" && { lineBreaks: true })}
          renderInsights
        />
      );
    return <OpenClawAttachment key={p.key} part={p} target={attachmentTarget} />;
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
  text,
  onInspect,
}: {
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  onInspect?: (() => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const Icon = view.activity === "reasoning" ? BrainIcon : WrenchIcon;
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
        onClick={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
      />
      <div id={id}>
        {expanded && (
          <WorkLogDetails>
            {view.activity === "reasoning" ? (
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

function ActivityGroup({
  entries,
  onInspect,
}: {
  entries: Extract<OpenClawTimelineBlock, { kind: "work-group" }>["entries"];
  onInspect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const failed = entries.some((entry) => entry.view.failed);
  return (
    <div className="min-w-0">
      <WorkLogButton
        icon={<ActivityIcon className="size-3.5 text-muted-foreground" />}
        label={
          <span className={cn(failed && "text-destructive")}>
            {gt("Run activity ({count})", { count: entries.length })}
          </span>
        }
        aria-expanded={expanded}
        trailing={
          expanded ? (
            <ChevronDownIcon className="size-3 text-muted-foreground" />
          ) : (
            <ChevronRightIcon className="size-3 text-muted-foreground" />
          )
        }
        onClick={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
      />
      {expanded && (
        <div className="ml-3 border-l border-border pl-2">
          {entries.map(({ message, view }) => (
            <ActivityRow key={message.id} view={view} text={message.text} onInspect={onInspect} />
          ))}
        </div>
      )}
    </div>
  );
}

const eventIcons = {
  webhook: WebhookIcon,
  session: MessagesSquareIcon,
  mcp: TerminalIcon,
  "worker-result": TerminalIcon,
  subagent: GitBranchIcon,
  schedule: CalendarClockIcon,
  heartbeat: ActivityIcon,
  goal: TargetIcon,
  execution: WrenchIcon,
  system: InfoIcon,
};

type SourceThread = Extract<OpenClawMessageOrigin, { kind: "t3-session" }>["thread"];

function SourceSessionLink({ thread }: { thread: SourceThread }) {
  const gt = useGT();
  return thread.title ? (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: thread.environmentId, threadId: thread.threadId }}
      className="inline-flex items-center gap-1 text-xs font-medium text-info-foreground hover:underline underline-offset-2"
      title={thread.title}
    >
      {gt("Open source session")}
      <ArrowUpRightIcon className="size-3" />
    </Link>
  ) : null;
}

function EventNotice({
  view,
  message,
  timestampFormat,
  hideSourceLinks,
  onInspect,
  attachmentTarget,
}: {
  attachmentTarget?: BotAttachmentTarget | undefined;
  view: Extract<OpenClawMessageView, { kind: "event" }>;
  message: OpenClawChatMessage;
  timestampFormat: TimestampFormat;
  hideSourceLinks: boolean;
  onInspect?: (() => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const resolve = useMessages();
  const createdAt = message.at > 0 ? new Date(message.at).toJSON() : null;
  const time = createdAt
    ? formatDayAwareTimestamp(createdAt, timestampFormat, undefined, undefined, resolve)
    : "";
  const fullTime = createdAt
    ? formatChatTimestampTooltip(createdAt, timestampFormat, resolve)
    : undefined;
  const accessibleName = [
    view.label,
    view.sender,
    view.summary,
    view.status?.label,
    view.mediaLabel,
    time,
  ]
    .filter(Boolean)
    .join(" · ");
  const showSummary = view.summary && (!expanded || view.keepSummaryOpen);
  const source = !hideSourceLinks && view.sourceThread?.title ? view.sourceThread : null;
  const expandable = view.parts.length > 0 || source !== null;
  const Icon = eventIcons[view.event];
  const header = (
    <span className="flex min-h-11 w-full min-w-0 items-center gap-2.5 px-3 py-2 text-start text-sm">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-info/10 text-info-foreground">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span
          className={cn(
            "min-w-0 text-xs text-muted-foreground",
            expanded ? "break-words" : "truncate",
          )}
          dir="auto"
        >
          {view.label}
          {view.sender && " · "}
          {view.sender}
        </span>
        {showSummary && (
          <span
            dir="auto"
            className={cn(
              "min-w-0 font-medium leading-snug text-foreground",
              !expanded && "truncate",
            )}
          >
            {view.summary}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        {view.status && (
          <span
            className={cn(
              "font-medium",
              view.status.tone === "success" && "text-success-foreground",
              view.status.tone === "warning" && "text-warning-foreground",
              view.status.tone === "danger" && "text-destructive",
            )}
          >
            {view.status.label}
          </span>
        )}
        {!expanded && view.mediaCount > 0 && (
          <span aria-hidden="true" className="inline-flex items-center gap-0.5">
            <PaperclipIcon className="size-3" />
            {view.mediaCount > 1 && view.mediaCount}
          </span>
        )}
        {createdAt && (
          <time dateTime={createdAt} aria-label={fullTime}>
            {time}
          </time>
        )}
        {expandable && (
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "size-3.5 transition-transform motion-reduce:transition-none",
              expanded && "rotate-180",
            )}
          />
        )}
      </span>
    </span>
  );
  return (
    <article className="@container w-full min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card">
      <MessageAuthorHeading>
        {[view.label, view.sender].filter(Boolean).join(" · ")}
      </MessageAuthorHeading>
      {expandable ? (
        <Collapsible
          open={expanded}
          onOpenChange={(open) => {
            onInspect?.();
            setExpanded(open);
          }}
        >
          <CollapsibleTrigger
            aria-label={accessibleName}
            aria-description={fullTime}
            className={cn(
              "block w-full rounded-xl text-start transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
              expanded && "rounded-b-none",
            )}
          >
            {header}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div dir="auto" className="min-w-0 border-t border-border/70 px-3 pt-3 pb-2">
              {view.parts.length > 0 && (
                <div className="flex max-h-96 min-w-0 flex-col gap-2 overflow-y-auto [overflow-wrap:anywhere]">
                  <MessageContent
                    parts={view.parts}
                    role="event"
                    attachmentTarget={attachmentTarget}
                  />
                </div>
              )}
              {(source || message.text) && (
                <div className="mt-1 flex items-center justify-between gap-2">
                  {source ? <SourceSessionLink thread={source} /> : <span />}
                  {message.text && <MessageCopyButton text={message.text} variant="ghost" />}
                </div>
              )}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      ) : (
        header
      )}
    </article>
  );
}

function MessageRow({
  view,
  message,
  streaming = false,
  attachmentTarget,
  showMeta = false,
  showAuthor = true,
  timestampFormat,
  botLabel,
  onMention,
  hideSourceLinks = false,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: BotTimelineMessage;
  attachmentTarget?: BotAttachmentTarget | undefined;
  streaming?: boolean;
  showMeta?: boolean;
  showAuthor?: boolean;
  timestampFormat: TimestampFormat;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  hideSourceLinks?: boolean;
}) {
  const gt = useGT();
  const author =
    message.senderLabel ||
    (view.user
      ? gt("You", { $context: "author of the user's own message" })
      : botLabel || "OpenClaw");
  const content = (
    <MessageContent
      parts={view.parts}
      role={view.user ? "user" : "assistant"}
      streaming={streaming}
      attachmentTarget={attachmentTarget}
    />
  );
  const footer = showMeta && !streaming && (
    <MessageMeta message={message} timestampFormat={timestampFormat} hover />
  );
  const source =
    message.origin?.kind === "t3-session" && !hideSourceLinks ? message.origin.thread : null;
  const participantId = message.participantId;
  const mention = participantId && onMention ? () => onMention(participantId) : null;
  return view.user ? (
    <div className="group/timeline-row flex min-w-0 flex-col items-end gap-1">
      {message.senderLabel && <span className="text-xs text-muted-foreground">{author}</span>}
      <UserMessageBubble>
        <MessageAuthorHeading>{author}</MessageAuthorHeading>
        {content}
      </UserMessageBubble>
      {source && <SourceSessionLink thread={source} />}
      {footer}
    </div>
  ) : (
    <AssistantMessageFrame author={author} className="group/timeline-row flex flex-col gap-1">
      {showAuthor && (
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
          {mention ? (
            <button
              type="button"
              aria-label={gt("Mention {name}", { name: author })}
              className="shrink-0 rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={mention}
              onContextMenu={(event) => {
                event.preventDefault();
                mention();
              }}
            >
              <ClawAvatar small />
            </button>
          ) : (
            <ClawAvatar small />
          )}
          <span className="min-w-0 truncate">{author}</span>
        </div>
      )}
      {content}
      {footer}
    </AssistantMessageFrame>
  );
}

export function OpenClawTranscript({
  messages,
  liveReplies,
  attachmentTarget,
  botLabel,
  onMention,
  hideSourceLinks = false,
  onInspect,
}: {
  messages: readonly BotTimelineMessage[];
  attachmentTarget?: BotAttachmentTarget | undefined;
  liveReplies?: typeof OpenClawChat.Type.liveReplies | undefined;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  hideSourceLinks?: boolean | undefined;
  onInspect?: (() => void) | undefined;
}) {
  const resolve = useMessages();
  const visibility = useClientSettings((s) => s.toolCallVisibility);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  return (
    <>
      {openClawTimelineBlocks(
        timelineWithLiveReplies(messages, liveReplies),
        visibility,
        resolve,
      ).map((block) => {
        if (block.kind === "work-group")
          return <ActivityGroup key={block.id} entries={block.entries} onInspect={onInspect} />;
        const { message, view, showMeta, showAuthor } = block.row;
        if (view.kind === "divider") {
          const createdAt = message.at > 0 ? new Date(message.at).toJSON() : null;
          return (
            <TimelineSystemDivider
              key={message.id}
              label={view.title}
              detail={
                <>
                  {view.detail}
                  {createdAt && (
                    <span className="ml-1 text-muted-foreground">
                      {" · "}
                      <TimelineRowTimestamp
                        alwaysVisible
                        createdAt={createdAt}
                        timestampFormat={timestampFormat}
                      />
                    </span>
                  )}
                </>
              }
              wrapDetail
              tone={view.failed ? "danger" : "neutral"}
            />
          );
        }
        if (view.kind === "event")
          return (
            <EventNotice
              key={message.id}
              view={view}
              message={message}
              attachmentTarget={message.attachmentTarget ?? attachmentTarget}
              timestampFormat={timestampFormat}
              hideSourceLinks={hideSourceLinks}
              onInspect={onInspect}
            />
          );
        if (view.kind === "work")
          return (
            <ActivityRow key={message.id} view={view} text={message.text} onInspect={onInspect} />
          );
        return (
          <MessageRow
            key={message.id}
            view={view}
            message={message}
            attachmentTarget={message.attachmentTarget ?? attachmentTarget}
            streaming={message.streaming ?? false}
            showMeta={showMeta}
            showAuthor={showAuthor}
            timestampFormat={timestampFormat}
            botLabel={botLabel}
            onMention={onMention}
            hideSourceLinks={hideSourceLinks}
          />
        );
      })}
    </>
  );
}

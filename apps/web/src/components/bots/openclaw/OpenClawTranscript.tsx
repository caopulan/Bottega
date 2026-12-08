import {
  groupBotContentParts,
  type BotTranscriptOptions,
  openClawTimelineBlocks,
  openClawToolFile,
  timelineWithLiveReplies,
  type BotAttachmentTarget,
  type OpenClawTimelineBlock,
  type OpenClawMessageView,
  type BotTimelineMessage,
} from "@renaissancemind/client-runtime/openClawTranscript";
import type {
  OpenClawChat,
  OpenClawChatMessage,
  OpenClawMessageOrigin,
} from "@renaissancemind/contracts";
import type { TimestampFormat } from "@renaissancemind/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  ReplyIcon,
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
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useEnvironment } from "~/state/environments";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useNowSecond } from "~/hooks/useNowSecond";
import { formatDuration } from "@renaissancemind/shared/orchestrationTiming";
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
import { ClawAvatar } from "./ClawAvatar";
import { BotSourceHeader } from "./BotSourceHeader";

import { OpenClawMediaGroup } from "./OpenClawAttachment";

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
  return groupBotContentParts(parts).map((p) => {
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
    return <OpenClawMediaGroup key={p.key} parts={p.parts} target={attachmentTarget} />;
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
  openAll = false,
  target,
}: {
  openAll?: boolean | undefined;
  target?: BotAttachmentTarget | undefined;
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  onInspect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const file = view.filePath && openClawToolFile(view.filePath);
  const resultText = text === view.command || text === view.filePath ? "" : text;
  const details =
    !!text ||
    !!view.command ||
    !!view.filePath ||
    !!view.childSessionKey ||
    view.exitCode !== undefined;
  const [choice, setExpanded] = useState<boolean | null>(null);
  const expanded = choice ?? (view.failed || openAll);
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
  if (!details) return <WorkLogRow icon={icon} label={label} trailing={status} />;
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
              <div className="grid gap-1.5">
                {view.command && (
                  <code className="whitespace-pre-wrap break-all rounded bg-muted px-2 py-1 text-xs">
                    {view.command}
                  </code>
                )}
                {view.filePath &&
                  (file && target ? (
                    <OpenClawMediaGroup target={target} parts={[file]} />
                  ) : (
                    <code className="break-all text-xs">{view.filePath}</code>
                  ))}
                {view.childSessionKey && target && (
                  <Link
                    to="/bots"
                    search={{
                      env: target.environmentId,
                      claw: target.bindingId,
                      agent: view.childSessionKey.split(":")[1]!,
                      conversation: view.childSessionKey,
                    }}
                    className="text-xs text-info-foreground underline"
                  >
                    {gt("Open subagent session")}
                  </Link>
                )}
                {view.exitCode !== undefined && (
                  <span className="text-xs text-muted-foreground">
                    {gt("Exit code {code}", { code: view.exitCode })}
                  </span>
                )}
                {resultText && (
                  <pre className="whitespace-pre-wrap break-words font-mono text-xs">
                    {resultText}
                  </pre>
                )}
              </div>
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
  openAll = false,
  target,
}: {
  openAll?: boolean | undefined;
  target?: BotAttachmentTarget | undefined;
  entries: Extract<OpenClawTimelineBlock, { kind: "work-group" }>["entries"];
  onInspect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [choice, setExpanded] = useState<boolean | null>(null);
  const failed = entries.some((entry) => entry.view.failed);
  const expanded = choice ?? (failed || openAll);
  const elapsed = (entries.at(-1)?.message.at ?? 0) - (entries[0]?.message.at ?? 0);
  return (
    <div className="min-w-0">
      <WorkLogButton
        icon={<ActivityIcon className="size-3.5 text-muted-foreground" />}
        label={
          <span className={cn(failed && "text-destructive")}>
            {gt("Run activity ({count})", { count: entries.length })}
            {elapsed > 0 && " · " + formatDuration(elapsed)}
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
            <ActivityRow
              key={message.id}
              target={message.attachmentTarget ?? target}
              view={view}
              text={message.text}
              openAll={openAll}
              onInspect={onInspect}
            />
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
  environmentId,
  timestampFormat,
  hideSourceLinks,
  onInspect,
  attachmentTarget,
}: {
  attachmentTarget?: BotAttachmentTarget | undefined;
  view: Extract<OpenClawMessageView, { kind: "event" }>;
  message: OpenClawChatMessage;
  environmentId: EnvironmentId | null;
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
  const source = view.sourceThread;
  const showType = source === null || view.event === "worker-result";
  const accessibleName = [
    showType ? view.label : null,
    source ? null : view.sender,
    view.summary,
    view.status?.label,
    view.mediaLabel,
    time,
  ]
    .filter(Boolean)
    .join(" · ");
  const showSummary = view.summary && (!expanded || view.keepSummaryOpen);
  const expandable = view.parts.length > 0;
  const Icon = eventIcons[view.event];
  const header = (
    <span className="flex min-h-11 w-full min-w-0 items-center gap-2.5 px-3 py-2 text-start text-sm">
      {!source && (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-info/10 text-info-foreground">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className="grid min-w-0 flex-1 gap-0.5">
        {showType && (
          <span
            className={cn(
              "min-w-0 text-xs text-muted-foreground",
              expanded ? "break-words" : "truncate",
            )}
            dir="auto"
          >
            {view.label}
            {!source && view.sender && " · "}
            {!source && view.sender}
          </span>
        )}
        {showSummary && (
          <span
            dir="auto"
            className={cn(
              "min-w-0 font-medium leading-snug text-foreground",
              !expanded && (source ? "line-clamp-3" : "truncate"),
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
        {[showType ? view.label : null, view.sender].filter(Boolean).join(" · ")}
      </MessageAuthorHeading>
      {source && (
        <BotSourceHeader
          thread={source}
          viaEnvironmentId={environmentId}
          hideLink={hideSourceLinks}
        />
      )}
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
              {message.text && (
                <div className="mt-1 flex items-center justify-end">
                  <MessageCopyButton text={message.text} variant="ghost" />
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

function RemoteHost({ env }: { env: EnvironmentId }) {
  const host = useEnvironment(env);
  return host?.label ? (
    <span className="truncate text-xs font-normal text-muted-foreground">{host.label}</span>
  ) : null;
}
function RunningStatus({
  message,
  hideActivity,
}: {
  message: BotTimelineMessage;
  hideActivity: boolean;
}) {
  const gt = useGT();
  const now = useNowSecond();
  const [observed] = useState(() => Date.now());
  const [choice, setChoice] = useState<boolean | null>(null);
  const start = message.startedAt ?? observed;
  const thinking = hideActivity ? undefined : message.thinking;
  const expanded = choice ?? !message.text;
  const end = message.text ? message.thinkingEndedAt : now;
  const duration =
    end !== undefined ? (end - start < 1000 ? "0s" : formatDuration(end - start)) : null;
  const label =
    (!hideActivity && message.liveTool) || (thinking ? gt("Reasoning") : gt("Working…"));
  const heading = (
    <>
      <ActivityIcon aria-hidden className="size-3.5 shrink-0" />
      <span>{label}</span>
      {duration && <span className="tabular-nums"> · {duration}</span>}
    </>
  );
  if (!thinking)
    return (
      <div role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {heading}
      </div>
    );
  return (
    <div className="min-w-0 text-xs text-muted-foreground">
      <button
        type="button"
        className="flex min-h-7 items-center gap-1.5 rounded focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        aria-expanded={expanded}
        onClick={() => setChoice(!expanded)}
      >
        {heading}
        {expanded ? (
          <ChevronDownIcon className="size-3" />
        ) : (
          <ChevronRightIcon className="size-3" />
        )}
      </button>
      {expanded && (
        <div className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words border-l border-border pl-3">
          {thinking}
        </div>
      )}
    </div>
  );
}

function MessageRow({
  view,
  message,
  attachmentTarget,
  showMeta,
  showAuthor,
  timestampFormat,
  botLabel,
  onMention,
  hideSourceLinks,
  options,
  quote,
  reveal,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: BotTimelineMessage;
  attachmentTarget?: BotAttachmentTarget | undefined;
  showMeta: boolean;
  showAuthor: boolean;
  timestampFormat: TimestampFormat;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  hideSourceLinks: boolean;
  options: BotTranscriptOptions;
  quote?: BotTimelineMessage | undefined;
  reveal: (id: string) => void;
}) {
  const gt = useGT();
  const author =
    message.senderLabel ||
    (view.user
      ? gt("You", { $context: "author of the user's own message" })
      : botLabel || "OpenClaw");
  const room = options.layout === "room";
  const senderId =
    message.authorAgentId ||
    message.attachmentTarget?.agentId ||
    attachmentTarget?.agentId ||
    author;
  const avatar = message.participantId
    ? options.participantAvatars?.get(message.participantId)
    : options.botAvatar;
  const participant = message.participantId;
  const triggerMention =
    !view.user && participant && onMention ? () => onMention(participant) : undefined;
  const face = (
    <ClawAvatar small avatar={view.user ? undefined : avatar} name={author} identity={senderId} />
  );
  const source =
    message.origin?.kind === "t3-session" && !hideSourceLinks ? message.origin.thread : null;
  const content = (
    <MessageContent
      parts={view.parts}
      role={view.user ? "user" : "assistant"}
      streaming={message.streaming ?? false}
      attachmentTarget={attachmentTarget}
    />
  );
  const meta = !message.streaming && (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {showMeta && (
        <MessageMeta message={message} timestampFormat={timestampFormat} hover={!room} />
      )}
      {options.onReply && message.sourceMessageId && (
        <button
          type="button"
          aria-label={gt("Reply to {name}", { name: author })}
          className="rounded text-muted-foreground opacity-0 group-hover/timeline-row:opacity-100 group-focus-within/timeline-row:opacity-100 pointer-coarse:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => options.onReply?.(message)}
        >
          <ReplyIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
  const quoteText =
    quote?.text.trim().slice(0, 160) || message.replyPreview || gt("Earlier message");
  const quoteLine = message.replyToId && (
    <button
      type="button"
      disabled={!quote && !options.onRevealMessage}
      onClick={() => reveal(message.replyToId!)}
      className="mb-1 block max-w-full truncate border-l-2 border-info/50 px-2 text-left text-xs text-muted-foreground"
    >
      {quoteText}
    </button>
  );
  const heading = (!view.user || room) && (showAuthor || room) && (
    <div className="flex min-w-0 items-center gap-1.5 pb-0.5 text-xs font-medium text-muted-foreground">
      {triggerMention ? (
        <button
          type="button"
          aria-label={gt("Mention {name}", { name: author })}
          onClick={triggerMention}
          onContextMenu={(event) => {
            event.preventDefault();
            triggerMention();
          }}
          className="shrink-0 rounded focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {face}
        </button>
      ) : (
        face
      )}
      <span className="min-w-0 truncate">{author}</span>
    </div>
  );
  if (room || !view.user)
    return (
      <div
        data-bot-source={message.sourceMessageId}
        className={cn(
          "group/timeline-row min-w-0",
          room && "grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-1.5",
        )}
      >
        {room && (
          <div className="pt-2">
            {triggerMention ? (
              <button
                type="button"
                aria-label={gt("Mention {name}", { name: author })}
                onClick={triggerMention}
                onContextMenu={(e) => {
                  e.preventDefault();
                  triggerMention();
                }}
              >
                {face}
              </button>
            ) : (
              face
            )}
          </div>
        )}
        <AssistantMessageFrame
          author={author}
          className={cn(
            "flex min-w-0 flex-col gap-1",
            (room || options.layout === "bubbles") &&
              "rounded-xl border border-border/70 bg-muted/35 px-3 py-2",
          )}
        >
          {room ? (
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span className="truncate">{author}</span>
              {message.remoteEnvironmentId && <RemoteHost env={message.remoteEnvironmentId} />}
            </div>
          ) : (
            heading
          )}
          {quoteLine}
          {message.streaming &&
            (!message.text ||
              (options.activityMode !== "hidden" && (message.thinking || message.liveTool))) && (
              <RunningStatus message={message} hideActivity={options.activityMode === "hidden"} />
            )}
          {(!message.streaming || !!message.text) && content}
          {source && <SourceSessionLink thread={source} />}
          {message.stopped && (
            <span className="text-xs text-muted-foreground">{gt("Stopped")}</span>
          )}
          {meta}
        </AssistantMessageFrame>
      </div>
    );
  return (
    <div
      data-bot-source={message.sourceMessageId}
      className="group/timeline-row flex min-w-0 flex-col items-end gap-1"
    >
      {message.senderLabel && <span className="text-xs text-muted-foreground">{author}</span>}
      <UserMessageBubble>
        <MessageAuthorHeading>{author}</MessageAuthorHeading>
        {quoteLine}
        {content}
      </UserMessageBubble>
      {source && <SourceSessionLink thread={source} />}
      {meta}
    </div>
  );
}

export function OpenClawTranscript({
  environmentId,
  messages,
  liveReplies,
  attachmentTarget,
  botLabel,
  onMention,
  hideSourceLinks = false,
  onInspect,
  ...options
}: BotTranscriptOptions & {
  environmentId?: EnvironmentId | undefined;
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
  const root = useRef<HTMLDivElement>(null);
  const sources = new Map(
    messages.filter((row) => row.sourceMessageId).map((row) => [row.sourceMessageId, row]),
  );
  const focused = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reveal a requested quote after its history page mounts
  useLayoutEffect(() => {
    const id = options.focusMessageId;
    if (!id) {
      focused.current = null;
      return;
    }
    if (id === focused.current || !messages.some((entry) => entry.sourceMessageId === id)) return;
    const row = root.current?.querySelector<HTMLElement>(
      '[data-bot-source="' + CSS.escape(id) + '"]',
    );
    if (row) {
      focused.current = id;
      row.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }, [options.focusMessageId, messages]);
  const reveal = (id: string) => {
    const node = root.current?.querySelector<HTMLElement>(
      '[data-bot-source="' + CSS.escape(id) + '"]',
    );
    if (node) {
      onInspect?.();
      node.scrollIntoView({ block: "center", behavior: "instant" });
    } else options.onRevealMessage?.(id);
  };
  return (
    <div ref={root} className="grid min-w-0 gap-3">
      {openClawTimelineBlocks(
        timelineWithLiveReplies(messages, liveReplies, options.activeRunIds),
        visibility,
        resolve,
        options.activityMode,
      ).map((block) => {
        if (block.kind === "work-group")
          return (
            <ActivityGroup
              key={block.id + ":" + (options.activityMode ?? "")}
              target={attachmentTarget}
              entries={block.entries}
              openAll={options.activityMode === "expanded"}
              onInspect={onInspect}
            />
          );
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
              environmentId={environmentId ?? attachmentTarget?.environmentId ?? null}
              attachmentTarget={message.attachmentTarget ?? attachmentTarget}
              timestampFormat={timestampFormat}
              hideSourceLinks={hideSourceLinks}
              onInspect={onInspect}
            />
          );
        if (view.kind === "work")
          return (
            <ActivityRow
              key={message.id + ":" + (options.activityMode ?? "")}
              target={message.attachmentTarget ?? attachmentTarget}
              view={view}
              text={message.text}
              openAll={options.activityMode === "expanded"}
              onInspect={onInspect}
            />
          );
        return (
          <MessageRow
            key={message.id}
            view={view}
            message={message}
            attachmentTarget={message.attachmentTarget ?? attachmentTarget}
            options={options}
            quote={message.replyToId ? sources.get(message.replyToId) : undefined}
            reveal={reveal}
            showMeta={showMeta}
            showAuthor={showAuthor}
            timestampFormat={timestampFormat}
            botLabel={botLabel}
            onMention={onMention}
            hideSourceLinks={hideSourceLinks}
          />
        );
      })}
    </div>
  );
}

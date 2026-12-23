import {
  botMessageAuthorName,
  computeOpenClawInlineDiff,
  formatOpenClawDuration,
  groupBotContentParts,
  openClawConversationTurns,
  openClawToolFile,
  summarizeBotQuoteText,
  summarizeOpenClawWorkEntries,
  timelineWithLiveReplies,
  type BotAttachmentTarget,
  type BotTimelineMessage,
  type BotTranscriptOptions,
  type OpenClawBotTurn,
  type OpenClawMessageView,
  type OpenClawWorkEntry,
} from "@renaissancemind/client-runtime/openClawTranscript";
import type {
  EnvironmentId,
  OpenClawChat,
  OpenClawChatMessage,
  OpenClawMessageOrigin,
} from "@renaissancemind/contracts";
import type { TimestampFormat } from "@renaissancemind/contracts/settings";
import { formatDuration } from "@renaissancemind/shared/orchestrationTiming";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  AlertCircleIcon,
  ArrowUpRightIcon,
  BrainIcon,
  CalendarClockIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  GitBranchIcon,
  InfoIcon,
  MessagesSquareIcon,
  PaperclipIcon,
  QuoteIcon,
  ReplyIcon,
  RotateCcwIcon,
  SquareIcon,
  TargetIcon,
  TerminalIcon,
  WebhookIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useNowSecond } from "~/hooks/useNowSecond";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "~/timestampFormat";
import { AssistantMessageBody, AssistantMessageFrame } from "../../chat/AssistantMessageBody";
import { MessageCopyButton } from "../../chat/MessageCopyButton";
import { MessageAuthorHeading, TimelineRowTimestamp } from "../../chat/TimelineRowParts";
import { TimelineSystemDivider } from "../../chat/TimelineSystemDivider";
import { failedToolIconClassName } from "../../chat/TimelineToolActivityIcon";
import { CollapsibleUserMessageBody, UserMessageBubble } from "../../chat/UserMessageBubble";
import {
  WorkLogBlock,
  WorkLogButton,
  WorkLogDetails,
  WorkLogList,
  WorkLogRow,
} from "../../chat/WorkLog";
import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Spinner } from "../../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { BotHostIcon } from "../BotHostIcon";
import { BotSourceHeader } from "./BotSourceHeader";
import { ClawAvatar } from "./ClawAvatar";
import { OpenClawMediaGroup, OpenClawSessionFilePreviewDialog } from "./OpenClawAttachment";

function useOnDemandFullMessage(
  target: BotAttachmentTarget | undefined,
  message: Pick<BotTimelineMessage, "truncated" | "sourceMessageId" | "fullSourceId">,
) {
  const request = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const messageId = message.fullSourceId ?? message.sourceMessageId;
  const available = Boolean(message.truncated && messageId && target);
  const [fullText, setFullText] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const toggle = async () => {
    if (!available || !target || !messageId) return;
    if (fullText !== null) {
      setExpanded(!expanded);
      return;
    }
    if (loading) return;
    setLoading(true);
    setFailed(false);
    const res = await request({
      environmentId: target.environmentId,
      input: {
        bindingId: target.bindingId,
        agentId: target.agentId,
        fileSession: target.sessionKey,
        method: "chat.message.get",
        params: { messageId },
      },
    });
    setLoading(false);
    if (res._tag === "Success" && res.value && typeof res.value === "object") {
      const record = res.value as Record<string, unknown>;
      if (record.ok === true && typeof record.text === "string" && record.text.length > 0) {
        setFullText(record.text);
        setExpanded(true);
        return;
      }
    }
    setFailed(true);
  };

  return {
    available,
    fullText: expanded ? fullText : null,
    expanded,
    loading,
    failed,
    toggle,
  };
}

function MessageContent({
  parts,
  role = "assistant",
  streaming = false,
  environmentId,
  attachmentTarget,
  onOpenRelativeFile,
}: {
  parts: Extract<OpenClawMessageView, { kind: "message" }>["parts"];
  role?: "user" | "assistant" | "event";
  streaming?: boolean;
  environmentId?: EnvironmentId | null | undefined;
  attachmentTarget?: BotAttachmentTarget | undefined;
  onOpenRelativeFile?: ((relativePath: string) => void) | undefined;
}) {
  const effectiveEnvId = attachmentTarget?.environmentId ?? environmentId ?? undefined;
  const openRelativeFile = attachmentTarget && onOpenRelativeFile ? onOpenRelativeFile : undefined;
  return groupBotContentParts(parts).map((p) => {
    if (p.type === "text")
      return role === "user" ? (
        <CollapsibleUserMessageBody key={p.key} text={p.text} environmentId={effectiveEnvId} />
      ) : (
        <AssistantMessageBody
          key={p.key}
          text={p.text}
          cwd={undefined}
          environmentId={effectiveEnvId}
          onOpenRelativeFile={openRelativeFile}
          parseRawHtml={false}
          isStreaming={streaming}
          {...(role === "event"
            ? { lineBreaks: true }
            : { previewMarkdownFences: true, previewHtmlFences: true })}
          renderInsights
        />
      );
    return <OpenClawMediaGroup key={p.key} parts={p.parts} target={attachmentTarget} />;
  });
}

function MessageReplyButton({ author, onReply }: { author: string; onReply: () => void }) {
  const gt = useGT();
  const label = gt("Reply to {name}", { name: author });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            aria-label={label}
            onClick={onReply}
          />
        }
      >
        <ReplyIcon className="size-3" />
      </TooltipTrigger>
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

function MessageActionsBar({
  text,
  createdAt,
  timestampFormat,
  author,
  align = "start",
  showTimestamp = true,
  onReply,
  trailing,
}: {
  text: string;
  createdAt: string | null;
  timestampFormat: TimestampFormat;
  author: string;
  align?: "start" | "end";
  showTimestamp?: boolean;
  onReply?: (() => void) | undefined;
  trailing?: ReactNode;
}) {
  if (!text && !createdAt && !onReply && !trailing) return null;
  return (
    <div
      className={cn(
        "flex min-h-6 flex-wrap items-center gap-1 text-xs opacity-0 transition-opacity duration-150 group-focus-within/timeline-row:opacity-100 group-hover/timeline-row:opacity-100 pointer-coarse:opacity-100",
        align === "end" ? "justify-end" : "justify-start",
      )}
    >
      {showTimestamp && createdAt ? (
        <TimelineRowTimestamp
          alwaysVisible
          createdAt={createdAt}
          timestampFormat={timestampFormat}
        />
      ) : null}
      {text ? <MessageCopyButton text={text} variant="ghost" /> : null}
      {onReply ? <MessageReplyButton author={author} onReply={onReply} /> : null}
      {trailing}
    </div>
  );
}

function EmbeddedQuoteCard({
  replyToId,
  replyPreview,
  quote,
  userBubble = false,
  userLabel,
  botLabel,
  canReveal,
  onReveal,
}: {
  replyToId: string;
  replyPreview?: string | undefined;
  quote?: BotTimelineMessage | undefined;
  userBubble?: boolean;
  userLabel: string;
  botLabel?: string | undefined;
  canReveal: boolean;
  onReveal: (id: string) => void;
}) {
  const gt = useGT();
  const previewText = summarizeBotQuoteText(
    quote,
    replyPreview
      ? summarizeBotQuoteText({ text: replyPreview }, replyPreview)
      : gt("Earlier message"),
  );
  const quoteAuthor = quote ? botMessageAuthorName(quote, userLabel, botLabel) : null;

  return (
    <button
      type="button"
      disabled={!canReveal}
      onClick={() => onReveal(replyToId)}
      className={cn(
        "mb-1.5 flex w-full min-w-0 flex-col gap-0.5 overflow-hidden rounded-lg border-l-2 px-2.5 py-1.5 text-left text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60 disabled:cursor-default",
        userBubble
          ? "border-primary/70 bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.13]"
          : "border-primary/65 bg-muted/55 hover:bg-muted/85 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]",
      )}
    >
      {quoteAuthor ? (
        <span
          aria-hidden="true"
          className={cn(
            "flex min-w-0 items-center gap-1 truncate text-2xs font-semibold",
            userBubble ? "text-message-foreground/85" : "text-foreground/85",
          )}
        >
          <ReplyIcon className="size-2.5 shrink-0 opacity-70" />
          <span className="truncate">{quoteAuthor}</span>
        </span>
      ) : null}
      <span
        dir="auto"
        className={cn(
          "line-clamp-2 min-w-0 break-words leading-snug",
          userBubble ? "text-message-foreground/75" : "text-muted-foreground",
        )}
      >
        {previewText}
      </span>
    </button>
  );
}

function StepIcon({ view }: { view: Extract<OpenClawMessageView, { kind: "work" }> }) {
  const className = cn(
    "size-4 shrink-0",
    view.failed ? failedToolIconClassName : "text-icon-muted",
  );
  if (view.activity === "reasoning") return <BrainIcon aria-hidden="true" className={className} />;
  if (view.failed) return <AlertCircleIcon aria-hidden="true" className={className} />;
  if (view.command) return <TerminalIcon aria-hidden="true" className={className} />;
  if (view.filePath) return <FileTextIcon aria-hidden="true" className={className} />;
  return <WrenchIcon aria-hidden="true" className={className} />;
}

function ActivityRow({
  message,
  view,
  text,
  onInspect,
  target,
  onOpenRelativeFile,
}: {
  message: BotTimelineMessage;
  target?: BotAttachmentTarget | undefined;
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  onInspect?: (() => void) | undefined;
  onOpenRelativeFile?: ((relativePath: string) => void) | undefined;
}) {
  const gt = useGT();
  const full = useOnDemandFullMessage(target, message);
  const diffView = view.diff ? computeOpenClawInlineDiff(view.diff) : null;
  const file = view.filePath && openClawToolFile(view.filePath);
  const displayedText = full.fullText ?? text;
  const resultText =
    displayedText === view.command || displayedText === view.filePath ? "" : displayedText;
  const details =
    !!displayedText ||
    !!view.command ||
    !!view.filePath ||
    !!view.childSessionKey ||
    view.exitCode !== undefined ||
    diffView !== null ||
    full.available;
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const iconNode = <StepIcon view={view} />;
  const diffStatsNode =
    diffView && (diffView.added > 0 || diffView.removed > 0) ? (
      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-2xs tabular-nums">
        {diffView.added > 0 ? (
          <span className="text-diff-addition-foreground">+{diffView.added}</span>
        ) : null}
        {diffView.removed > 0 ? (
          <span className="text-diff-deletion-foreground">-{diffView.removed}</span>
        ) : null}
      </span>
    ) : null;
  const statusNode = view.status ? (
    <span
      className={cn(
        "shrink-0 text-xs",
        view.failed ? "font-medium text-destructive/80" : "text-muted-foreground",
      )}
    >
      {view.status}
    </span>
  ) : null;
  const labelNode = (
    <span className={cn("block truncate", view.failed ? "text-foreground/85" : undefined)}>
      {view.title}
    </span>
  );

  if (!details) {
    return (
      <WorkLogRow
        icon={iconNode}
        label={labelNode}
        trailing={
          diffStatsNode || statusNode ? (
            <span className="flex shrink-0 items-center gap-1.5">
              {diffStatsNode}
              {statusNode}
            </span>
          ) : null
        }
      />
    );
  }

  return (
    <div className="min-w-0">
      <WorkLogButton
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
        icon={iconNode}
        label={labelNode}
        trailing={
          <span className="flex shrink-0 items-center gap-1.5">
            {diffStatsNode}
            {statusNode}
            <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
              <ChevronRightIcon
                className={cn(
                  "size-3 shrink-0 text-icon-muted opacity-70 transition-transform duration-200",
                  expanded && "rotate-90",
                )}
              />
            </span>
          </span>
        }
      />
      <div id={id}>
        {expanded ? (
          view.activity === "reasoning" ? (
            <WorkLogDetails kind="text">
              <div className="text-xs text-muted-foreground">
                <AssistantMessageBody
                  text={displayedText}
                  cwd={undefined}
                  environmentId={target?.environmentId}
                  onOpenRelativeFile={target ? onOpenRelativeFile : undefined}
                  parseRawHtml={false}
                />
              </div>
            </WorkLogDetails>
          ) : (
            <WorkLogDetails kind="compact-panel">
              <div className="ms-6 grid min-w-0 gap-1.5 border-l border-border/60 py-1 pl-3 pr-1">
                {view.command ? (
                  <code className="whitespace-pre-wrap break-all rounded-md bg-muted/70 px-2 py-1 font-mono text-2xs text-foreground/90">
                    {view.command}
                  </code>
                ) : null}
                {view.filePath ? (
                  file && target ? (
                    <OpenClawMediaGroup target={target} parts={[file]} />
                  ) : (
                    <code className="break-all font-mono text-2xs text-muted-foreground">
                      {view.filePath}
                    </code>
                  )
                ) : null}
                {diffView && diffView.lines.length > 0 ? (
                  <div className="max-h-64 overflow-auto rounded-md border border-border/60 bg-muted/35 py-1 font-mono text-2xs leading-relaxed">
                    {diffView.lines.map((line) => (
                      <div
                        key={line.key}
                        className={cn(
                          "px-2 whitespace-pre-wrap break-all",
                          line.kind === "add" &&
                            "bg-diff-addition/15 text-diff-addition-foreground",
                          line.kind === "del" &&
                            "bg-diff-deletion/15 text-diff-deletion-foreground",
                          line.kind === "gap" && "text-center text-muted-foreground/70 select-none",
                          line.kind === "context" && "text-muted-foreground",
                        )}
                      >
                        {line.kind === "add"
                          ? `+ ${line.text}`
                          : line.kind === "del"
                            ? `- ${line.text}`
                            : line.kind === "gap"
                              ? line.text
                              : `  ${line.text}`}
                      </div>
                    ))}
                  </div>
                ) : null}
                {view.childSessionKey && target ? (
                  <Link
                    to="/bots"
                    search={{
                      env: target.environmentId,
                      claw: target.bindingId,
                      agent: view.childSessionKey.split(":")[1]!,
                      conversation: view.childSessionKey,
                    }}
                    className="text-xs text-info-foreground underline underline-offset-2"
                  >
                    {gt("Open subagent session")}
                  </Link>
                ) : null}
                {view.exitCode !== undefined ? (
                  <span className="text-2xs text-muted-foreground">
                    {gt("Exit code {code}", { code: view.exitCode })}
                  </span>
                ) : null}
                {resultText ? (
                  <pre className="max-h-60 overflow-auto rounded-md bg-muted/45 p-2 whitespace-pre-wrap break-words font-mono text-2xs text-muted-foreground">
                    {resultText}
                  </pre>
                ) : null}
                {full.available ? (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={full.loading}
                      onClick={() => void full.toggle()}
                    >
                      {full.loading
                        ? gt("Loading…")
                        : full.expanded
                          ? gt("Collapse full output")
                          : gt("Show full output")}
                    </Button>
                    {full.failed ? (
                      <span className="text-2xs text-destructive">
                        {gt("Full output is unavailable.")}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </WorkLogDetails>
          )
        ) : null}
      </div>
    </div>
  );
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
    <span role="status" className="inline-flex min-w-0 items-baseline gap-1.5">
      <span className="truncate text-foreground/85">{label}</span>
      {duration ? (
        <span className="shrink-0 text-muted-foreground tabular-nums">· {duration}</span>
      ) : null}
    </span>
  );
  if (!thinking) {
    return (
      <WorkLogBlock>
        <WorkLogRow icon={<Spinner size="sm" aria-hidden="true" />} label={heading} />
      </WorkLogBlock>
    );
  }
  return (
    <WorkLogBlock>
      <WorkLogButton
        aria-label={[label, duration].filter(Boolean).join(" · ")}
        aria-expanded={expanded}
        onClick={() => setChoice(!expanded)}
        icon={<Spinner size="sm" aria-hidden="true" />}
        label={heading}
        trailing={
          <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
            <ChevronRightIcon
              className={cn(
                "size-3 shrink-0 text-icon-muted opacity-70 transition-transform duration-200",
                expanded && "rotate-90",
              )}
            />
          </span>
        }
      />
      {expanded ? (
        <WorkLogDetails kind="text">
          <div className="max-h-32 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
            {thinking}
          </div>
        </WorkLogDetails>
      ) : null}
    </WorkLogBlock>
  );
}

function TurnProcessCard({
  entries,
  streamingMessage,
  hasReplyContent,
  hideActivity,
  openAll = false,
  target,
  onInspect,
  onOpenRelativeFile,
}: {
  entries: readonly OpenClawWorkEntry[];
  streamingMessage?: BotTimelineMessage | undefined;
  hasReplyContent: boolean;
  hideActivity: boolean;
  openAll?: boolean | undefined;
  target?: BotAttachmentTarget | undefined;
  onInspect?: (() => void) | undefined;
  onOpenRelativeFile?: ((relativePath: string) => void) | undefined;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const now = useNowSecond();
  const [observed] = useState(() => Date.now());
  const [choice, setExpanded] = useState<boolean | null>(null);
  const failedCount = entries.filter((entry) => entry.view.failed).length;
  const failed = failedCount > 0;
  const isLive = Boolean(streamingMessage);

  if (entries.length === 1 && !isLive) {
    const single = entries[0]!;
    return (
      <WorkLogBlock>
        <ActivityRow
          message={single.message}
          target={single.message.attachmentTarget ?? target}
          view={single.view}
          text={single.message.text}
          onInspect={onInspect}
          onOpenRelativeFile={onOpenRelativeFile}
        />
      </WorkLogBlock>
    );
  }

  const expanded = choice ?? openAll;
  const firstAt = streamingMessage?.startedAt ?? entries[0]?.message.at ?? 0;
  const lastAt = isLive
    ? streamingMessage?.text
      ? (streamingMessage.thinkingEndedAt ?? now)
      : now
    : (entries.at(-1)?.message.at ?? 0);
  const start = isLive && firstAt <= 0 ? observed : firstAt;
  const elapsed = start > 0 && lastAt >= start ? lastAt - start : 0;
  const durationLabel = elapsed > 0 ? (elapsed < 1000 ? "0s" : formatDuration(elapsed)) : null;
  const liveThinking = !hideActivity ? streamingMessage?.thinking : undefined;
  const liveLabel = isLive
    ? (!hideActivity && streamingMessage?.liveTool) ||
      (liveThinking ? gt("Reasoning") : gt("Working…"))
    : null;
  const hasInlineLiveStep = Boolean(isLive && (streamingMessage?.liveTool || liveThinking));
  const headerLiveLabel = expanded && hasInlineLiveStep ? null : liveLabel;
  const runActivityLabel = summarizeOpenClawWorkEntries(entries, resolve);
  const failedLabel = failedCount > 0 ? gt("{count} failed", { count: failedCount }) : null;
  const triggerLabel = [headerLiveLabel, runActivityLabel, failedLabel, durationLabel]
    .filter(Boolean)
    .join(" · ");

  return (
    <WorkLogBlock>
      <WorkLogButton
        aria-label={triggerLabel}
        aria-expanded={expanded}
        onClick={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
        icon={
          isLive ? (
            <Spinner size="sm" aria-hidden="true" />
          ) : failed ? (
            <AlertCircleIcon
              aria-hidden="true"
              className={cn("size-4 shrink-0", failedToolIconClassName)}
            />
          ) : (
            <ActivityIcon aria-hidden="true" className="size-4 shrink-0 text-icon-muted" />
          )
        }
        label={
          <span className="flex min-w-0 items-baseline gap-1.5">
            {headerLiveLabel ? (
              <span role="status" className="flex min-w-0 items-baseline gap-1.5 truncate">
                <span className="truncate text-foreground/85">{headerLiveLabel}</span>
                <span className="shrink-0 text-secondary-label">· {runActivityLabel}</span>
              </span>
            ) : (
              <span className="truncate">{runActivityLabel}</span>
            )}
            {failedLabel ? (
              <span className="shrink-0 text-xs text-destructive/80">· {failedLabel}</span>
            ) : null}
            {durationLabel ? (
              <span className="shrink-0 text-muted-foreground tabular-nums">· {durationLabel}</span>
            ) : null}
          </span>
        }
        trailing={
          <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
            <ChevronRightIcon
              className={cn(
                "size-3 shrink-0 text-icon-muted opacity-70 transition-transform duration-200",
                expanded && "rotate-90",
              )}
            />
          </span>
        }
      />
      {!expanded && isLive && liveThinking && !hasReplyContent ? (
        <div className="ms-7 max-h-24 overflow-y-auto py-0.5 text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
          {liveThinking}
        </div>
      ) : null}
      {expanded ? (
        <div className="ms-3 max-h-[min(18rem,50dvh)] min-w-0 overflow-y-auto border-l border-border/60 pl-2 pt-0.5">
          <WorkLogList>
            {entries.map(({ message, view }) => (
              <ActivityRow
                key={message.id}
                message={message}
                target={message.attachmentTarget ?? target}
                view={view}
                text={message.text}
                onInspect={onInspect}
                onOpenRelativeFile={onOpenRelativeFile}
              />
            ))}
            {hasInlineLiveStep ? (
              <div role="status" className="min-w-0">
                <WorkLogRow
                  icon={<Spinner size="sm" aria-hidden="true" />}
                  label={<span className="truncate text-foreground/85">{liveLabel}</span>}
                >
                  {liveThinking ? (
                    <WorkLogDetails kind="text">
                      <div className="max-h-32 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                        {liveThinking}
                      </div>
                    </WorkLogDetails>
                  ) : null}
                </WorkLogRow>
              </div>
            ) : null}
          </WorkLogList>
        </div>
      ) : null}
    </WorkLogBlock>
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
      className="inline-flex items-center gap-1 text-xs font-medium text-info-foreground underline-offset-2 hover:underline"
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
    <article
      data-bot-anchor={message.id}
      className="@container w-full min-w-0 overflow-hidden rounded-xl border border-border/75 bg-card/90 shadow-2xs"
    >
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
              "block w-full rounded-xl text-start transition-colors hover:bg-accent/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60",
              expanded && "rounded-b-none",
            )}
          >
            {header}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div dir="auto" className="min-w-0 border-t border-border/65 px-3 pt-3 pb-2">
              {view.parts.length > 0 && (
                <div className="flex max-h-96 min-w-0 flex-col gap-2 overflow-y-auto [overflow-wrap:anywhere]">
                  <MessageContent
                    parts={view.parts}
                    role="event"
                    environmentId={environmentId}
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

function UserMessageRow({
  view,
  message,
  environmentId,
  attachmentTarget,
  timestampFormat,
  botLabel,
  hideSourceLinks,
  options,
  quote,
  highlighted,
  reveal,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: BotTimelineMessage;
  environmentId: EnvironmentId | null;
  attachmentTarget?: BotAttachmentTarget | undefined;
  timestampFormat: TimestampFormat;
  botLabel?: string | undefined;
  hideSourceLinks: boolean;
  options: BotTranscriptOptions;
  quote?: BotTimelineMessage | undefined;
  highlighted: boolean;
  reveal: (id: string) => void;
}) {
  const gt = useGT();
  const userLabel = gt("You", { $context: "author of the user's own message" });
  const author = botMessageAuthorName(message, userLabel, botLabel);
  const createdAt = message.at > 0 ? new Date(message.at).toJSON() : null;
  const source =
    message.origin?.kind === "t3-session" && !hideSourceLinks ? message.origin.thread : null;

  const delivery = message.delivery;

  return (
    <div
      data-bot-anchor={message.id}
      data-bot-source={message.sourceMessageId}
      className={cn(
        "group/timeline-row flex min-w-0 flex-col items-end gap-1 rounded-2xl transition-colors",
        highlighted && "bg-primary/[0.05] ring-2 ring-primary/40 p-1.5 -m-1.5",
      )}
    >
      {message.senderLabel ? (
        <span className="px-1 text-2xs font-medium text-muted-foreground">{author}</span>
      ) : null}
      <UserMessageBubble
        className={cn(
          "rounded-tr-md shadow-2xs",
          delivery?.status === "failed" && "ring-1 ring-destructive/50",
        )}
      >
        <MessageAuthorHeading>{author}</MessageAuthorHeading>
        {message.replyToId ? (
          <EmbeddedQuoteCard
            replyToId={message.replyToId}
            replyPreview={message.replyPreview}
            quote={quote}
            userBubble
            userLabel={userLabel}
            botLabel={botLabel}
            canReveal={Boolean(quote || options.onRevealMessage)}
            onReveal={reveal}
          />
        ) : null}
        <MessageContent
          parts={view.parts}
          role="user"
          environmentId={environmentId}
          streaming={message.streaming ?? false}
          attachmentTarget={attachmentTarget}
        />
      </UserMessageBubble>
      {delivery?.status === "failed" ? (
        <div
          role="alert"
          className="flex min-h-6 flex-wrap items-center justify-end gap-1.5 text-xs text-destructive"
        >
          <AlertCircleIcon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="max-w-80 truncate">{delivery.error || gt("Failed")}</span>
          {options.onRetryMessage ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => options.onRetryMessage?.(delivery.requestId)}
            >
              <RotateCcwIcon />
              {gt("Retry")}
            </Button>
          ) : null}
          {options.onDismissMessage ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt("Dismiss")}
              onClick={() => options.onDismissMessage?.(delivery.requestId)}
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
      ) : (
        <MessageActionsBar
          text={message.text}
          createdAt={createdAt}
          timestampFormat={timestampFormat}
          author={author}
          align="end"
          onReply={
            !delivery && options.onReply && message.sourceMessageId
              ? () => options.onReply?.(message)
              : undefined
          }
          trailing={source ? <SourceSessionLink thread={source} /> : undefined}
        />
      )}
    </div>
  );
}

function BotMessageSegmentView({
  segment,
  primarySourceId,
  environmentId,
  effectiveTarget,
  onOpenRelativeFile,
}: {
  segment: Extract<OpenClawBotTurn["segments"][number], { kind: "message" }>;
  primarySourceId: string | undefined;
  environmentId?: EnvironmentId | null | undefined;
  effectiveTarget?: BotAttachmentTarget | undefined;
  onOpenRelativeFile?: ((relativePath: string) => void) | undefined;
}) {
  const gt = useGT();
  const target = segment.message.attachmentTarget ?? effectiveTarget;
  const full = useOnDemandFullMessage(target, segment.message);
  const distinctSourceId =
    segment.message.sourceMessageId && segment.message.sourceMessageId !== primarySourceId
      ? segment.message.sourceMessageId
      : undefined;
  const openRelative = target && onOpenRelativeFile ? onOpenRelativeFile : undefined;

  return (
    <div
      data-bot-anchor={segment.message.id}
      data-bot-source={distinctSourceId}
      className="min-w-0"
    >
      {full.fullText ? (
        <AssistantMessageBody
          text={full.fullText}
          cwd={undefined}
          environmentId={target?.environmentId ?? environmentId ?? undefined}
          onOpenRelativeFile={openRelative}
          parseRawHtml={false}
          previewMarkdownFences
          previewHtmlFences
          renderInsights
        />
      ) : (
        <MessageContent
          parts={segment.view.parts}
          role="assistant"
          streaming={segment.message.streaming ?? false}
          environmentId={environmentId}
          attachmentTarget={target}
          onOpenRelativeFile={openRelative}
        />
      )}
      {full.available ? (
        <div className="mt-1.5 flex items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={full.loading}
            onClick={() => void full.toggle()}
          >
            {full.loading
              ? gt("Loading…")
              : full.expanded
                ? gt("Collapse full message")
                : gt("Show full message")}
          </Button>
          {full.failed ? (
            <span className="text-2xs text-destructive">{gt("Full message is unavailable.")}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function BotTurnRow({
  turn,
  environmentId,
  attachmentTarget,
  timestampFormat,
  botLabel,
  onMention,
  onInspect,
  hideSourceLinks,
  options,
  quote,
  highlightedId,
  reveal,
  renderTurnAttention,
  onOpenRelativeFile,
}: {
  turn: OpenClawBotTurn;
  environmentId?: EnvironmentId | null | undefined;
  attachmentTarget?: BotAttachmentTarget | undefined;
  timestampFormat: TimestampFormat;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  onInspect?: (() => void) | undefined;
  hideSourceLinks: boolean;
  options: BotTranscriptOptions;
  quote?: BotTimelineMessage | undefined;
  highlightedId: string | null;
  reveal: (id: string) => void;
  renderTurnAttention?: ((turn: OpenClawBotTurn) => ReactNode) | undefined;
  onOpenRelativeFile?: ((target: BotAttachmentTarget, relativePath: string) => void) | undefined;
}) {
  const gt = useGT();
  const userLabel = gt("You", { $context: "author of the user's own message" });
  const author = turn.senderLabel || botLabel || "OpenClaw";
  const effectiveTarget = turn.attachmentTarget ?? attachmentTarget;
  const senderId = turn.authorAgentId || effectiveTarget?.agentId || author;
  const avatar = turn.participantId
    ? options.participantAvatars?.get(turn.participantId)
    : options.botAvatar;
  const triggerMention =
    turn.participantId && onMention ? () => onMention(turn.participantId!) : undefined;
  const isStreaming = Boolean(turn.streamingMessage);
  const face = (
    <span className="relative inline-flex shrink-0">
      <ClawAvatar
        avatar={avatar}
        name={author}
        identity={senderId}
        className="size-7 rounded-lg text-2xs shadow-2xs"
      />
      {isStreaming ? (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-primary ring-2 ring-background"
        />
      ) : null}
    </span>
  );

  const primary = turn.primaryMessage;
  const createdAt = !isStreaming && primary.at > 0 ? new Date(primary.at).toJSON() : null;
  const source =
    primary.origin?.kind === "t3-session" && !hideSourceLinks ? primary.origin.thread : null;
  const lastWorkIndex = turn.segments.findLastIndex((segment) => segment.kind === "work");
  const hasMessageSegments = turn.segments.some((segment) => segment.kind === "message");
  const copyableText = turn.segments
    .flatMap((segment) =>
      segment.kind === "message" && segment.message.text.trim() ? [segment.message.text] : [],
    )
    .join("\n\n");
  const highlighted =
    highlightedId !== null &&
    (turn.sourceMessageIds.includes(highlightedId) ||
      turn.primaryMessage.id === highlightedId ||
      turn.segments.some((s) => s.kind === "message" && s.message.id === highlightedId));
  const handleRelativeFile =
    effectiveTarget && onOpenRelativeFile
      ? (relativePath: string) => onOpenRelativeFile(effectiveTarget, relativePath)
      : undefined;

  return (
    <div
      data-bot-anchor={primary.id}
      data-bot-source={primary.sourceMessageId ?? turn.sourceMessageIds[0]}
      className={cn(
        "group/timeline-row grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-2.5 rounded-2xl transition-colors",
        highlighted && "bg-primary/[0.05] ring-2 ring-primary/40 p-1.5 -m-1.5",
      )}
    >
      <div className="pt-0.5">
        {triggerMention ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt("Mention {name}", { name: author })}
                  onClick={triggerMention}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    triggerMention();
                  }}
                  className="cursor-pointer rounded-lg transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                />
              }
            >
              {face}
            </TooltipTrigger>
            <TooltipPopup>{gt("Mention {name}", { name: author })}</TooltipPopup>
          </Tooltip>
        ) : (
          face
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-h-5 min-w-0 items-center gap-2 px-0.5">
          <span className="truncate text-xs font-semibold text-foreground/90">{author}</span>
          {turn.remoteEnvironmentId && <BotHostIcon env={turn.remoteEnvironmentId} />}
          {createdAt ? (
            <TimelineRowTimestamp
              alwaysVisible
              createdAt={createdAt}
              timestampFormat={timestampFormat}
              className="text-2xs text-muted-foreground/75"
            />
          ) : null}
          {!isStreaming && turn.durationMs ? (
            <span className="shrink-0 text-2xs text-muted-foreground/75 tabular-nums">
              · {formatOpenClawDuration(turn.durationMs)}
            </span>
          ) : null}
          {turn.subagentCount > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/65 px-1.5 py-0.5 text-2xs text-muted-foreground">
              <GitBranchIcon aria-hidden="true" className="size-2.5" />
              {gt("{count, plural, one {{count} subagent} other {{count} subagents}}", {
                count: turn.subagentCount,
              })}
            </span>
          ) : null}
          {isStreaming && turn.canStop && turn.participantId && options.onStopMember ? (
            <div className="ml-auto">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={gt("Stop {name}", { name: author })}
                onClick={() => options.onStopMember?.(turn.participantId!)}
              >
                <SquareIcon className="size-2.5 fill-current" />
                {gt("Stop")}
              </Button>
            </div>
          ) : null}
        </div>

        <AssistantMessageFrame author={author} className="flex min-w-0 flex-col gap-2">
          {turn.replyToId ? (
            <EmbeddedQuoteCard
              replyToId={turn.replyToId}
              replyPreview={turn.replyPreview}
              quote={quote}
              userLabel={userLabel}
              botLabel={botLabel}
              canReveal={Boolean(quote || options.onRevealMessage)}
              onReveal={reveal}
            />
          ) : null}

          {turn.segments.map((segment, index) => {
            if (segment.kind === "work") {
              const attachLive = isStreaming && index === lastWorkIndex;
              return (
                <TurnProcessCard
                  key={segment.id + ":" + (options.activityMode ?? "")}
                  entries={segment.entries}
                  streamingMessage={attachLive ? turn.streamingMessage : undefined}
                  hasReplyContent={hasMessageSegments}
                  hideActivity={options.activityMode === "hidden"}
                  openAll={options.activityMode === "expanded"}
                  target={effectiveTarget}
                  onInspect={onInspect}
                  onOpenRelativeFile={handleRelativeFile}
                />
              );
            }
            return (
              <BotMessageSegmentView
                key={segment.message.id}
                segment={segment}
                primarySourceId={primary.sourceMessageId}
                environmentId={environmentId}
                effectiveTarget={effectiveTarget}
                onOpenRelativeFile={handleRelativeFile}
              />
            );
          })}

          {isStreaming &&
          lastWorkIndex < 0 &&
          (!hasMessageSegments ||
            (options.activityMode !== "hidden" &&
              Boolean(turn.streamingMessage?.thinking || turn.streamingMessage?.liveTool))) &&
          turn.streamingMessage ? (
            <RunningStatus
              message={turn.streamingMessage}
              hideActivity={options.activityMode === "hidden"}
            />
          ) : null}

          {renderTurnAttention?.(turn)}

          {turn.stopped ? (
            <span className="inline-flex w-fit items-center rounded-md bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">
              {gt("Stopped")}
            </span>
          ) : null}
        </AssistantMessageFrame>

        {!isStreaming ? (
          <MessageActionsBar
            text={copyableText}
            createdAt={null}
            timestampFormat={timestampFormat}
            author={author}
            showTimestamp={false}
            onReply={
              options.onReply && primary.sourceMessageId
                ? () => options.onReply?.(primary)
                : undefined
            }
            trailing={source ? <SourceSessionLink thread={source} /> : undefined}
          />
        ) : null}
      </div>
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
  renderTurnAttention,
  focusAnchorId,
  onQuoteSelection,
  onOpenFilesPanel,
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
  renderTurnAttention?: ((turn: OpenClawBotTurn) => ReactNode) | undefined;
  focusAnchorId?: string | null | undefined;
  onQuoteSelection?:
    | ((selectedText: string, sourceMessage?: BotTimelineMessage) => void)
    | undefined;
  onOpenFilesPanel?: (() => void) | undefined;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const visibility = useClientSettings((s) => s.toolCallVisibility);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  const root = useRef<HTMLDivElement>(null);
  const highlightTimer = useRef<number | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<{
    target: BotAttachmentTarget;
    path: string;
  } | null>(null);
  const [selectionQuote, setSelectionQuote] = useState<{
    text: string;
    top: number;
    left: number;
    message?: BotTimelineMessage | undefined;
  } | null>(null);

  const quotePool = options.quoteMessages ?? messages;
  const sources = new Map(
    quotePool.filter((row) => row.sourceMessageId).map((row) => [row.sourceMessageId!, row]),
  );
  const messagesById = new Map(messages.map((row) => [row.id, row]));
  const focused = useRef<string | null>(null);
  const focusedAnchor = useRef<string | null>(null);

  const flashHighlight = (id: string) => {
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    setHighlightedId(id);
    highlightTimer.current = window.setTimeout(() => {
      setHighlightedId((current) => (current === id ? null : current));
    }, 2200);
  };

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- cancel pending highlight timeout when the transcript unmounts
  useEffect(
    () => () => {
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    },
    [],
  );

  const hasSelectionQuote = selectionQuote !== null;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- dismiss the floating quote pill as soon as the browser selection collapses
  useEffect(() => {
    if (!hasSelectionQuote) return;
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionQuote(null);
      }
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [hasSelectionQuote]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- reveal a requested quote after its history page mounts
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

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- scroll to a requested find match or minimap anchor
  useLayoutEffect(() => {
    const anchor = focusAnchorId;
    if (!anchor) {
      focusedAnchor.current = null;
      return;
    }
    if (anchor === focusedAnchor.current) return;
    const row = root.current?.querySelector<HTMLElement>(
      '[data-bot-anchor="' + CSS.escape(anchor) + '"]',
    );
    if (row) {
      focusedAnchor.current = anchor;
      row.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [focusAnchorId]);

  const updateSelectionQuote = () => {
    if (!onQuoteSelection || !root.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionQuote(null);
      return;
    }
    const anchorNode = sel.anchorNode;
    const focusNode = sel.focusNode;
    if (
      !anchorNode ||
      !focusNode ||
      !root.current.contains(anchorNode) ||
      !root.current.contains(focusNode)
    ) {
      setSelectionQuote(null);
      return;
    }
    const selectedText = sel.toString().trim();
    if (!selectedText || selectedText.length > 8_000) {
      setSelectionQuote(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const rootRect = root.current.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelectionQuote(null);
      return;
    }
    const anchorElement = anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement;
    const rowEl = anchorElement?.closest<HTMLElement>("[data-bot-anchor]");
    const matchedMessage = rowEl?.dataset.botAnchor
      ? messagesById.get(rowEl.dataset.botAnchor)
      : undefined;
    setSelectionQuote({
      text: selectedText,
      top: Math.max(0, rect.top - rootRect.top - 36),
      left: Math.min(
        Math.max(8, rect.left - rootRect.left + rect.width / 2 - 42),
        Math.max(8, rootRect.width - 96),
      ),
      message: matchedMessage,
    });
  };

  const reveal = (id: string) => {
    const node = root.current?.querySelector<HTMLElement>(
      '[data-bot-source="' + CSS.escape(id) + '"]',
    );
    if (node) {
      onInspect?.();
      node.scrollIntoView({ block: "center", behavior: "smooth" });
      flashHighlight(id);
    } else {
      flashHighlight(id);
      options.onRevealMessage?.(id);
    }
  };

  const activeHighlight = highlightedId ?? focusAnchorId ?? options.focusMessageId ?? null;
  const items = openClawConversationTurns(
    timelineWithLiveReplies(messages, liveReplies, options.activeRunIds),
    visibility,
    resolve,
    options.activityMode,
  );
  const openRelativeFile = (target: BotAttachmentTarget, path: string) => {
    setPreviewFile({ target, path });
  };

  return (
    <div
      ref={root}
      data-openclaw-transcript
      onMouseUp={onQuoteSelection ? updateSelectionQuote : undefined}
      onKeyUp={onQuoteSelection ? updateSelectionQuote : undefined}
      className="relative grid min-w-0 gap-3.5"
    >
      {selectionQuote && onQuoteSelection ? (
        <div
          style={{ top: selectionQuote.top, left: selectionQuote.left }}
          className="absolute z-20"
        >
          <Button
            type="button"
            variant="glass"
            size="xs"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onQuoteSelection(selectionQuote.text, selectionQuote.message);
              window.getSelection()?.removeAllRanges();
              setSelectionQuote(null);
            }}
          >
            <QuoteIcon className="size-3" />
            {gt("Quote")}
          </Button>
        </div>
      ) : null}
      {items.map((item) => {
        if (item.kind === "divider") {
          const { message, view } = item;
          const createdAt = message.at > 0 ? new Date(message.at).toJSON() : null;
          return (
            <div key={message.id} data-bot-anchor={message.id} className="min-w-0">
              <TimelineSystemDivider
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
            </div>
          );
        }
        if (item.kind === "event") {
          return (
            <EventNotice
              key={item.message.id}
              view={item.view}
              message={item.message}
              environmentId={environmentId ?? attachmentTarget?.environmentId ?? null}
              attachmentTarget={item.message.attachmentTarget ?? attachmentTarget}
              timestampFormat={timestampFormat}
              hideSourceLinks={hideSourceLinks}
              onInspect={onInspect}
            />
          );
        }
        if (item.kind === "user") {
          return (
            <UserMessageRow
              key={item.message.id}
              view={item.view}
              message={item.message}
              environmentId={environmentId ?? null}
              attachmentTarget={item.message.attachmentTarget ?? attachmentTarget}
              timestampFormat={timestampFormat}
              botLabel={botLabel}
              hideSourceLinks={hideSourceLinks}
              options={options}
              quote={item.message.replyToId ? sources.get(item.message.replyToId) : undefined}
              highlighted={
                activeHighlight !== null &&
                (item.message.sourceMessageId === activeHighlight ||
                  item.message.id === activeHighlight)
              }
              reveal={reveal}
            />
          );
        }
        return (
          <BotTurnRow
            key={item.turn.id}
            turn={item.turn}
            environmentId={environmentId ?? attachmentTarget?.environmentId ?? null}
            attachmentTarget={attachmentTarget}
            timestampFormat={timestampFormat}
            botLabel={botLabel}
            onMention={onMention}
            onInspect={onInspect}
            hideSourceLinks={hideSourceLinks}
            options={options}
            quote={item.turn.replyToId ? sources.get(item.turn.replyToId) : undefined}
            highlightedId={activeHighlight}
            reveal={reveal}
            renderTurnAttention={renderTurnAttention}
            onOpenRelativeFile={openRelativeFile}
          />
        );
      })}
      {previewFile ? (
        <OpenClawSessionFilePreviewDialog
          target={previewFile.target}
          relativePath={previewFile.path}
          onOpenFilesPanel={onOpenFilesPanel}
          onClose={() => setPreviewFile(null)}
        />
      ) : null}
    </div>
  );
}

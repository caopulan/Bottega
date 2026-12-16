import type { ReactElement, ReactNode } from "react";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import {
  botMessageAuthorName,
  computeOpenClawInlineDiff,
  formatOpenClawDuration,
  groupBotContentParts,
  openClawConversationTurns,
  openClawRelativeFileLink,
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
  OpenClawMessageOrigin,
} from "@renaissancemind/contracts";
import { formatDuration } from "@renaissancemind/shared/orchestrationTiming";
import { parseThreadLinkHref } from "@renaissancemind/shared/threadLinks";
import { AsyncResult } from "effect/reactivity";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { createContext, use, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { tryOpenWebLink } from "../../../lib/openExternalUrl";
import { hasWideMarkdownBlock } from "../../../lib/wideMarkdownBlocks";
import { SelectableMarkdownText } from "../../../native/SelectableMarkdownText";
import { appAtomRegistry } from "../../../state/atom-registry";
import { resolveThreadLink } from "../../../state/entities";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import { CollapsibleUserMessageBody } from "../../threads/CollapsibleUserMessageBody";
import { CopyTextButton } from "../../threads/CopyTextButton";
import { ThreadContextDivider } from "../../threads/thread-context-divider";
import { ThreadDisclosureChevron } from "../../threads/thread-work-log";
import { useVisibleSecondClock } from "../../threads/use-visible-second-clock";
import { useChatMarkdownStyles, type MarkdownStyleSets } from "../../threads/useChatMarkdownStyles";
import { UserMessageBubble } from "../../threads/UserMessageBubble";
import { useMessageTimeFormatter } from "../../threads/useMessageTimeFormatter";
import { useOpenThreadLink } from "../../threads/useOpenThreadLink";
import {
  WorkLogBlock,
  WorkLogIconSlot,
  WorkLogLabel,
  WorkLogPressable,
  WorkLogRows,
} from "../../threads/work-log-layout";
import { BotSourceHeader } from "./BotSourceHeader";
import { BotHostIcon } from "../BotHostIcon";
import { useOpenClawNavigation } from "./controls";
import { OpenClawAgentAvatar } from "./OpenClawAgentAvatar";
import { OpenClawMediaGroup, OpenClawSessionFileModal } from "./OpenClawAttachment";
import type { BotTranscriptViewport } from "./useBotTranscriptViewport";
import { webhookLinkFooter } from "./webhookLinks";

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

const Viewport = createContext<BotTranscriptViewport | undefined>(undefined);

function EventMarkdown({
  markdown,
  styles,
  openLink,
}: {
  markdown: string;
  styles: MarkdownStyleSets;
  openLink: (href: string) => void;
}) {
  const { body, links } = webhookLinkFooter(markdown);
  return (
    <>
      {body ? (
        <SelectableMarkdownText
          markdown={body}
          preserveSoftBreaks
          textStyle={styles.assistant.nativeTextStyle}
          onLinkPress={openLink}
        />
      ) : null}
      {links.map((link) => (
        <Pressable
          key={link.offset}
          accessibilityRole="link"
          accessibilityLabel={link.label}
          onPress={() => openLink(link.href)}
          onLongPress={() => copyTextWithHaptic(link.href)}
          className="min-h-[44px] min-w-[44px] justify-center rounded-md active:bg-subtle-strong android:min-h-[48px]"
        >
          <AppText className="text-md-link underline">{link.label}</AppText>
        </Pressable>
      ))}
    </>
  );
}

function MessageContent({
  parts,
  role = "assistant",
  styles,
  onLinkPress,
  attachmentTarget,
}: {
  parts: Extract<OpenClawMessageView, { kind: "message" }>["parts"];
  role?: "user" | "assistant" | "event";
  onLinkPress?: (href: string) => void;
  attachmentTarget?: BotAttachmentTarget | undefined;
  styles: MarkdownStyleSets;
}) {
  const user = role === "user";
  const viewport = use(Viewport);
  return groupBotContentParts(parts).map((p) =>
    p.type === "text" ? (
      role === "event" && onLinkPress ? (
        <EventMarkdown key={p.key} markdown={p.text} styles={styles} openLink={onLinkPress} />
      ) : (
        <SelectableMarkdownText
          key={p.key}
          markdown={p.text}
          preserveSoftBreaks={role !== "assistant"}
          textStyle={(user ? styles.user : styles.assistant).nativeTextStyle}
          onLinkPress={onLinkPress}
        />
      )
    ) : (
      <OpenClawMediaGroup
        key={p.key}
        parts={p.parts}
        target={attachmentTarget}
        viewport={viewport}
      />
    ),
  );
}

function EmbeddedQuoteCard({
  replyToId,
  quote,
  fallbackPreview,
  botLabel,
  onRevealMessage,
  tone = "assistant",
}: {
  replyToId: string;
  quote?: BotTimelineMessage | undefined;
  fallbackPreview?: string | undefined;
  botLabel?: string | undefined;
  onRevealMessage?: ((id: string) => void) | undefined;
  tone?: "user" | "assistant";
}) {
  const gt = useGT();
  const viewport = use(Viewport);
  const userLabel = gt("You", { $context: "author of the user's own message" });
  const quoteAuthor = quote
    ? botMessageAuthorName(quote, userLabel, botLabel || "OpenClaw")
    : undefined;
  const preview = summarizeBotQuoteText(
    quote ?? { text: fallbackPreview ?? "" },
    gt("Earlier message"),
  );
  const interactive = Boolean(quote || onRevealMessage);

  return (
    <Pressable
      accessibilityRole={interactive ? "button" : "text"}
      accessibilityLabel={preview}
      disabled={!interactive}
      onPress={() => {
        if (quote && viewport) viewport.reveal(replyToId);
        else onRevealMessage?.(replyToId);
      }}
      className={cn(
        "gap-0.5 rounded-r-lg border-l-2 border-primary/50 px-2.5 py-1.5 active:opacity-75",
        tone === "user" ? "bg-background/35" : "bg-background/70",
      )}
    >
      {quoteAuthor ? (
        <AppText numberOfLines={1} className="font-t3-semibold text-xs text-foreground">
          {quoteAuthor}
        </AppText>
      ) : null}
      <AppText numberOfLines={2} className="text-xs text-foreground-muted">
        {preview}
      </AppText>
    </Pressable>
  );
}

function ToolSessionAction({
  sessionKey,
  target,
}: {
  sessionKey: string;
  target: BotAttachmentTarget;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(target.environmentId);
  return (
    <Pressable
      accessibilityRole="link"
      className="min-h-[44px] justify-center"
      onPress={() =>
        go({
          view: "chat",
          bindingId: target.bindingId,
          agentId: sessionKey.split(":")[1]!,
          sessionKey,
        })
      }
    >
      <AppText className="text-xs text-md-link">{gt("Open subagent session")}</AppText>
    </Pressable>
  );
}

function ActivityRow({
  message,
  view,
  text,
  styles,
  onInspect,
  target,
}: {
  message: BotTimelineMessage;
  target?: BotAttachmentTarget | undefined;
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  styles: MarkdownStyleSets;
  onInspect?: (() => void) | undefined;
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
  const viewport = use(Viewport);
  const [expanded, setExpanded] = useState(false);
  const color = styles.subtleIcon;
  return (
    <WorkLogBlock>
      <WorkLogPressable
        accessibilityLabel={[view.title, view.status].filter(Boolean).join(", ")}
        disabled={!details}
        accessibilityRole={details ? "button" : "text"}
        accessibilityState={details ? { expanded } : {}}
        onPress={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
      >
        <WorkLogIconSlot>
          <SymbolView
            name={
              view.activity === "reasoning"
                ? "brain"
                : view.failed
                  ? { ios: "exclamationmark.circle", android: "error" }
                  : "wrench.and.screwdriver"
            }
            tintColor={view.failed ? undefined : color}
            tintColorClassName={view.failed ? "accent-destructive" : undefined}
            size={14}
          />
        </WorkLogIconSlot>
        <WorkLogLabel tone="default">{view.title}</WorkLogLabel>
        {diffView && (diffView.added > 0 || diffView.removed > 0) ? (
          <View className="flex-row items-center gap-1">
            {diffView.added > 0 ? (
              <AppText className="font-mono text-xs text-success-foreground">
                +{diffView.added}
              </AppText>
            ) : null}
            {diffView.removed > 0 ? (
              <AppText className="font-mono text-xs text-adaptive-rose-600-400">
                -{diffView.removed}
              </AppText>
            ) : null}
          </View>
        ) : null}
        {view.status ? (
          <AppText
            className={cn(
              "text-xs",
              view.failed ? "font-t3-medium text-adaptive-rose-600-400" : "text-foreground-muted",
            )}
          >
            {view.status}
          </AppText>
        ) : null}
        {details ? (
          <ThreadDisclosureChevron
            expanded={expanded}
            collapsedDirection="right"
            size={12}
            tintColor={color}
          />
        ) : null}
      </WorkLogPressable>
      {expanded && details && (
        <View className="pb-2 pl-7 pt-1">
          {view.activity === "reasoning" ? (
            <ScrollView nestedScrollEnabled className="max-h-72">
              <SelectableMarkdownText
                markdown={displayedText}
                textStyle={styles.assistant.nativeTextStyle}
              />
            </ScrollView>
          ) : (
            <View className="gap-1.5">
              {view.command && (
                <AppText selectable className="rounded-md bg-subtle p-2 font-mono text-xs">
                  {view.command}
                </AppText>
              )}
              {view.filePath &&
                (file && target ? (
                  <OpenClawMediaGroup target={target} parts={[file]} viewport={viewport} />
                ) : (
                  <AppText selectable className="font-mono text-xs">
                    {view.filePath}
                  </AppText>
                ))}
              {diffView && diffView.lines.length > 0 ? (
                <ScrollView
                  nestedScrollEnabled
                  className="max-h-60 rounded-md border border-border bg-subtle/50 py-1"
                >
                  {diffView.lines.map((line) => (
                    <AppText
                      key={line.key}
                      selectable
                      className={cn(
                        "px-2 font-mono text-xs",
                        line.kind === "add" && "bg-success/15 text-success-foreground",
                        line.kind === "del" && "bg-destructive/15 text-adaptive-rose-600-400",
                        line.kind === "gap" && "text-center text-foreground-muted",
                        line.kind === "context" && "text-foreground-muted",
                      )}
                    >
                      {line.kind === "add"
                        ? `+ ${line.text}`
                        : line.kind === "del"
                          ? `- ${line.text}`
                          : line.kind === "gap"
                            ? line.text
                            : `  ${line.text}`}
                    </AppText>
                  ))}
                </ScrollView>
              ) : null}
              {view.childSessionKey && target && (
                <ToolSessionAction sessionKey={view.childSessionKey} target={target} />
              )}
              {view.exitCode !== undefined && (
                <AppText className="text-xs text-foreground-muted">
                  {gt("Exit code {code}", { code: view.exitCode })}
                </AppText>
              )}
              {resultText && (
                <ScrollView nestedScrollEnabled className="max-h-60 rounded-md bg-subtle/60 p-2">
                  <AppText selectable className="font-mono text-xs">
                    {resultText}
                  </AppText>
                </ScrollView>
              )}
              {full.available ? (
                <View className="flex-row items-center gap-2">
                  <Button
                    size="compact"
                    tone="secondary"
                    disabled={full.loading}
                    label={
                      full.loading
                        ? gt("Loading…")
                        : full.expanded
                          ? gt("Collapse full output")
                          : gt("Show full output")
                    }
                    onPress={() => void full.toggle()}
                  />
                  {full.failed ? (
                    <AppText className="text-xs text-destructive">
                      {gt("Full output is unavailable.")}
                    </AppText>
                  ) : null}
                </View>
              ) : null}
            </View>
          )}
        </View>
      )}
    </WorkLogBlock>
  );
}

function RunningStatus({
  message,
  hideActivity,
  styles,
}: {
  message: BotTimelineMessage;
  hideActivity: boolean;
  styles: MarkdownStyleSets;
}) {
  const gt = useGT();
  const now = useVisibleSecondClock(!message.text);
  const [observed] = useState(() => Date.now());
  const [choice, setChoice] = useState<boolean | null>(null);
  const start = message.startedAt ?? observed;
  const end = message.text ? message.thinkingEndedAt : now;
  const duration =
    end !== undefined ? (end - start < 1000 ? "0s" : formatDuration(end - start)) : null;
  const expanded = choice ?? !message.text;
  const thinking = hideActivity ? undefined : message.thinking;
  const label =
    (!hideActivity && message.liveTool) || (thinking ? gt("Reasoning") : gt("Working…"));
  const rowContent = (
    <>
      <WorkLogIconSlot>
        <SymbolView name="bolt.circle" size={14} tintColorClassName="accent-primary" />
      </WorkLogIconSlot>
      <WorkLogLabel tone="default">
        {label}
        {duration && " · " + duration}
      </WorkLogLabel>
    </>
  );
  if (!thinking) {
    return (
      <WorkLogBlock>
        <WorkLogPressable disabled accessibilityRole="text">
          {rowContent}
        </WorkLogPressable>
      </WorkLogBlock>
    );
  }
  return (
    <WorkLogBlock>
      <WorkLogPressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setChoice(!expanded)}
      >
        {rowContent}
        <ThreadDisclosureChevron
          expanded={expanded}
          collapsedDirection="right"
          size={12}
          tintColor={styles.subtleIcon}
        />
      </WorkLogPressable>
      {expanded && (
        <View className="pb-1 pl-7 pt-1">
          <AppText
            selectable
            numberOfLines={choice === true ? undefined : 4}
            className="border-l border-separator pl-2 text-xs text-foreground-muted"
          >
            {thinking}
          </AppText>
        </View>
      )}
    </WorkLogBlock>
  );
}

function TurnProcessCard({
  entries,
  liveMessage,
  hideActivity,
  openAll = false,
  styles,
  onInspect,
  target,
}: {
  entries: readonly OpenClawWorkEntry[];
  liveMessage?: BotTimelineMessage | undefined;
  hideActivity: boolean;
  openAll?: boolean | undefined;
  styles: MarkdownStyleSets;
  onInspect?: (() => void) | undefined;
  target?: BotAttachmentTarget | undefined;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const activelyWorking = Boolean(liveMessage && !liveMessage.text);
  const now = useVisibleSecondClock(activelyWorking);
  const [observed] = useState(() => Date.now());
  const [choice, setExpanded] = useState<boolean | null>(null);

  if (hideActivity) {
    return activelyWorking && liveMessage ? (
      <RunningStatus message={liveMessage} hideActivity styles={styles} />
    ) : null;
  }

  if (entries.length === 0) {
    return liveMessage ? (
      <RunningStatus message={liveMessage} hideActivity={false} styles={styles} />
    ) : null;
  }

  const failedCount = entries.filter((entry) => entry.view.failed).length;
  const failed = failedCount > 0;
  const liveTool = liveMessage?.liveTool;
  const liveThinking = liveMessage?.thinking;
  const hasLiveStep = Boolean(liveMessage && (liveTool || liveThinking || !liveMessage.text));
  const expanded = choice ?? openAll;

  if (entries.length === 1 && !hasLiveStep) {
    const single = entries[0]!;
    return (
      <ActivityRow
        message={single.message}
        target={single.message.attachmentTarget ?? target}
        view={single.view}
        text={single.message.text}
        styles={styles}
        onInspect={onInspect}
      />
    );
  }

  const firstAt = entries[0]?.message.at || liveMessage?.startedAt || 0;
  const start =
    liveMessage?.startedAt && firstAt > 0
      ? Math.min(firstAt, liveMessage.startedAt)
      : firstAt || liveMessage?.startedAt || observed;
  const lastAt = entries.at(-1)?.message.at ?? start;
  const end = activelyWorking ? now : Math.max(lastAt, liveMessage?.thinkingEndedAt ?? 0);
  const elapsed = end > start ? end - start : 0;
  const failedLabel = failedCount > 0 ? gt("{count} failed", { count: failedCount }) : null;
  const durationLabel = elapsed >= 1000 ? formatDuration(elapsed) : null;
  const liveLabel = activelyWorking
    ? liveTool || (liveThinking ? gt("Reasoning") : gt("Working…"))
    : null;
  const runActivityLabel = summarizeOpenClawWorkEntries(entries, resolve);
  const title = [!expanded ? liveLabel : null, runActivityLabel, failedLabel, durationLabel]
    .filter(Boolean)
    .join(" · ");

  return (
    <WorkLogBlock>
      <WorkLogPressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        onPress={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
      >
        <WorkLogIconSlot>
          <SymbolView
            name="bolt.circle"
            size={14}
            tintColor={activelyWorking || failed ? undefined : styles.subtleIcon}
            tintColorClassName={
              activelyWorking ? "accent-primary" : failed ? "accent-destructive" : undefined
            }
          />
        </WorkLogIconSlot>
        <WorkLogLabel tone="default">
          {!expanded && liveLabel ? `${liveLabel} · ${runActivityLabel}` : runActivityLabel}
        </WorkLogLabel>
        {failedLabel ? (
          <AppText className="font-t3-medium text-xs text-adaptive-rose-600-400">
            {failedLabel}
          </AppText>
        ) : null}
        {durationLabel ? (
          <AppText className="text-xs tabular-nums text-foreground-muted">{durationLabel}</AppText>
        ) : null}
        <ThreadDisclosureChevron
          expanded={expanded}
          collapsedDirection="right"
          size={12}
          tintColor={styles.subtleIcon}
        />
      </WorkLogPressable>
      {!expanded && activelyWorking && liveThinking ? (
        <View className="pb-1 pl-7 pr-1">
          <AppText
            selectable
            numberOfLines={4}
            className="border-l border-separator pl-2 text-xs text-foreground-muted"
          >
            {liveThinking}
          </AppText>
        </View>
      ) : null}
      {expanded && (
        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator
          className="ml-3 max-h-64 border-l border-separator/70 pl-2 pt-0.5"
        >
          <WorkLogRows>
            {entries.map(({ message, view }) => (
              <ActivityRow
                key={message.id}
                message={message}
                target={message.attachmentTarget ?? target}
                view={view}
                text={message.text}
                styles={styles}
                onInspect={onInspect}
              />
            ))}
            {hasLiveStep && liveMessage ? (
              <RunningStatus message={liveMessage} hideActivity={false} styles={styles} />
            ) : null}
          </WorkLogRows>
        </ScrollView>
      )}
    </WorkLogBlock>
  );
}

const eventIcons = {
  webhook: "envelope.badge",
  session: "bubble.left.and.bubble.right",
  mcp: "terminal",
  "worker-result": "terminal",
  subagent: "person.2",
  schedule: "calendar.badge.clock",
  heartbeat: "bolt.circle",
  goal: "target",
  execution: "wrench.and.screwdriver",
  system: "info.circle",
} as const;

type SourceThread = Extract<OpenClawMessageOrigin, { kind: "t3-session" }>["thread"];

function SourceSessionAction({
  thread,
  onOpen,
}: {
  thread: SourceThread;
  onOpen: (thread: SourceThread) => void;
}) {
  const gt = useGT();
  return thread.title ? (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={gt("Open source session")}
      className="min-h-[44px] flex-row items-center justify-start gap-1"
      onPress={() => onOpen(thread)}
    >
      <AppText className="font-t3-medium text-xs text-md-link">{gt("Open source session")}</AppText>
      <SymbolView name="arrow.up.right" size={10} tintColorClassName="accent-primary" />
    </Pressable>
  ) : null;
}

function EventNotice({
  environmentId,
  openLink,
  openSource,
  view,
  text,
  time,
  styles,
  hideSourceLinks,
  onInspect,
  attachmentTarget,
}: {
  attachmentTarget?: BotAttachmentTarget | undefined;
  environmentId: EnvironmentId;
  view: Extract<OpenClawMessageView, { kind: "event" }>;
  openLink: (href: string) => void;
  openSource: (thread: SourceThread) => void;
  text: string;
  time: string;
  styles: MarkdownStyleSets;
  hideSourceLinks: boolean;
  onInspect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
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
  const showSummary = Boolean(view.summary) && (!expanded || view.keepSummaryOpen);
  const expandable = view.parts.length > 0;
  const header = (
    <View className="min-h-[44px] min-w-0 flex-row items-center gap-2.5 px-3 py-2 android:min-h-[48px]">
      {!source && (
        <View className="size-8 shrink-0 items-center justify-center rounded-md bg-update">
          <SymbolView
            name={eventIcons[view.event]}
            size={15}
            tintColorClassName="accent-update-foreground"
          />
        </View>
      )}
      <View className="min-w-0 flex-1 gap-0.5">
        {showType && (
          <AppText
            numberOfLines={expanded ? undefined : 1}
            className="min-w-0 text-xs text-foreground-muted"
          >
            {view.label}
            {!source && view.sender && " · "}
            {!source && view.sender}
          </AppText>
        )}
        {showSummary ? (
          <AppText
            numberOfLines={expanded ? undefined : source ? 3 : 1}
            className="min-w-0 font-t3-medium text-sm"
          >
            {view.summary}
          </AppText>
        ) : null}
      </View>
      <View className="shrink-0 flex-row items-center gap-1.5">
        {view.status && (
          <AppText
            className={cn(
              "font-t3-medium text-xs text-foreground-muted",
              view.status.tone === "success" && "text-success-foreground",
              view.status.tone === "warning" && "text-warning-foreground",
              view.status.tone === "danger" && "text-destructive",
            )}
          >
            {view.status.label}
          </AppText>
        )}
        {!expanded && view.mediaCount > 0 ? (
          <View className="flex-row items-center">
            <SymbolView name="paperclip" size={12} tintColor={styles.subtleIcon} />
            {view.mediaCount > 1 ? (
              <AppText className="text-xs text-foreground-muted">{view.mediaCount}</AppText>
            ) : null}
          </View>
        ) : null}
        {time ? (
          <AppText className="text-xs tabular-nums text-foreground-muted">{time}</AppText>
        ) : null}
        {expandable ? (
          <ThreadDisclosureChevron
            expanded={expanded}
            collapsedDirection="down"
            size={12}
            tintColor={styles.subtleIcon}
          />
        ) : null}
      </View>
    </View>
  );
  return (
    <View className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-subtle">
      {source && (
        <BotSourceHeader
          thread={source}
          viaEnvironmentId={environmentId}
          hideLink={hideSourceLinks}
          onOpen={openSource}
        />
      )}
      {expandable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibleName}
          accessibilityState={{ expanded }}
          accessibilityHint={
            expanded ? gt("Double tap to hide the message.") : gt("Double tap to show the message.")
          }
          className="active:bg-subtle-strong"
          onPress={() => {
            onInspect?.();
            void Haptics.selectionAsync();
            setExpanded((value) => !value);
          }}
        >
          {header}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={accessibleName}>
          {header}
        </View>
      )}
      {expanded && (
        <View className="min-w-0 gap-2 border-t border-separator px-3 pt-3 pb-2">
          <MessageContent
            parts={view.parts}
            role="event"
            styles={styles}
            onLinkPress={openLink}
            attachmentTarget={attachmentTarget}
          />
          {text ? (
            <View className="flex-row items-center justify-end">
              <CopyTextButton
                accessibilityLabel={gt("Copy message")}
                text={text}
                tintColor={styles.subtleIcon}
                buttonSize={44}
              />
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function MessageActionRow({
  text,
  time,
  author,
  styles,
  onReply,
}: {
  text: string;
  time?: string | undefined;
  author: string;
  styles: MarkdownStyleSets;
  onReply?: (() => void) | undefined;
}) {
  const gt = useGT();
  if (!time && !text && !onReply) return null;
  return (
    <View className="flex-row items-center gap-1">
      {time ? (
        <AppText className="mr-1 text-xs tabular-nums text-foreground-muted">{time}</AppText>
      ) : null}
      {text ? (
        <CopyTextButton
          accessibilityLabel={gt("Copy message")}
          text={text}
          tintColor={styles.subtleIcon}
          buttonSize={36}
        />
      ) : null}
      {onReply ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Reply to {name}", { name: author })}
          hitSlop={6}
          onPress={onReply}
          className="min-h-[36px] min-w-[36px] items-center justify-center rounded-md active:bg-subtle-strong"
        >
          <SymbolView name="arrow.uturn.backward" size={14} tintColor={styles.subtleIcon} />
        </Pressable>
      ) : null}
    </View>
  );
}

function withLongPressActions(
  body: ReactElement,
  enabled: boolean,
  text: string,
  replyTitle: string,
  copyTitle: string,
  onReply?: (() => void) | undefined,
  quoteTitle?: string | undefined,
  onQuote?: (() => void) | undefined,
) {
  if (!enabled || (!onReply && !text && !onQuote)) return body;
  return (
    <Menu
      shouldOpenOnLongPress
      accessible={false}
      actions={[
        ...(onReply ? [{ id: "reply", title: replyTitle, image: "arrow.uturn.backward" }] : []),
        ...(onQuote && quoteTitle
          ? [{ id: "quote", title: quoteTitle, image: "text.bubble" }]
          : []),
        ...(text ? [{ id: "copy", title: copyTitle, image: "doc.on.doc" }] : []),
      ]}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "reply") onReply?.();
        if (nativeEvent.event === "quote") onQuote?.();
        if (nativeEvent.event === "copy") copyTextWithHaptic(text);
      }}
    >
      {body}
    </Menu>
  );
}

function UserMessageRow({
  view,
  message,
  time,
  styles,
  botLabel,
  attachmentTarget,
  openLink,
  openSource,
  hideSourceLinks,
  options,
  quote,
  highlighted,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: BotTimelineMessage;
  attachmentTarget?: BotAttachmentTarget | undefined;
  time: string;
  styles: MarkdownStyleSets;
  botLabel?: string | undefined;
  openLink: (href: string) => void;
  openSource: (thread: SourceThread) => void;
  hideSourceLinks: boolean;
  options: BotTranscriptOptions;
  quote?: BotTimelineMessage | undefined;
  highlighted: boolean;
}) {
  const gt = useGT();
  const viewport = use(Viewport);
  const [expanded, setExpanded] = useState(false);
  const userLabel = gt("You", { $context: "author of the user's own message" });
  const author = botMessageAuthorName(message, userLabel, botLabel || "OpenClaw");
  const source =
    message.origin?.kind === "t3-session" && !hideSourceLinks ? message.origin.thread : null;
  const delivery = message.delivery;
  const canReply = Boolean(
    !delivery && !message.streaming && options.onReply && message.sourceMessageId,
  );
  const register = (node: ComponentRef<typeof View> | null) => {
    if (!node || !viewport) return;
    viewport.message(message.id, node);
    if (message.sourceMessageId) viewport.message(message.sourceMessageId, node);
  };

  return withLongPressActions(
    <View
      ref={register}
      collapsable={false}
      className={cn("items-end gap-0.5", highlighted && "rounded-2xl bg-primary/10 p-1")}
    >
      {message.senderLabel ? (
        <AppText className="px-1 text-xs text-foreground-muted">{author}</AppText>
      ) : null}
      <UserMessageBubble
        color={styles.userBubble}
        width={
          view.parts.some((part) => part.type !== "text") || hasWideMarkdownBlock(message.text)
            ? "85%"
            : undefined
        }
      >
        <View className="gap-2 px-3.5 py-2.5">
          {message.replyToId ? (
            <EmbeddedQuoteCard
              replyToId={message.replyToId}
              quote={quote}
              fallbackPreview={message.replyPreview}
              botLabel={botLabel}
              onRevealMessage={options.onRevealMessage}
              tone="user"
            />
          ) : null}
          <CollapsibleUserMessageBody
            collapsible
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
            bubbleColor={styles.userBubble}
          >
            <MessageContent
              parts={view.parts}
              role="user"
              styles={styles}
              onLinkPress={openLink}
              attachmentTarget={attachmentTarget}
            />
          </CollapsibleUserMessageBody>
        </View>
      </UserMessageBubble>
      {source ? <SourceSessionAction thread={source} onOpen={openSource} /> : null}
      {delivery?.status === "failed" ? (
        <View className="flex-row flex-wrap items-center justify-end gap-1.5 pt-0.5">
          <AppText numberOfLines={2} className="max-w-64 text-xs text-danger-foreground">
            {delivery.error || gt("Failed")}
          </AppText>
          {options.onRetryMessage ? (
            <Button
              size="compact"
              tone="secondary"
              label={gt("Retry")}
              onPress={() => options.onRetryMessage?.(delivery.requestId)}
            />
          ) : null}
          {options.onDismissMessage ? (
            <Button
              size="compact"
              tone="text"
              label={gt("Dismiss")}
              onPress={() => options.onDismissMessage?.(delivery.requestId)}
            />
          ) : null}
        </View>
      ) : !message.streaming ? (
        <MessageActionRow
          text={message.text}
          time={time}
          author={author}
          styles={styles}
          onReply={canReply ? () => options.onReply?.(message) : undefined}
        />
      ) : null}
    </View>,
    !message.streaming && !delivery,
    message.text,
    gt("Reply"),
    gt("Copy message"),
    canReply ? () => options.onReply?.(message) : undefined,
  );
}

function BotMessageSegmentRow({
  segment,
  styles,
  openLink,
  attachmentTarget,
}: {
  segment: Extract<OpenClawBotTurn["segments"][number], { kind: "message" }>;
  styles: MarkdownStyleSets;
  openLink: (href: string) => void;
  attachmentTarget?: BotAttachmentTarget | undefined;
}) {
  const gt = useGT();
  const target = segment.message.attachmentTarget ?? attachmentTarget;
  const full = useOnDemandFullMessage(target, segment.message);
  return (
    <View className="min-w-0 gap-2">
      {full.fullText ? (
        <SelectableMarkdownText
          markdown={full.fullText}
          textStyle={styles.assistant.nativeTextStyle}
          onLinkPress={openLink}
        />
      ) : (
        <MessageContent
          parts={segment.view.parts}
          role="assistant"
          styles={styles}
          onLinkPress={openLink}
          attachmentTarget={target}
        />
      )}
      {full.available ? (
        <View className="flex-row items-center gap-2">
          <Button
            size="compact"
            tone="secondary"
            disabled={full.loading}
            label={
              full.loading
                ? gt("Loading…")
                : full.expanded
                  ? gt("Collapse full message")
                  : gt("Show full message")
            }
            onPress={() => void full.toggle()}
          />
          {full.failed ? (
            <AppText className="text-xs text-destructive">
              {gt("Full message is unavailable.")}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function BotTurnRow({
  turn,
  time,
  styles,
  botLabel,
  attachmentTarget,
  onMention,
  onInspect,
  openLink,
  openSource,
  hideSourceLinks,
  options,
  quote,
  highlighted,
  renderTurnAttention,
  onQuoteMessage,
}: {
  turn: OpenClawBotTurn;
  time: string;
  styles: MarkdownStyleSets;
  botLabel?: string | undefined;
  attachmentTarget?: BotAttachmentTarget | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  onInspect?: (() => void) | undefined;
  openLink: (href: string) => void;
  openSource: (thread: SourceThread) => void;
  hideSourceLinks: boolean;
  options: BotTranscriptOptions;
  quote?: BotTimelineMessage | undefined;
  highlighted: boolean;
  renderTurnAttention?: ((turn: OpenClawBotTurn) => ReactNode) | undefined;
  onQuoteMessage?: ((quoteText: string, message?: BotTimelineMessage) => void) | undefined;
}) {
  const gt = useGT();
  const viewport = use(Viewport);
  const primary = turn.primaryMessage;
  const author = turn.senderLabel || botLabel || "OpenClaw";
  const participant = turn.participantId;
  const mention = participant && onMention ? () => onMention(participant) : undefined;
  const avatar = participant ? options.participantAvatars?.get(participant) : options.botAvatar;
  const face = (
    <OpenClawAgentAvatar
      avatar={avatar}
      name={author}
      identity={
        turn.authorAgentId ||
        primary.attachmentTarget?.agentId ||
        attachmentTarget?.agentId ||
        author
      }
      size={26}
    />
  );
  const faceButton = mention ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt("Mention {name}", { name: author })}
      hitSlop={10}
      onPress={mention}
      onLongPress={mention}
    >
      {face}
    </Pressable>
  ) : (
    face
  );

  const liveMessage = turn.streamingMessage;
  const isStreaming = Boolean(liveMessage);
  const hideActivity = options.activityMode === "hidden";
  const openAll = options.activityMode === "expanded";
  const lastWorkIndex = turn.segments.findLastIndex((segment) => segment.kind === "work");
  const hasMessageSegments = turn.segments.some((segment) => segment.kind === "message");

  const copyableText = turn.segments
    .flatMap((segment) =>
      segment.kind === "message" && segment.message.text.trim()
        ? [segment.message.text.trim()]
        : [],
    )
    .join("\n\n");
  const source =
    primary.origin?.kind === "t3-session" && !hideSourceLinks ? primary.origin.thread : null;
  const canReply = Boolean(!isStreaming && options.onReply && primary.sourceMessageId);
  const canStop = Boolean(isStreaming && turn.canStop && participant && options.onStopMember);

  const register = (node: ComponentRef<typeof View> | null) => {
    if (!node || !viewport) return;
    viewport.message(primary.id, node);
    for (const seg of turn.segments) {
      if (seg.kind === "message") viewport.message(seg.message.id, node);
    }
    for (const id of turn.sourceMessageIds) {
      viewport.message(id, node);
    }
  };

  return withLongPressActions(
    <View ref={register} collapsable={false} className="min-w-0 gap-1.5">
      <View className="flex-row items-center gap-2">
        {faceButton}
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          <AppText numberOfLines={1} className="shrink font-t3-semibold text-xs text-foreground">
            {author}
          </AppText>
          {turn.remoteEnvironmentId && <BotHostIcon env={turn.remoteEnvironmentId} />}
          {time ? (
            <AppText className="text-xs tabular-nums text-foreground-muted">{time}</AppText>
          ) : null}
          {!isStreaming && turn.durationMs ? (
            <AppText className="text-xs tabular-nums text-foreground-muted">
              · {formatOpenClawDuration(turn.durationMs)}
            </AppText>
          ) : null}
          {turn.subagentCount > 0 ? (
            <View className="flex-row items-center gap-1 rounded-md bg-subtle px-1.5 py-0.5">
              <SymbolView
                name="arrow.triangle.branch"
                size={10}
                tintColorClassName="accent-foreground-muted"
              />
              <AppText className="text-xs text-foreground-muted">
                {gt("{count, plural, one {{count} subagent} other {{count} subagents}}", {
                  count: turn.subagentCount,
                })}
              </AppText>
            </View>
          ) : null}
        </View>
        {canStop && participant ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Stop {name}", { name: author })}
            hitSlop={8}
            onPress={() => options.onStopMember?.(participant)}
            className="min-h-[32px] flex-row items-center gap-1 rounded-full border border-border bg-subtle px-2.5 py-1 active:bg-subtle-strong"
          >
            <SymbolView name="stop.fill" size={9} tintColorClassName="accent-destructive" />
            <AppText className="font-t3-medium text-xs text-foreground">{gt("Stop")}</AppText>
          </Pressable>
        ) : null}
      </View>

      <View className={cn("ml-8 min-w-0 gap-2", highlighted && "rounded-xl bg-primary/10")}>
        {turn.replyToId ? (
          <EmbeddedQuoteCard
            replyToId={turn.replyToId}
            quote={quote}
            fallbackPreview={turn.replyPreview}
            botLabel={botLabel}
            onRevealMessage={options.onRevealMessage}
            tone="assistant"
          />
        ) : null}

        {turn.segments.map((segment, index) => {
          if (segment.kind === "work") {
            const attachLive = isStreaming && index === lastWorkIndex;
            return (
              <TurnProcessCard
                key={`${segment.id}:${options.activityMode ?? ""}`}
                entries={segment.entries}
                liveMessage={attachLive ? liveMessage : undefined}
                hideActivity={hideActivity}
                openAll={openAll}
                styles={styles}
                onInspect={onInspect}
                target={primary.attachmentTarget ?? attachmentTarget}
              />
            );
          }
          return (
            <BotMessageSegmentRow
              key={segment.message.id}
              segment={segment}
              styles={styles}
              openLink={openLink}
              attachmentTarget={attachmentTarget}
            />
          );
        })}

        {isStreaming &&
        lastWorkIndex < 0 &&
        (!hasMessageSegments ||
          (!hideActivity && Boolean(liveMessage?.thinking || liveMessage?.liveTool))) &&
        liveMessage ? (
          <RunningStatus message={liveMessage} hideActivity={hideActivity} styles={styles} />
        ) : null}

        {renderTurnAttention ? renderTurnAttention(turn) : null}

        {source ? <SourceSessionAction thread={source} onOpen={openSource} /> : null}
        {turn.stopped ? (
          <AppText className="text-xs text-foreground-muted">{gt("Stopped")}</AppText>
        ) : null}
        {!isStreaming ? (
          <MessageActionRow
            text={copyableText}
            author={author}
            styles={styles}
            onReply={canReply ? () => options.onReply?.(primary) : undefined}
          />
        ) : null}
      </View>
    </View>,
    !isStreaming,
    copyableText,
    gt("Reply"),
    gt("Copy message"),
    canReply ? () => options.onReply?.(primary) : undefined,
    gt("Quote"),
    onQuoteMessage && copyableText ? () => onQuoteMessage(copyableText, primary) : undefined,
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
  viewport,
  renderTurnAttention,
  focusAnchorId,
  onQuoteMessage,
  ...options
}: BotTranscriptOptions & {
  viewport?: BotTranscriptViewport | undefined;
  environmentId: EnvironmentId;
  messages: readonly BotTimelineMessage[];
  attachmentTarget?: BotAttachmentTarget | undefined;
  liveReplies?: typeof OpenClawChat.Type.liveReplies | undefined;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  hideSourceLinks?: boolean | undefined;
  onInspect?: (() => void) | undefined;
  renderTurnAttention?: ((turn: OpenClawBotTurn) => ReactNode) | undefined;
  focusAnchorId?: string | null | undefined;
  onQuoteMessage?: ((quoteText: string, message?: BotTimelineMessage) => void) | undefined;
}) {
  const [previewRelativePath, setPreviewRelativePath] = useState<string | null>(null);
  const openThread = useOpenThreadLink(environmentId);
  const openSource = (thread: SourceThread) =>
    openThread(scopeThreadRef(thread.environmentId, thread.threadId), thread.title);
  const openLink = (href: string) => {
    const link = parseThreadLinkHref(href);
    if (link) {
      const target = resolveThreadLink((atom) => appAtomRegistry.get(atom), link, environmentId);
      openThread(target ?? scopeThreadRef(link.environmentId ?? environmentId, link.threadId));
      return;
    }
    const relFile = attachmentTarget ? openClawRelativeFileLink(href) : null;
    if (relFile && attachmentTarget) {
      setPreviewRelativePath(relFile.name);
      return;
    }
    void tryOpenWebLink(href, "markdown-link");
  };
  const resolve = useMessages();
  const prefs = useAtomValue(mobilePreferencesAtom);
  const visibility = AsyncResult.isSuccess(prefs)
    ? (prefs.value.toolCallVisibility ?? "showAll")
    : "showAll";
  const styles = useChatMarkdownStyles();
  const formatTime = useMessageTimeFormatter();
  const color = styles.subtleIcon;
  const focused = useRef<string | null>(null);
  const focusedAnchor = useRef<string | null>(null);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- scroll the native host to the quote when its earlier page has mounted
  useLayoutEffect(() => {
    const id = options.focusMessageId;
    if (!id) {
      focused.current = null;
      return;
    }
    if (
      viewport &&
      id !== focused.current &&
      messages.some((message) => message.sourceMessageId === id)
    ) {
      const frame = requestAnimationFrame(() => {
        focused.current = id;
        viewport.reveal(id);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [options.focusMessageId, messages, viewport]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- scroll the native host to an active search match anchor
  useLayoutEffect(() => {
    if (!focusAnchorId) {
      focusedAnchor.current = null;
      return;
    }
    if (viewport && focusAnchorId !== focusedAnchor.current) {
      const frame = requestAnimationFrame(() => {
        focusedAnchor.current = focusAnchorId;
        viewport.reveal(focusAnchorId);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [focusAnchorId, viewport]);

  const quotePool = options.quoteMessages ?? messages;
  const sources = new Map(
    quotePool.filter((row) => row.sourceMessageId).map((row) => [row.sourceMessageId!, row]),
  );
  const items = openClawConversationTurns(
    timelineWithLiveReplies(messages, liveReplies, options.activeRunIds),
    visibility,
    resolve,
    options.activityMode,
  );

  return (
    <Viewport value={viewport}>
      {items.map((item) => {
        if (item.kind === "divider") {
          const { message, view } = item;
          const time = message.at > 0 ? formatTime(new Date(message.at).toJSON() ?? "") : "";
          return (
            <ThreadContextDivider
              key={message.id}
              label={view.title}
              iconColor={color}
              failed={view.failed}
            >
              {view.detail ? (
                <AppText selectable className="shrink text-xs text-foreground-muted">
                  {view.detail}
                </AppText>
              ) : null}
              {time ? <AppText className="text-xs text-foreground-muted">{time}</AppText> : null}
            </ThreadContextDivider>
          );
        }
        if (item.kind === "event") {
          const { message, view } = item;
          const time = message.at > 0 ? formatTime(new Date(message.at).toJSON() ?? "") : "";
          return (
            <EventNotice
              key={message.id}
              view={view}
              environmentId={environmentId}
              attachmentTarget={message.attachmentTarget ?? attachmentTarget}
              text={message.text}
              time={time}
              styles={styles}
              openLink={openLink}
              openSource={openSource}
              hideSourceLinks={hideSourceLinks}
              onInspect={onInspect}
            />
          );
        }
        if (item.kind === "user") {
          const { message, view } = item;
          const time = message.at > 0 ? formatTime(new Date(message.at).toJSON() ?? "") : "";
          return (
            <UserMessageRow
              key={message.id}
              view={view}
              message={message}
              attachmentTarget={message.attachmentTarget ?? attachmentTarget}
              time={time}
              styles={styles}
              botLabel={botLabel}
              options={options}
              quote={message.replyToId ? sources.get(message.replyToId) : undefined}
              highlighted={
                (options.focusMessageId != null &&
                  message.sourceMessageId === options.focusMessageId) ||
                (focusAnchorId != null && message.id === focusAnchorId)
              }
              openLink={openLink}
              openSource={openSource}
              hideSourceLinks={hideSourceLinks}
            />
          );
        }
        const { turn } = item;
        const time =
          !turn.streamingMessage && turn.primaryMessage.at > 0
            ? formatTime(new Date(turn.primaryMessage.at).toJSON() ?? "")
            : "";
        return (
          <BotTurnRow
            key={turn.id}
            turn={turn}
            time={time}
            styles={styles}
            botLabel={botLabel}
            attachmentTarget={attachmentTarget}
            options={options}
            quote={turn.replyToId ? sources.get(turn.replyToId) : undefined}
            highlighted={
              (options.focusMessageId != null &&
                turn.sourceMessageIds.includes(options.focusMessageId)) ||
              (focusAnchorId != null &&
                (turn.primaryMessage.id === focusAnchorId ||
                  turn.segments.some(
                    (s) => s.kind === "message" && s.message.id === focusAnchorId,
                  )))
            }
            onMention={onMention}
            onInspect={onInspect}
            openLink={openLink}
            openSource={openSource}
            hideSourceLinks={hideSourceLinks}
            renderTurnAttention={renderTurnAttention}
            onQuoteMessage={onQuoteMessage}
          />
        );
      })}
      {attachmentTarget ? (
        <OpenClawSessionFileModal
          target={attachmentTarget}
          relativePath={previewRelativePath}
          onClose={() => setPreviewRelativePath(null)}
        />
      ) : null}
    </Viewport>
  );
}

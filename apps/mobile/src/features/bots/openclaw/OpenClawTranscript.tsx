import type { ReactElement } from "react";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import {
  groupBotContentParts,
  openClawTimelineBlocks,
  openClawToolFile,
  type BotTranscriptOptions,
  timelineWithLiveReplies,
  type BotAttachmentTarget,
  type OpenClawTimelineBlock,
  type OpenClawMessageView,
  type BotTimelineMessage,
} from "@renaissancemind/client-runtime/openClawTranscript";
import type {
  EnvironmentId,
  OpenClawChat,
  OpenClawMessageOrigin,
} from "@renaissancemind/contracts";
import { parseThreadLinkHref } from "@renaissancemind/shared/threadLinks";
import { AsyncResult } from "effect/reactivity";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { createContext, use, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { tryOpenWebLink } from "../../../lib/openExternalUrl";
import { appAtomRegistry } from "../../../state/atom-registry";
import { resolveThreadLink } from "../../../state/entities";
import { useOpenThreadLink } from "../../threads/useOpenThreadLink";
import { webhookLinkFooter } from "./webhookLinks";
import { SelectableMarkdownText } from "../../../native/SelectableMarkdownText";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { CollapsibleUserMessageBody } from "../../threads/CollapsibleUserMessageBody";
import { CopyTextButton } from "../../threads/CopyTextButton";
import { ThreadContextDivider } from "../../threads/thread-context-divider";
import { ThreadDisclosureChevron } from "../../threads/thread-work-log";
import { useChatMarkdownStyles, type MarkdownStyleSets } from "../../threads/useChatMarkdownStyles";
import { UserMessageBubble } from "../../threads/UserMessageBubble";
import { useMessageTimeFormatter } from "../../threads/useMessageTimeFormatter";
import {
  WorkLogBlock,
  WorkLogPressable,
  WorkLogIconSlot,
  WorkLogLabel,
} from "../../threads/work-log-layout";

import { OpenClawMediaGroup } from "./OpenClawAttachment";
import { useOpenClawNavigation } from "./controls";
import { OpenClawAgentAvatar } from "./OpenClawAgentAvatar";
import { BotSourceHeader } from "./BotSourceHeader";
import { useEnvironmentPresentation } from "../../../state/presentation";
import { useVisibleSecondClock } from "../../threads/use-visible-second-clock";
import { formatDuration } from "@renaissancemind/shared/orchestrationTiming";
import type { BotTranscriptViewport } from "./useBotTranscriptViewport";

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

function MessageMeta({
  text,
  time,
  styles,
}: {
  text: string;
  time: string;
  styles: MarkdownStyleSets;
}) {
  const gt = useGT();
  return (
    <View className="mt-1 flex-row items-center gap-1">
      {time ? <AppText className="text-xs text-foreground-muted">{time}</AppText> : null}
      {text ? (
        <CopyTextButton
          accessibilityLabel={gt("Copy message")}
          text={text}
          tintColor={styles.subtleIcon}
          buttonSize={44}
        />
      ) : null}
    </View>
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
  view,
  text,
  styles,
  onInspect,
  openAll = false,
  target,
}: {
  openAll?: boolean | undefined;
  target?: BotAttachmentTarget | undefined;
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  styles: MarkdownStyleSets;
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
  const viewport = use(Viewport);
  const [choice, setExpanded] = useState<boolean | null>(null);
  const expanded = choice ?? (view.failed || openAll);
  const color = styles.subtleIcon;
  return (
    <WorkLogBlock>
      <WorkLogPressable
        rowSizing={{ estimatedRowHeight: 44 }}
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
            name={view.activity === "reasoning" ? "brain" : "wrench.and.screwdriver"}
            tintColor={color}
            size={16}
          />
        </WorkLogIconSlot>
        <WorkLogLabel tone={view.failed ? "danger" : "default"}>{view.title}</WorkLogLabel>
        {view.status ? (
          <AppText className="text-xs text-foreground-muted">{view.status}</AppText>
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
            <SelectableMarkdownText markdown={text} textStyle={styles.assistant.nativeTextStyle} />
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
              {view.childSessionKey && target && (
                <ToolSessionAction sessionKey={view.childSessionKey} target={target} />
              )}
              {view.exitCode !== undefined && (
                <AppText className="text-xs text-foreground-muted">
                  {gt("Exit code {code}", { code: view.exitCode })}
                </AppText>
              )}
              {resultText && (
                <AppText selectable className="font-mono text-xs">
                  {resultText}
                </AppText>
              )}
            </View>
          )}
        </View>
      )}
    </WorkLogBlock>
  );
}

function ActivityGroup({
  entries,
  styles,
  onInspect,
  openAll = false,
  target,
}: {
  openAll?: boolean | undefined;
  target?: BotAttachmentTarget | undefined;
  entries: Extract<OpenClawTimelineBlock, { kind: "work-group" }>["entries"];
  styles: MarkdownStyleSets;
  onInspect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [choice, setExpanded] = useState<boolean | null>(null);
  const failed = entries.some((entry) => entry.view.failed);
  const expanded = choice ?? (failed || openAll);
  const elapsed = (entries.at(-1)?.message.at ?? 0) - (entries[0]?.message.at ?? 0);
  const title =
    gt("Run activity ({count})", { count: entries.length }) +
    (elapsed > 0 ? " · " + formatDuration(elapsed) : "");
  return (
    <WorkLogBlock>
      <WorkLogPressable
        rowSizing={{ estimatedRowHeight: 44 }}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        onPress={() => {
          onInspect?.();
          setExpanded(!expanded);
        }}
      >
        <WorkLogIconSlot>
          <SymbolView name="bolt.circle" size={16} tintColor={styles.subtleIcon} />
        </WorkLogIconSlot>
        <WorkLogLabel tone={failed ? "danger" : "default"}>{title}</WorkLogLabel>
        <ThreadDisclosureChevron
          expanded={expanded}
          collapsedDirection="right"
          size={12}
          tintColor={styles.subtleIcon}
        />
      </WorkLogPressable>
      {expanded && (
        <View className="ml-3 border-l border-separator pl-2">
          {entries.map(({ message, view }) => (
            <ActivityRow
              key={message.id}
              target={message.attachmentTarget ?? target}
              view={view}
              text={message.text}
              styles={styles}
              onInspect={onInspect}
              openAll={openAll}
            />
          ))}
        </View>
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
      className="min-h-[44px] flex-row items-center gap-1 justify-start"
      onPress={() => onOpen(thread)}
    >
      <AppText className="text-xs font-t3-medium text-md-link">{gt("Open source session")}</AppText>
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
              "text-xs font-t3-medium text-foreground-muted",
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

function RemoteHost({ env }: { env: EnvironmentId }) {
  const { presentation } = useEnvironmentPresentation(env);
  return presentation?.entry.target.label ? (
    <AppText numberOfLines={1} className="shrink text-xs text-foreground-muted">
      {presentation.entry.target.label}
    </AppText>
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
  const heading = (
    <>
      <SymbolView name="bolt.circle" size={15} tintColorClassName="accent-foreground-muted" />
      <AppText className="text-xs text-foreground-muted">
        {label}
        {duration && " · " + duration}
      </AppText>
    </>
  );
  if (!thinking)
    return (
      <View accessibilityRole="text" className="flex-row items-center gap-2">
        {heading}
      </View>
    );
  return (
    <View className="gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setChoice(!expanded)}
        className="min-h-[44px] flex-row items-center gap-2"
      >
        {heading}
        <SymbolView
          name={expanded ? "chevron.down" : "chevron.right"}
          size={12}
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
      {expanded && (
        <AppText
          selectable
          numberOfLines={choice === true ? undefined : 4}
          className="border-l border-separator pl-2 text-xs text-foreground-muted"
        >
          {thinking}
        </AppText>
      )}
    </View>
  );
}

function MessageRow({
  view,
  message,
  time,
  styles,
  showMeta,
  showAuthor,
  botLabel,
  attachmentTarget,
  onMention,
  openSource,
  hideSourceLinks,
  options,
  quote,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: BotTimelineMessage;
  attachmentTarget?: BotAttachmentTarget | undefined;
  time: string;
  styles: MarkdownStyleSets;
  showMeta: boolean;
  showAuthor: boolean;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  openSource: (thread: SourceThread) => void;
  hideSourceLinks: boolean;
  options: BotTranscriptOptions;
  quote?: BotTimelineMessage | undefined;
}) {
  const gt = useGT();
  const viewport = use(Viewport);
  const [expanded, setExpanded] = useState(false);
  const room = options.layout === "room";
  const color = styles.userBubble;
  const author =
    message.senderLabel ||
    (view.user
      ? gt("You", { $context: "author of the user's own message" })
      : botLabel || "OpenClaw");
  const content = (
    <MessageContent
      parts={view.parts}
      role={view.user ? "user" : "assistant"}
      styles={styles}
      attachmentTarget={attachmentTarget}
    />
  );
  const source =
    message.origin?.kind === "t3-session" && !hideSourceLinks ? message.origin.thread : null;
  const participant = message.participantId;
  const mention = !view.user && participant && onMention ? () => onMention(participant) : undefined;
  const avatar = participant ? options.participantAvatars?.get(participant) : options.botAvatar;
  const face = (
    <OpenClawAgentAvatar
      avatar={view.user ? undefined : avatar}
      name={author}
      identity={
        message.authorAgentId ||
        message.attachmentTarget?.agentId ||
        attachmentTarget?.agentId ||
        author
      }
      size={23}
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
  const replyTo = message.replyToId;
  const quoteLine = replyTo ? (
    <Pressable
      accessibilityRole="button"
      disabled={!quote && !options.onRevealMessage}
      onPress={() => {
        if (quote && viewport) viewport.reveal(replyTo);
        else options.onRevealMessage?.(replyTo);
      }}
      className="mb-1 border-l-2 border-separator px-2 py-1"
    >
      <AppText numberOfLines={2} className="text-xs text-foreground-muted">
        {quote?.text.trim() || message.replyPreview || gt("Earlier message")}
      </AppText>
    </Pressable>
  ) : null;
  const footer = !message.streaming && (
    <View className="flex-row items-center gap-2">
      {showMeta && <MessageMeta text={message.text} time={time} styles={styles} />}
      {options.onReply && message.sourceMessageId && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Reply to {name}", { name: author })}
          hitSlop={6}
          onPress={() => options.onReply?.(message)}
          className="min-h-[44px] min-w-[44px] items-center justify-center rounded active:bg-subtle-strong"
        >
          <SymbolView name="arrow.uturn.backward" size={14} tintColor={styles.subtleIcon} />
        </Pressable>
      )}
    </View>
  );
  const register = (node: ComponentRef<typeof View> | null) =>
    node && viewport && message.sourceMessageId
      ? viewport.message(message.sourceMessageId, node)
      : undefined;
  const withMessageActions = (body: ReactElement) => {
    if (message.streaming || !message.sourceMessageId || !options.onReply) return body;
    return (
      <Menu
        shouldOpenOnLongPress
        accessible={false}
        actions={[
          { id: "reply", title: gt("Reply"), image: "arrow.uturn.backward" },
          ...(message.text ? [{ id: "copy", title: gt("Copy message"), image: "doc.on.doc" }] : []),
        ]}
        onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === "reply") options.onReply?.(message);
          if (nativeEvent.event === "copy") copyTextWithHaptic(message.text);
        }}
      >
        {body}
      </Menu>
    );
  };
  if (room || !view.user)
    return withMessageActions(
      <View
        ref={register}
        collapsable={false}
        className={room ? "flex-row items-start gap-2" : "min-w-0"}
      >
        {room && <View className="pt-2">{faceButton}</View>}
        <View
          className={cn(
            "min-w-0 gap-1",
            room && "flex-1",
            (room || options.layout === "bubbles") &&
              "rounded-xl border border-border bg-subtle p-3",
          )}
        >
          {(showAuthor || room) && (
            <View className="flex-row items-center gap-1.5">
              {!room && faceButton}
              <AppText className="min-w-0 shrink font-t3-medium text-xs text-foreground-muted">
                {author}
              </AppText>
              {message.remoteEnvironmentId && <RemoteHost env={message.remoteEnvironmentId} />}
            </View>
          )}
          {quoteLine}
          {message.streaming &&
            (!message.text ||
              (options.activityMode !== "hidden" && (message.thinking || message.liveTool))) && (
              <RunningStatus message={message} hideActivity={options.activityMode === "hidden"} />
            )}
          {(!message.streaming || !!message.text) && content}
          {source && <SourceSessionAction thread={source} onOpen={openSource} />}
          {message.stopped && (
            <AppText className="text-xs text-foreground-muted">{gt("Stopped")}</AppText>
          )}
          {footer}
        </View>
      </View>,
    );
  return withMessageActions(
    <View ref={register} collapsable={false} className="items-end">
      {!!message.senderLabel && (
        <AppText className="text-xs text-foreground-muted">{author}</AppText>
      )}
      <UserMessageBubble
        color={color}
        width={view.parts.some((part) => part.type !== "text") ? "85%" : undefined}
      >
        <View className="gap-2 px-3.5 py-2.5">
          {quoteLine}
          <CollapsibleUserMessageBody
            collapsible
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
            bubbleColor={color}
          >
            {content}
          </CollapsibleUserMessageBody>
        </View>
      </UserMessageBubble>
      {source && <SourceSessionAction thread={source} onOpen={openSource} />}
      {footer}
    </View>,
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
}) {
  const openThread = useOpenThreadLink(environmentId);
  const openSource = (thread: SourceThread) =>
    openThread(scopeThreadRef(thread.environmentId, thread.threadId), thread.title);
  const openLink = (href: string) => {
    const link = parseThreadLinkHref(href);
    if (link) {
      const target = resolveThreadLink((atom) => appAtomRegistry.get(atom), link, environmentId);
      openThread(target ?? scopeThreadRef(link.environmentId ?? environmentId, link.threadId));
    } else {
      void tryOpenWebLink(href, "markdown-link");
    }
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scroll the native host to the quote when its earlier page has mounted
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
  const sources = new Map(
    messages.filter((row) => row.sourceMessageId).map((row) => [row.sourceMessageId, row]),
  );
  return (
    <Viewport value={viewport}>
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
              styles={styles}
              onInspect={onInspect}
            />
          );
        const { message, view, showMeta, showAuthor } = block.row;
        const time = message.at > 0 ? formatTime(new Date(message.at).toJSON() ?? "") : "";
        if (view.kind === "divider")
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
        if (view.kind === "event")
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
        if (view.kind === "work")
          return (
            <ActivityRow
              key={message.id + ":" + (options.activityMode ?? "")}
              target={message.attachmentTarget ?? attachmentTarget}
              view={view}
              text={message.text}
              styles={styles}
              onInspect={onInspect}
              openAll={options.activityMode === "expanded"}
            />
          );
        return (
          <MessageRow
            key={message.id}
            view={view}
            message={message}
            attachmentTarget={message.attachmentTarget ?? attachmentTarget}
            showMeta={showMeta}
            showAuthor={showAuthor}
            time={time}
            styles={styles}
            botLabel={botLabel}
            options={options}
            quote={message.replyToId ? sources.get(message.replyToId) : undefined}
            onMention={onMention}
            openSource={openSource}
            hideSourceLinks={hideSourceLinks}
          />
        );
      })}
    </Viewport>
  );
}

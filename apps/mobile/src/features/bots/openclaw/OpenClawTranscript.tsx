import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  openClawTimelineBlocks,
  type OpenClawTimelineBlock,
  type OpenClawMessageView,
  type BotTimelineMessage,
} from "@t3tools/client-runtime/openClawTranscript";
import type { EnvironmentId, OpenClawChat, OpenClawMessageOrigin } from "@t3tools/contracts";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import { AsyncResult } from "effect/reactivity";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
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

const mediaIcons = {
  image: "photo",
  audio: "headphones",
  video: "play",
  file: "doc",
  attachment_error: "exclamationmark.triangle",
} as const;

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
}: {
  parts: Extract<OpenClawMessageView, { kind: "message" }>["parts"];
  role?: "user" | "assistant" | "event";
  onLinkPress?: (href: string) => void;
  styles: MarkdownStyleSets;
}) {
  const user = role === "user";
  return parts.map((p) =>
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
      <View key={p.key} className="flex-row items-center gap-2 py-1">
        <SymbolView
          name={mediaIcons[p.type]}
          size={16}
          tintColor={user ? styles.user.nativeTextStyle.color : styles.subtleIcon}
        />
        <AppText
          selectable
          className={user ? "shrink text-sm text-user-bubble-foreground" : "shrink text-sm"}
        >
          {p.name}
        </AppText>
      </View>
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

function ActivityRow({
  view,
  text,
  styles,
  onInspect,
}: {
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  styles: MarkdownStyleSets;
  onInspect?: (() => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const color = styles.subtleIcon;
  return (
    <WorkLogBlock>
      <WorkLogPressable
        rowSizing={{ estimatedRowHeight: 44 }}
        accessibilityLabel={[view.title, view.status].filter(Boolean).join(", ")}
        disabled={!text}
        accessibilityRole={text ? "button" : "text"}
        accessibilityState={text ? { expanded } : {}}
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
        {text ? (
          <ThreadDisclosureChevron
            expanded={expanded}
            collapsedDirection="right"
            size={12}
            tintColor={color}
          />
        ) : null}
      </WorkLogPressable>
      {expanded && !!text && (
        <View className="pb-2 pl-7 pt-1">
          {view.activity === "reasoning" ? (
            <SelectableMarkdownText markdown={text} textStyle={styles.assistant.nativeTextStyle} />
          ) : (
            <AppText selectable className="font-mono text-xs">
              {text}
            </AppText>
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
}: {
  entries: Extract<OpenClawTimelineBlock, { kind: "work-group" }>["entries"];
  styles: MarkdownStyleSets;
  onInspect?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const title = gt("Run activity ({count})", { count: entries.length });
  const failed = entries.some((entry) => entry.view.failed);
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
              view={view}
              text={message.text}
              styles={styles}
              onInspect={onInspect}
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
  openLink,
  openSource,
  view,
  text,
  time,
  styles,
  hideSourceLinks,
  onInspect,
}: {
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
  const showSummary = Boolean(view.summary) && (!expanded || view.keepSummaryOpen);
  const source = !hideSourceLinks && view.sourceThread?.title ? view.sourceThread : null;
  const expandable = view.parts.length > 0 || source !== null;
  const header = (
    <View className="min-h-[44px] min-w-0 flex-row items-center gap-2.5 px-3 py-2 android:min-h-[48px]">
      <View className="size-8 shrink-0 items-center justify-center rounded-md bg-update">
        <SymbolView
          name={eventIcons[view.event]}
          size={15}
          tintColorClassName="accent-update-foreground"
        />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <AppText
          numberOfLines={expanded ? undefined : 1}
          className="min-w-0 text-xs text-foreground-muted"
        >
          {view.label}
          {view.sender && " · "}
          {view.sender}
        </AppText>
        {showSummary ? (
          <AppText
            numberOfLines={expanded ? undefined : 1}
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
          <MessageContent parts={view.parts} role="event" styles={styles} onLinkPress={openLink} />
          {source || text ? (
            <View className="flex-row items-center justify-between">
              {source ? <SourceSessionAction thread={source} onOpen={openSource} /> : <View />}
              {text ? (
                <CopyTextButton
                  accessibilityLabel={gt("Copy message")}
                  text={text}
                  tintColor={styles.subtleIcon}
                  buttonSize={44}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function MessageRow({
  view,
  message,
  time,
  styles,
  showMeta = false,
  showAuthor = true,
  botLabel,
  onMention,
  openSource,
  hideSourceLinks = false,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: BotTimelineMessage;
  time: string;
  styles: MarkdownStyleSets;
  showMeta?: boolean;
  showAuthor?: boolean;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  openSource: (thread: SourceThread) => void;
  hideSourceLinks?: boolean;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const color = styles.userBubble;
  const content = (
    <MessageContent parts={view.parts} role={view.user ? "user" : "assistant"} styles={styles} />
  );
  const source =
    message.origin?.kind === "t3-session" && !hideSourceLinks ? message.origin.thread : null;
  const author = message.senderLabel || botLabel || "OpenClaw";
  const participantId = message.participantId;
  const mention = !view.user && participantId && onMention ? () => onMention(participantId) : null;
  return (
    <View className={view.user ? "items-end" : "min-w-0 gap-1"}>
      {view.user && message.senderLabel && (
        <AppText className="text-xs text-foreground-muted">{message.senderLabel}</AppText>
      )}
      {!view.user && showAuthor && (
        <View className="flex-row items-center gap-1.5">
          {mention ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Mention {name}", { name: author })}
              hitSlop={12}
              onPress={mention}
              onLongPress={mention}
              className="size-6 items-center justify-center rounded-md bg-subtle"
            >
              <SymbolView name="robot" size={13} tintColor={styles.subtleIcon} />
            </Pressable>
          ) : (
            <View className="size-6 items-center justify-center rounded-md bg-subtle">
              <SymbolView name="robot" size={13} tintColor={styles.subtleIcon} />
            </View>
          )}
          <AppText className="min-w-0 shrink font-t3-medium text-xs text-foreground-muted">
            {author}
          </AppText>
        </View>
      )}
      {view.user ? (
        <UserMessageBubble color={color}>
          <View className="gap-2 px-3.5 py-2.5">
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
      ) : (
        content
      )}
      {source && <SourceSessionAction thread={source} onOpen={openSource} />}
      {showMeta && <MessageMeta text={message.text} time={time} styles={styles} />}
    </View>
  );
}

export function OpenClawTranscript({
  environmentId,
  messages,
  liveReplies,
  botLabel,
  onMention,
  hideSourceLinks = false,
  onInspect,
}: {
  environmentId: EnvironmentId;
  messages: readonly BotTimelineMessage[];
  liveReplies?: typeof OpenClawChat.Type.liveReplies | undefined;
  botLabel?: string | undefined;
  onMention?: ((participantId: string) => void) | undefined;
  hideSourceLinks?: boolean | undefined;
  onInspect?: (() => void) | undefined;
}) {
  const openThread = useOpenThreadLink(environmentId);
  const openSource = (thread: SourceThread) =>
    openThread(scopeThreadRef(thread.environmentId, thread.threadId));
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
  return (
    <>
      {openClawTimelineBlocks(messages, visibility, resolve).map((block) => {
        if (block.kind === "work-group")
          return (
            <ActivityGroup
              key={block.id}
              entries={block.entries}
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
              key={message.id}
              view={view}
              text={message.text}
              styles={styles}
              onInspect={onInspect}
            />
          );
        return (
          <MessageRow
            key={message.id}
            view={view}
            message={message}
            showMeta={showMeta}
            showAuthor={showAuthor}
            time={time}
            styles={styles}
            botLabel={botLabel}
            onMention={onMention}
            openSource={openSource}
            hideSourceLinks={hideSourceLinks}
          />
        );
      })}
      {liveReplies?.map(({ runId, text }) =>
        text ? (
          <MessageRow
            key={runId}
            view={{ kind: "message", user: false, parts: [{ type: "text", key: 0, text }] }}
            message={{ id: runId, role: "assistant", text, at: 0 }}
            styles={styles}
            time=""
            botLabel={botLabel}
            openSource={openSource}
          />
        ) : null,
      )}
    </>
  );
}

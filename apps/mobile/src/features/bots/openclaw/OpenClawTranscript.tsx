import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  openClawHistoryRows,
  type OpenClawMessageView,
} from "@t3tools/client-runtime/openClawTranscript";
import type { EnvironmentId, OpenClawChat, OpenClawChatMessage } from "@t3tools/contracts";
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

function WebhookMarkdown({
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
  role?: "user" | "assistant" | "webhook";
  onLinkPress?: (href: string) => void;
  styles: MarkdownStyleSets;
}) {
  const user = role === "user";
  return parts.map((p) =>
    p.type === "text" ? (
      role === "webhook" && onLinkPress ? (
        <WebhookMarkdown key={p.key} markdown={p.text} styles={styles} openLink={onLinkPress} />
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
}: {
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  styles: MarkdownStyleSets;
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
        onPress={() => setExpanded(!expanded)}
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

function WebhookNotice({
  openLink,
  view,
  text,
  time,
  styles,
}: {
  view: Extract<OpenClawMessageView, { kind: "webhook" }>;
  openLink: (href: string) => void;
  text: string;
  time: string;
  styles: MarkdownStyleSets;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const accessibleName = [view.label, view.sender, view.summary, view.mediaLabel, time]
    .filter(Boolean)
    .join(" · ");
  const showSummary = Boolean(view.summary) && (!expanded || view.keepSummaryOpen);
  const expandable = view.parts.length > 0;
  const header = (
    <View className="min-h-[44px] min-w-0 flex-row items-center gap-2 px-3 py-2 android:min-h-[48px]">
      <View className="shrink-0 flex-row items-center gap-1 rounded-md bg-update px-1.5 py-0.5">
        <SymbolView name="envelope.badge" size={12} tintColorClassName="accent-update-foreground" />
        <AppText className="font-t3-medium text-2xs text-update-foreground">{view.label}</AppText>
      </View>
      <View
        className={cn("min-w-0 flex-1 flex-row items-baseline gap-x-1.5", expanded && "flex-wrap")}
      >
        {view.sender ? (
          <AppText
            numberOfLines={expanded ? undefined : 1}
            className={cn(
              "font-t3-medium text-sm text-foreground-muted",
              expanded ? "max-w-full" : "max-w-[40%] shrink-0",
            )}
          >
            {view.sender}
          </AppText>
        ) : null}
        {view.sender && showSummary ? (
          <AppText className="text-sm text-foreground-muted">·</AppText>
        ) : null}
        {showSummary ? (
          <AppText
            numberOfLines={expanded ? undefined : 1}
            className="min-w-0 max-w-full shrink font-t3-medium text-sm"
          >
            {view.summary}
          </AppText>
        ) : null}
      </View>
      <View className="shrink-0 flex-row items-center gap-1.5">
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
            role="webhook"
            styles={styles}
            onLinkPress={openLink}
          />
          {text ? (
            <View className="-mr-1 -mb-1 flex-row justify-end">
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

function MessageRow({
  view,
  message,
  time,
  styles,
  showMeta = false,
}: {
  view: Extract<OpenClawMessageView, { kind: "message" }>;
  message: OpenClawChatMessage;
  time: string;
  styles: MarkdownStyleSets;
  showMeta?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const color = styles.userBubble;
  const content = (
    <MessageContent parts={view.parts} role={view.user ? "user" : "assistant"} styles={styles} />
  );
  return (
    <View className={view.user ? "items-end" : "min-w-0"}>
      {message.senderLabel && (
        <AppText className="mb-1 text-xs text-foreground-muted">{message.senderLabel}</AppText>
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
      {showMeta && <MessageMeta text={message.text} time={time} styles={styles} />}
    </View>
  );
}

export function OpenClawTranscript({
  environmentId,
  messages,
  liveReplies,
}: {
  environmentId: EnvironmentId;
  messages: readonly OpenClawChatMessage[];
  liveReplies?: typeof OpenClawChat.Type.liveReplies | undefined;
}) {
  const openThread = useOpenThreadLink(environmentId);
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
      {openClawHistoryRows(messages, visibility, resolve).map(({ message, view, showMeta }) => {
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
            </ThreadContextDivider>
          );
        const time = message.at > 0 ? formatTime(new Date(message.at).toJSON() ?? "") : "";
        if (view.kind === "webhook")
          return (
            <WebhookNotice
              openLink={openLink}
              key={message.id}
              view={view}
              text={message.text}
              time={time}
              styles={styles}
            />
          );
        if (view.kind === "work")
          return <ActivityRow key={message.id} view={view} text={message.text} styles={styles} />;
        return (
          <MessageRow
            key={message.id}
            view={view}
            message={message}
            showMeta={showMeta}
            time={time}
            styles={styles}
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
          />
        ) : null,
      )}
    </>
  );
}

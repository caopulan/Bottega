import { useAtomValue } from "@effect/atom-react";
import {
  openClawHistoryRows,
  type OpenClawMessageView,
} from "@t3tools/client-runtime/openClawTranscript";
import type { OpenClawChat, OpenClawChatMessage } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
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

function MessageContent({
  parts,
  role = "assistant",
  styles,
}: {
  parts: Extract<OpenClawMessageView, { kind: "message" }>["parts"];
  role?: "user" | "assistant" | "webhook";
  styles: MarkdownStyleSets;
}) {
  const user = role === "user";
  return parts.map((p) =>
    p.type === "text" ? (
      <SelectableMarkdownText
        key={p.key}
        markdown={p.text}
        preserveSoftBreaks={role !== "assistant"}
        textStyle={(user ? styles.user : styles.assistant).nativeTextStyle}
      />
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
  time,
  styles,
}: {
  view: Extract<OpenClawMessageView, { kind: "work" }>;
  text: string;
  time: string;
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
            name={
              view.activity === "webhook"
                ? "envelope.badge"
                : view.activity === "reasoning"
                  ? "brain"
                  : "wrench.and.screwdriver"
            }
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
          {view.activity === "webhook" ? (
            <>
              <MessageContent parts={view.parts} role="webhook" styles={styles} />
              <MessageMeta text={text} time={time} styles={styles} />
            </>
          ) : view.activity === "reasoning" ? (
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
  messages,
  liveReplies,
}: {
  messages: readonly OpenClawChatMessage[];
  liveReplies?: typeof OpenClawChat.Type.liveReplies | undefined;
}) {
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
        if (view.kind === "work")
          return (
            <ActivityRow
              key={message.id}
              view={view}
              text={message.text}
              time={time}
              styles={styles}
            />
          );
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

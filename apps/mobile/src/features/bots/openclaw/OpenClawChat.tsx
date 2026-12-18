import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  createOpenClawOptimisticSend,
  editOpenClawDraft,
  loadOpenClawEarlierHistory,
  loadOpenClawHistoryUntilMessage,
  openClawChatDraft,
  openClawChatViewOptions,
  openClawComposerCommandMatches,
  openClawComposerSubmission,
  openClawTurnControls,
  prepareOpenClawDraft,
  presentOpenClawChat,
  type OpenClawComposerCommand,
  type OpenClawHistoryState,
  type OpenClawOptimisticSend,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  botMessageAuthorName,
  findOpenClawTranscriptMatches,
  formatOpenClawQuotedSelection,
  openClawConversationTurns,
  summarizeBotQuoteText,
  timelineWithLiveReplies,
} from "@renaissancemind/client-runtime/openClawTranscript";
import { type ActiveTurnComposerAction } from "@renaissancemind/client-runtime/state/composer-dispatch";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@renaissancemind/client-runtime/state/runtime";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentAvatar,
  type OpenClawProgressCard,
  type OpenClawQuestion,
  type OpenClawSessionRef,
} from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, type ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  COMPOSER_BOTTOM_GUTTER,
  ComposerSurface,
  useComposerBottomInset,
  useComposerChrome,
} from "../../../components/ComposerSurface";
import {
  ComposerActionButton,
  ComposerInlineControl,
  ComposerToolbarRow,
} from "../../../components/ComposerToolbar";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ControlPill } from "../../../components/ui/ControlPill";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { useAppActive } from "../../../lib/appState";
import { DEFAULT_FOLLOW_UP_BEHAVIOR } from "../../../lib/followUpBehavior";
import { useStableCallback } from "../../../lib/useStableCallback";
import { uuidv4 } from "../../../lib/uuid";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useAtomQueryRunner } from "../../../state/use-atom-query-runner";
import {
  ComposerCommandPopover,
  type ComposerCommandItem,
} from "../../threads/ComposerCommandPopover";
import { ComposerPopoverAnchor } from "../../threads/ComposerPopoverAnchor";
import { ComposerSendAction } from "../../threads/ComposerSendAction";
import { resolveComposerSendPresentation } from "../../threads/composerSendPresentation";
import {
  ComposerDictationCancelAction,
  ComposerDictationError,
  ComposerDictationPrimaryAction,
  ComposerDictationStartAction,
  ComposerDictationStatus,
  ComposerDictationToolbar,
  useDictationAccessibilityFocus,
} from "../../voice-input/ComposerDictationControl";
import { useVoiceInputController } from "../../voice-input/useVoiceInputController";
import { resolveVoiceComposerPresentation } from "../../voice-input/voiceInputPresentation";
import { BotComposerReplyBar } from "./BotComposerReplyBar";
import { OpenClawApprovalCard } from "./OpenClawApprovalCard";
import { useOpenClawAttachments } from "./OpenClawComposerAttachments";
import { donateOpenClawBotShareSuggestion } from "../../sharing/share-suggestions";
import { OpenClawQueue } from "./OpenClawQueue";
import { OpenClawSessionControls } from "./OpenClawSessionControls";
import { OpenClawTranscript } from "./OpenClawTranscript";
import { ConnectionStatusBanner } from "../../connection/ConnectionStatusBadge";
import { useRetryEnvironment } from "../../connection/useRetryEnvironment";
import { Field, Loading, Notice, useOpenClawCommand, useOpenClawNavigation } from "./controls";
import { useBotTranscriptScroll } from "./useBotTranscriptScroll";
import { useBotTranscriptViewport } from "./useBotTranscriptViewport";

type Session = typeof OpenClawSessionRef.Type;
type Question = typeof OpenClawQuestion.Type;

export function QuestionForm({
  question,
  disabled,
  submit,
}: {
  question: Question;
  disabled: boolean;
  submit: (answers: Record<string, string[]>, requestId: string) => void;
}) {
  const gt = useGT();
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [requestId, setRequestId] = useState(uuidv4);
  const answers = Object.fromEntries(
    question.prompts.map((p) => {
      const text = fields[p.id]?.trim();
      return [p.id, [...(choices[p.id] ?? []), ...(text ? [text] : [])]];
    }),
  );
  return (
    <View className="gap-3 rounded-2xl border border-border-subtle bg-grouped-card p-3.5">
      {question.prompts.map((p) => (
        <View key={p.id} className="gap-2">
          {p.header ? (
            <AppText className="font-t3-semibold text-sm text-foreground">{p.header}</AppText>
          ) : null}
          <AppText className="text-sm text-foreground">{p.text}</AppText>
          {p.options.length > 0 && (
            <View className="flex-row flex-wrap gap-1.5">
              {p.options.map((option) => {
                const selected = choices[p.id] ?? [];
                return (
                  <Button
                    key={option}
                    size="compact"
                    label={option}
                    disabled={disabled}
                    tone={selected.includes(option) ? "primary" : "secondary"}
                    onPress={() => {
                      setChoices({
                        ...choices,
                        [p.id]: selected.includes(option)
                          ? selected.filter((v) => v !== option)
                          : p.multiple
                            ? [...selected, option]
                            : [option],
                      });
                      if (!p.multiple) setFields({ ...fields, [p.id]: "" });
                      setRequestId(uuidv4());
                    }}
                  />
                );
              })}
            </View>
          )}
          {(p.allowText || !p.options.length) && (
            <Field
              label={gt("Your answer")}
              value={fields[p.id] ?? ""}
              editable={!disabled}
              secureTextEntry={p.secret}
              multiline={!p.secret}
              autoComplete="off"
              onChangeText={(text) => {
                setFields({ ...fields, [p.id]: text });
                if (!p.multiple) setChoices({ ...choices, [p.id]: [] });
                setRequestId(uuidv4());
              }}
            />
          )}
        </View>
      ))}
      <Button
        label={gt("Submit answer")}
        tone="primary"
        disabled={disabled || question.prompts.some((p) => !p.allowEmpty && !answers[p.id]?.length)}
        onPress={() => submit(answers, requestId)}
      />
    </View>
  );
}

function MobileProgressCardBanner({
  env,
  target,
  card,
  disabled,
}: {
  env: EnvironmentId;
  target: Session;
  card: OpenClawProgressCard;
  disabled: boolean;
}) {
  const gt = useGT();
  const cmd = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const [expanded, setExpanded] = useState(false);
  const [dismissedRevision, setDismissedRevision] = useState<number | null>(null);
  const steps = card.steps ?? [];
  const seenStepKeys = new Map<string, number>();
  const keyedSteps = steps.map((entry) => {
    const baseKey = `${entry.status}:${entry.step}`;
    const occurrence = (seenStepKeys.get(baseKey) ?? 0) + 1;
    seenStepKeys.set(baseKey, occurrence);
    return { ...entry, key: `${baseKey}:${occurrence}` };
  });
  const completedCount = steps.filter((entry) => entry.status === "completed").length;
  const activeStep =
    steps.find((entry) => entry.status === "in_progress") ??
    steps.find((entry) => entry.status === "pending");
  const summaryText =
    activeStep?.step || summarizeBotQuoteText({ text: card.markdown ?? "" }, gt("Task progress"));

  if (dismissedRevision === card.revision) {
    return (
      <View className="flex-row justify-end">
        <Button
          size="compact"
          tone="secondary"
          label={
            steps.length > 0
              ? gt("Progress ({completed}/{total})", {
                  completed: completedCount,
                  total: steps.length,
                })
              : gt("Show progress")
          }
          onPress={() => setDismissedRevision(null)}
        />
      </View>
    );
  }

  return (
    <View className="gap-2 rounded-2xl border border-border-subtle bg-grouped-card px-3.5 py-2.5">
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          className="min-w-0 flex-1 flex-row items-center gap-2 py-0.5"
        >
          <SymbolView name="list.number" size={14} tintColorClassName="accent-foreground-muted" />
          {steps.length > 0 ? (
            <AppText className="rounded bg-subtle px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground-muted">
              {completedCount}/{steps.length}
            </AppText>
          ) : null}
          <AppText numberOfLines={1} className="min-w-0 flex-1 font-t3-medium text-xs">
            {summaryText}
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Refresh progress")}
          disabled={disabled || cmd.busy}
          hitSlop={8}
          onPress={() =>
            void cmd.run({
              ...target,
              kind: "refreshProgress",
              requestId: uuidv4(),
            })
          }
          className="min-h-[32px] min-w-[32px] items-center justify-center rounded-md active:bg-subtle-strong"
        >
          <SymbolView
            name="arrow.clockwise"
            size={13}
            tintColorClassName="accent-foreground-muted"
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Dismiss")}
          hitSlop={8}
          onPress={() => setDismissedRevision(card.revision)}
          className="min-h-[32px] min-w-[32px] items-center justify-center rounded-md active:bg-subtle-strong"
        >
          <SymbolView name="xmark" size={13} tintColorClassName="accent-foreground-muted" />
        </Pressable>
      </View>
      {expanded ? (
        <View className="gap-1.5 border-t border-separator pt-2">
          {keyedSteps.map((entry) => (
            <View key={entry.key} className="flex-row items-start gap-2">
              <SymbolView
                name={
                  entry.status === "completed"
                    ? "checkmark.circle.fill"
                    : entry.status === "in_progress"
                      ? "circle.inset.filled"
                      : "circle"
                }
                size={13}
                tintColorClassName={
                  entry.status === "completed"
                    ? "accent-success"
                    : entry.status === "in_progress"
                      ? "accent-primary"
                      : "accent-foreground-muted"
                }
              />
              <AppText
                className={
                  entry.status === "completed"
                    ? "min-w-0 flex-1 text-xs text-foreground-muted line-through"
                    : "min-w-0 flex-1 text-xs text-foreground"
                }
              >
                {entry.step}
              </AppText>
            </View>
          ))}
          {card.markdown ? (
            <AppText selectable className="pt-1 text-xs text-foreground-muted">
              {card.markdown}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function OpenClawChatView({
  env,
  target,
  scopes,
  available,
  viewing,
  connectionNotice,
  botLabel,
  botAvatar,
}: {
  env: EnvironmentId;
  target: Session;
  scopes: readonly string[];
  available: boolean;
  viewing: boolean;
  connectionNotice: string | null;
  botLabel: string;
  botAvatar?: OpenClawAgentAvatar | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const followUpBehavior = useAtomValue(mobilePreferencesAtom, (result) =>
    AsyncResult.isSuccess(result)
      ? (result.value.followUpBehavior ?? DEFAULT_FOLLOW_UP_BEHAVIOR)
      : DEFAULT_FOLLOW_UP_BEHAVIOR,
  );
  const draftAtom = openClawChatDraft(env, target);
  const go = useOpenClawNavigation(env);
  const controlsAvailable =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [picker, setPicker] = useState<"model" | "effort" | "context" | null>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [draft, changeDraft] = useAtom(draftAtom);
  const scopeKey = JSON.stringify([env, target.bindingId, target.agentId, target.sessionKey]);
  const [view, setView] = useAtom(openClawChatViewOptions(scopeKey));
  const bottom = useComposerBottomInset();
  const chrome = useComposerChrome();
  const headerOverlap = useBarOverlap();
  const inputRef = useRef<ComponentRef<typeof AppTextInput>>(null);
  const q = useEnvironmentQuery(
    available
      ? serverEnvironment.openClawChat({
          environmentId: env,
          input: { ...target, limit: 60 },
        })
      : null,
  );
  const liveChat = q.data;
  const [historyState, setHistoryState] = useState<OpenClawHistoryState | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRef = useRef<OpenClawHistoryState | null>(null);
  const loadingEarlierRef = useRef(false);
  const historyAbortRef = useRef<AbortController | null>(null);

  const [optimisticSends, setOptimisticSends] = useState<readonly OpenClawOptimisticSend[]>([]);
  const attachmentReleasesRef = useRef<Record<string, { sent: boolean; release: () => void }>>({});

  const presented = liveChat
    ? presentOpenClawChat(liveChat, historyState, optimisticSends, env)
    : null;
  const c = presented?.chat;
  const acknowledgedIds = presented?.acknowledgedRequestIds ?? [];
  if (acknowledgedIds.length > 0) {
    const acknowledgedSet = new Set(acknowledgedIds);
    const remaining = optimisticSends.filter((item) => !acknowledgedSet.has(item.requestId));
    if (remaining.length !== optimisticSends.length) {
      setOptimisticSends(remaining);
    }
  }
  const activeOptimisticKey = optimisticSends.map((item) => item.requestId).join("\n");

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- release uploaded attachment holds once their optimistic send is pruned
  useEffect(() => {
    const activeIds = new Set(activeOptimisticKey ? activeOptimisticKey.split("\n") : []);
    for (const [id, held] of Object.entries(attachmentReleasesRef.current)) {
      if (!activeIds.has(id)) {
        held.release();
        delete attachmentReleasesRef.current[id];
      }
    }
  }, [activeOptimisticKey]);

  const cmd = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const retryEnvironment = useRetryEnvironment();
  const executeOperate = useAtomCommand(serverEnvironment.openClawOperate, {
    reportFailure: false,
  });

  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const replyFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const readHistoryPage = useAtomQueryRunner(serverEnvironment.openClawChat, {
    reportFailure: false,
    suspendOnWaiting: false,
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- clean up in-flight history requests, highlight timers, and delivered attachment holds on unmount
  useEffect(
    () => () => {
      historyAbortRef.current?.abort();
      if (replyFocusTimerRef.current !== null) clearTimeout(replyFocusTimerRef.current);
      for (const held of Object.values(attachmentReleasesRef.current)) {
        if (held.sent) held.release();
      }
      attachmentReleasesRef.current = {};
    },
    [],
  );

  const loadEarlier = async () => {
    if (loadingEarlierRef.current || !liveChat) return;
    const activeHistory =
      historyRef.current?.sessionId === liveChat.sessionId ? historyRef.current : null;
    const cursor = activeHistory ? activeHistory.earlier : liveChat.earlier;
    if (!cursor) return;
    loadingEarlierRef.current = true;
    setLoadingEarlier(true);
    setHistoryError(null);
    const controller = new AbortController();
    historyAbortRef.current = controller;
    const outcome = await loadOpenClawEarlierHistory({
      history: activeHistory,
      live: liveChat,
      signal: controller.signal,
      readPage: async (before, signal) => {
        const result = await readHistoryPage(
          { environmentId: env, input: { ...target, before, limit: 60 } },
          signal ? { signal } : undefined,
        );
        return result._tag === "Success" ? result.value : null;
      },
    }).catch(() => ({ status: "failed" as const }));
    if (historyAbortRef.current === controller) {
      historyAbortRef.current = null;
      loadingEarlierRef.current = false;
      setLoadingEarlier(false);
    }
    if (outcome.status === "loaded") {
      if (outcome.state !== historyRef.current) {
        scroll.markHistoryPrepend();
        historyRef.current = outcome.state;
        setHistoryState(outcome.state);
      }
    } else if (outcome.status === "failed") {
      setHistoryError(gt("Could not load earlier activity."));
    }
  };

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewport = useBotTranscriptViewport(scrollRef);
  const scroll = useBotTranscriptScroll({
    scrollRef,
    viewport,
    scopeKey: JSON.stringify([scopeKey, liveChat?.sessionId ?? null]),
    hasData: c !== undefined,
    hasMore: Boolean(c?.earlier),
    loadingEarlier,
    historyError,
    leadingItemId: c ? `${c.earlier ?? ""}:${c.messages[0]?.id ?? ""}` : null,
    onLoadEarlier: () => {
      void loadEarlier();
    },
  });

  const flashReplyFocus = (id: string) => {
    if (replyFocusTimerRef.current !== null) clearTimeout(replyFocusTimerRef.current);
    setReplyFocus(id);
    replyFocusTimerRef.current = setTimeout(() => {
      setReplyFocus((current) => (current === id ? null : current));
    }, 2200);
  };

  const revealReply = async (id: string) => {
    if (c?.messages.some((message) => message.sourceMessageId === id)) {
      scroll.stopFollowing();
      setReplyStatus(null);
      viewport.reveal(id);
      flashReplyFocus(id);
      return;
    }
    if (!liveChat) return;
    setReplyStatus(gt("Finding original message…"));
    setReplyFocus(null);
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    loadingEarlierRef.current = true;
    setLoadingEarlier(true);
    const outcome = await loadOpenClawHistoryUntilMessage({
      targetSourceMessageId: id,
      history: historyRef.current,
      live: liveChat,
      signal: controller.signal,
      readPage: async (before, signal) => {
        const result = await readHistoryPage(
          { environmentId: env, input: { ...target, before, limit: 60 } },
          signal ? { signal } : undefined,
        );
        return result._tag === "Success" ? result.value : null;
      },
    }).catch(() => ({ status: "missing" as const, state: historyRef.current }));
    if (historyAbortRef.current === controller) {
      historyAbortRef.current = null;
      loadingEarlierRef.current = false;
      setLoadingEarlier(false);
    }
    if (outcome.status === "cancelled") return;
    if (outcome.state !== historyRef.current) {
      scroll.markHistoryPrepend();
      historyRef.current = outcome.state;
      setHistoryState(outcome.state);
    }
    if (outcome.status === "missing") {
      setReplyStatus(gt("Original message is unavailable."));
      return;
    }
    setReplyStatus(null);
    scroll.stopFollowing();
    flashReplyFocus(id);
  };
  const allowed =
    useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env)) && available && cmd.online;
  const chat = allowed && openClawAllows(scopes, "chat");
  const foreground = useAppActive();
  const markRead = useAtomCommand(serverEnvironment.openClawOperate, { reportFailure: false });
  const marker =
    viewing &&
    foreground &&
    allowed &&
    scroll.atLatest &&
    !q.error &&
    openClawAllows(scopes, "readReceipt")
      ? liveChat?.readMarker
      : undefined;
  const markedUnreadAt = marker?.markedUnreadAt;
  const activityAt = marker?.activityAt;
  const sessionId = liveChat?.sessionId;
  const { agentId, bindingId, sessionKey } = target;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- acknowledge the visible chat only while this screen is in the foreground
  useEffect(() => {
    if (sessionId && activityAt !== undefined && markedUnreadAt !== undefined)
      void markRead({
        environmentId: env,
        input: {
          kind: "read",
          bindingId,
          agentId,
          sessionKey,
          sessionId,
          expectedMarkedUnreadAt: markedUnreadAt,
        },
      });
  }, [env, bindingId, agentId, sessionKey, sessionId, markedUnreadAt, activityAt, markRead]);
  const canAnswer = allowed && openClawAllows(scopes, "question");
  const canApprove = allowed && openClawAllows(scopes, "approval");
  const media = useOpenClawAttachments(
    env,
    scopeKey,
    !!liveChat?.inputCapabilities?.attachments && chat,
    () => {
      const current = appAtomRegistry.get(draftAtom);
      changeDraft({
        draft: {
          text: "",
          sessionId: liveChat?.sessionId ?? null,
          ...current,
          requestId: uuidv4(),
        },
      });
    },
    liveChat?.inputCapabilities,
  );
  const editText = (value: string) => {
    const current = appAtomRegistry.get(draftAtom);
    const next = {
      ...current,
      text: value,
      sessionId: current ? current.sessionId : (liveChat?.sessionId ?? null),
      requestId: uuidv4(),
    };
    changeDraft({
      draft:
        editOpenClawDraft(current, next) ?? (media.busy || media.attachments.length ? next : null),
    });
  };
  const voice = useVoiceInputController({
    ownerKey: scopeKey,
    label: botLabel,
    readDraftMessage: () => appAtomRegistry.get(draftAtom)?.text ?? "",
    selection,
    disabled: !chat,
    hidden: !viewing,
    onChangeDraftMessage: editText,
    onChangeSelection: setSelection,
  });
  const {
    startRef: dictationStartRef,
    finishRef: dictationFinishRef,
    focusStart,
    focusFinish,
  } = useDictationAccessibilityFocus();
  const voicePresentation = resolveVoiceComposerPresentation(
    voice.state,
    voice.elapsedSeconds,
    messages,
  );
  const isVoicePresented =
    voice.state.phase === "preparing" ||
    voice.state.phase === "recording" ||
    voice.state.phase === "transcribing";

  const commands =
    media.attachments.length || media.busy
      ? []
      : openClawComposerCommandMatches(draft?.text ?? "", controlsAvailable);
  const commandItems: ComposerCommandItem[] = commands.map((command) => ({
    id: `openclaw:${command}`,
    type: "slash-command",
    command,
    label: `/${command}`,
    description:
      command === "new"
        ? gt("New conversation")
        : command === "model"
          ? gt("Model")
          : command === "effort"
            ? gt("Thinking effort")
            : gt("Compact context"),
  }));
  const runCommand = (command: OpenClawComposerCommand) => {
    if (!chat || cmd.busy) return;
    if (command === "new") {
      void cmd.run(
        { kind: "create", ...target, requestId: draft?.requestId ?? uuidv4() },
        (receipt) => {
          if (draft) changeDraft({ draft: null, expectedRequest: draft.requestId });
          go({
            view: "chat",
            ...target,
            sessionKey: receipt.sessionKey,
            title: gt("Untitled thread"),
          });
        },
      );
    } else {
      setPicker(command === "compact" ? "context" : command);
      if (draft) changeDraft({ draft: null, expectedRequest: draft.requestId });
    }
  };
  const delivery = prepareOpenClawDraft(draft, liveChat, media.attachments);
  const liveControls = openClawTurnControls(liveChat);
  const { runId, running, canSteer, canResume } = openClawTurnControls(c);
  const hasContent = Boolean(draft?.text.trim() || media.attachments.length);
  const showStop = liveControls.runId !== null && !hasContent;
  const showResume = canResume && !hasContent;
  const writable = chat && !q.error;
  const destination = { ...target, ...(sessionId && { sessionId }) };
  const stopTarget =
    liveControls.runId && JSON.stringify([scopeKey, sessionId, liveControls.runId]);
  const confirmedStopTarget = useRef<string | null>(null);
  const stop = useStableCallback((expected: string) => {
    const activeRunId = liveControls.runId;
    if (!writable || cmd.busy || !activeRunId || stopTarget !== expected) return;
    confirmedStopTarget.current = expected;
    void cmd.run({ ...destination, kind: "stop", runId: activeRunId });
  });
  const requestStop = () => {
    if (!stopTarget || !writable || cmd.busy) return;
    if (confirmedStopTarget.current === stopTarget) {
      stop(stopTarget);
      return;
    }
    Dialog.confirm({
      title: gt("Stop agent?"),
      message: gt("Stop {label}?", { label: botLabel }),
      confirmText: gt("Stop", { $context: "verb, confirm button" }),
      destructive: true,
      onConfirm: () => stop(stopTarget),
    });
  };
  const resume = () => {
    if (!writable || cmd.busy || !sessionId || !canResume) return;
    void cmd.run({ ...target, sessionId, kind: "outbox", change: { action: "resume" } });
  };
  const sendPresentation = resolveComposerSendPresentation(
    {
      editingQueuedMessage: false,
      running,
      canSteer,
      followUpBehavior,
      deliveryDeferred: false,
    },
    messages,
  );
  const dispatchOptimisticSend = async (entry: OpenClawOptimisticSend) => {
    const result = await executeOperate({ environmentId: env, input: entry.submission });
    if (result._tag === "Success") {
      const held = attachmentReleasesRef.current[entry.requestId];
      if (held) held.sent = true;
      setOptimisticSends((previous) =>
        previous.map((item) =>
          item.requestId === entry.requestId
            ? {
                ...item,
                status: "sent",
                runId: result.value.runId ?? item.runId,
                error: null,
              }
            : item,
        ),
      );
      void donateOpenClawBotShareSuggestion({
        environmentId: env,
        bindingId: target.bindingId,
        agentId: target.agentId,
        sessionKey: target.sessionKey,
        title: botLabel,
        avatar: botAvatar,
      }).catch(() => undefined);
      return;
    }
    const errorText = isAtomCommandOutcomeUnknown(result)
      ? gt("Connection interrupted. Check the latest state before retrying.")
      : String(squashAtomCommandFailure(result));
    setOptimisticSends((previous) =>
      previous.map((item) =>
        item.requestId === entry.requestId ? { ...item, status: "failed", error: errorText } : item,
      ),
    );
  };
  const send = (followUp?: ActiveTurnComposerAction) => {
    if (voice.blocksSubmission) return;
    const shortcut = commands.find((command) => draft?.text.trim() === "/" + command);
    if (shortcut) {
      runCommand(shortcut);
      return;
    }
    if (!writable || !liveChat || media.busy || delivery?.kind !== "send") return;
    const mode = liveControls.running
      ? liveControls.canSteer
        ? (followUp ?? sendPresentation.action ?? "queue")
        : "queue"
      : "auto";
    const submission = openClawComposerSubmission(
      target,
      delivery,
      mode,
      liveChat.inputCapabilities?.queue === true,
    );
    const taken = media.take();
    attachmentReleasesRef.current[delivery.requestId] = {
      sent: false,
      release: taken.release,
    };
    const replySnapshot = draft?.reply;
    changeDraft({ draft: null, expectedRequest: delivery.requestId });
    setSelection({ start: 0, end: 0 });
    const entry = createOpenClawOptimisticSend({
      requestId: delivery.requestId,
      sessionId: liveChat.sessionId,
      kind: submission.kind === "outbox" ? "outbox" : "message",
      submission,
      text: delivery.text,
      attachments: taken.attachments,
      reply: replySnapshot,
      baselineMessageIds: new Set(liveChat.messages.map((message) => message.id)),
      baselinePendingIds: new Set((liveChat.pendingInputs ?? []).map((item) => item.id)),
      startsRun: submission.kind !== "outbox" && (!liveControls.running || mode === "steer"),
    });
    const acknowledged = new Set(presented?.acknowledgedRequestIds ?? []);
    setOptimisticSends((previous) => [
      ...previous.filter((item) => !acknowledged.has(item.requestId)),
      entry,
    ]);
    scroll.scrollToEnd(false);
    void dispatchOptimisticSend(entry);
  };
  const retryOptimisticSend = (requestId: string) => {
    const entry = optimisticSends.find(
      (item) => item.requestId === requestId && item.status === "failed",
    );
    if (!entry) return;
    if (!cmd.online) {
      setOptimisticSends((previous) =>
        previous.map((item) =>
          item.requestId === requestId ? { ...item, error: cmd.statusLabel } : item,
        ),
      );
      return;
    }
    const retried: OpenClawOptimisticSend = { ...entry, status: "sending", error: null };
    setOptimisticSends((previous) =>
      previous.map((item) => (item.requestId === requestId ? retried : item)),
    );
    void dispatchOptimisticSend(retried);
  };
  const dismissOptimisticSend = (requestId: string) => {
    const held = attachmentReleasesRef.current[requestId];
    if (held) {
      held.release();
      delete attachmentReleasesRef.current[requestId];
    }
    setOptimisticSends((previous) => previous.filter((item) => item.requestId !== requestId));
  };

  const controlSize = chrome.usesLargeControls ? "large" : "regular";
  const prefs = useAtomValue(mobilePreferencesAtom);
  const toolVisibility = AsyncResult.isSuccess(prefs)
    ? (prefs.value.toolCallVisibility ?? "showAll")
    : "showAll";
  const conversationItems = c
    ? openClawConversationTurns(
        timelineWithLiveReplies(c.messages, c.liveReplies, runId ? [runId] : undefined),
        toolVisibility,
        messages,
        view.activityMode,
      )
    : [];
  const findMatches =
    findOpen && findQuery.trim() ? findOpenClawTranscriptMatches(conversationItems, findQuery) : [];
  const safeFindIndex =
    findMatches.length > 0
      ? ((findIndex % findMatches.length) + findMatches.length) % findMatches.length
      : 0;
  const activeFindMatch = findOpen ? (findMatches[safeFindIndex] ?? null) : null;
  const stepFindMatch = (delta: number) => {
    if (!findMatches.length) return;
    scroll.stopFollowing();
    setFindIndex((safeFindIndex + delta + findMatches.length) % findMatches.length);
  };

  return (
    <KeyboardAvoidingView
      className="flex-1"
      automaticOffset
      enabled={Platform.OS === "ios"}
      behavior="padding"
    >
      <View className="relative min-h-0 flex-1">
        {findOpen ? (
          <View
            style={{ marginTop: headerOverlap + 6 }}
            className="mx-3 mb-1 flex-row items-center gap-1.5 rounded-xl border border-border bg-grouped-card px-2.5 py-1.5"
          >
            <SymbolView
              name="magnifyingglass"
              size={14}
              tintColorClassName="accent-foreground-muted"
            />
            <AppTextInput
              appearance="plain"
              className="min-w-0 flex-1 py-1 text-sm"
              value={findQuery}
              autoFocus
              accessibilityLabel={gt("Find in conversation")}
              placeholder={gt("Find in conversation…")}
              onChangeText={(val) => {
                setFindQuery(val);
                setFindIndex(0);
                if (val.trim()) scroll.stopFollowing();
              }}
            />
            {findQuery.trim() ? (
              <AppText className="font-mono text-xs tabular-nums text-foreground-muted">
                {findMatches.length ? safeFindIndex + 1 : 0}/{findMatches.length}
              </AppText>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Previous match")}
              disabled={findMatches.length === 0}
              onPress={() => stepFindMatch(-1)}
              className="min-h-[32px] min-w-[32px] items-center justify-center rounded-md active:bg-subtle-strong"
            >
              <SymbolView
                name="chevron.up"
                size={14}
                tintColorClassName="accent-foreground-muted"
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Next match")}
              disabled={findMatches.length === 0}
              onPress={() => stepFindMatch(1)}
              className="min-h-[32px] min-w-[32px] items-center justify-center rounded-md active:bg-subtle-strong"
            >
              <SymbolView
                name="chevron.down"
                size={14}
                tintColorClassName="accent-foreground-muted"
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Close search")}
              onPress={() => setFindOpen(false)}
              className="min-h-[32px] min-w-[32px] items-center justify-center rounded-md active:bg-subtle-strong"
            >
              <SymbolView name="xmark" size={14} tintColorClassName="accent-foreground-muted" />
            </Pressable>
          </View>
        ) : null}
        <ScreenScrollView
          ref={scrollRef}
          className="flex-1"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          contentContainerClassName="gap-3 px-4 pb-3"
          contentContainerStyle={{ paddingTop: findOpen ? 8 : headerOverlap + 12 }}
          scrollIndicatorInsets={{ top: headerOverlap }}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          scrollEventThrottle={16}
          onScrollBeginDrag={scroll.onScrollBeginDrag}
          onScrollEndDrag={scroll.onScrollEndDrag}
          onScroll={scroll.onScroll}
          onLayout={scroll.onLayout}
          onContentSizeChange={scroll.onContentSizeChange}
        >
          <Notice text={connectionNotice} />
          {available && !c && <Loading error={q.error} retry={q.refresh} />}
          {c && (
            <>
              {!c.messages.length && !c.active && <Notice text={gt("No messages yet.")} />}
              <OpenClawTranscript
                focusMessageId={replyFocus}
                focusAnchorId={activeFindMatch?.messageId ?? null}
                onQuoteMessage={(quoteText, sourceMessage) => {
                  const quotedBlock = formatOpenClawQuotedSelection(quoteText);
                  if (!quotedBlock) return;
                  const userLabel = gt("You", { $context: "author of the user's own message" });
                  const current = appAtomRegistry.get(draftAtom);
                  const existingText = current?.text ?? "";
                  const prefix =
                    existingText && !existingText.endsWith("\n")
                      ? `${existingText}\n\n`
                      : existingText;
                  changeDraft({
                    draft: {
                      text: `${prefix}${quotedBlock}`,
                      sessionId: current ? current.sessionId : (liveChat?.sessionId ?? null),
                      requestId: uuidv4(),
                      ...(sourceMessage?.sourceMessageId
                        ? {
                            reply: {
                              id: sourceMessage.sourceMessageId,
                              author: botMessageAuthorName(sourceMessage, userLabel, botLabel),
                              preview: summarizeBotQuoteText(sourceMessage, gt("Earlier message")),
                            },
                          }
                        : current?.reply
                          ? { reply: current.reply }
                          : {}),
                    },
                  });
                  inputRef.current?.focus();
                }}
                onRevealMessage={(id) =>
                  void revealReply(id).catch(() =>
                    setReplyStatus(gt("Original message is unavailable.")),
                  )
                }
                onInspect={scroll.stopFollowing}
                environmentId={env}
                messages={c.messages}
                attachmentTarget={{ ...target, environmentId: env }}
                botLabel={botLabel}
                botAvatar={botAvatar}
                viewport={viewport}
                activeRunIds={runId ? [runId] : undefined}
                activityMode={view.activityMode}
                onRetryMessage={retryOptimisticSend}
                onDismissMessage={dismissOptimisticSend}
                onReply={(message) => {
                  if (!message.sourceMessageId) return;
                  const userLabel = gt("You", { $context: "author of the user's own message" });
                  changeDraft({
                    draft: {
                      text: "",
                      sessionId: liveChat?.sessionId ?? null,
                      ...draft,
                      requestId: uuidv4(),
                      reply: {
                        id: message.sourceMessageId,
                        author: botMessageAuthorName(message, userLabel, botLabel),
                        preview: summarizeBotQuoteText(message, gt("Earlier message")),
                      },
                    },
                  });
                  inputRef.current?.focus();
                }}
                liveReplies={c.liveReplies}
              />
              {c.questions.map((question) => (
                <QuestionForm
                  key={question.id}
                  question={question}
                  disabled={!canAnswer || cmd.busy}
                  submit={(answers, id) =>
                    void cmd.run({
                      ...destination,
                      kind: "question",
                      id: question.id,
                      requestId: id,
                      answers,
                    })
                  }
                />
              ))}
              {c.approvals.map((approval) => (
                <OpenClawApprovalCard
                  key={approval.kind + approval.id}
                  approval={approval}
                  disabled={!canApprove || cmd.busy || !cmd.online}
                  onDecide={(decision) =>
                    void cmd.run({
                      ...destination,
                      kind: "approval",
                      approvalKind: approval.kind,
                      id: approval.id,
                      decision,
                      ...(approval.runId && { runId: approval.runId }),
                    })
                  }
                />
              ))}
            </>
          )}
        </ScreenScrollView>
        {c && (loadingEarlier || historyError) ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 items-center px-4"
            style={{ top: headerOverlap + 8 }}
          >
            {loadingEarlier ? (
              <View
                pointerEvents="none"
                className="flex-row items-center gap-1.5 rounded-full border border-border bg-grouped-card px-3 py-1.5 shadow-sm"
              >
                <AppActivityIndicator
                  size="small"
                  accessibilityLabel={gt("Loading…")}
                  colorClassName="accent-foreground-muted"
                />
                <AppText className="text-xs text-foreground-muted">{gt("Loading…")}</AppText>
              </View>
            ) : historyError ? (
              <View className="flex-row flex-wrap items-center justify-center gap-2 rounded-2xl border border-border bg-grouped-card px-3 py-1.5 shadow-sm">
                <AppText className="text-xs text-danger-foreground">{historyError}</AppText>
                <Button
                  size="compact"
                  tone="secondary"
                  label={gt("Retry")}
                  onPress={() => void loadEarlier()}
                />
              </View>
            ) : null}
          </View>
        ) : null}
        {scroll.showScrollToEnd ? (
          <View pointerEvents="box-none" className="absolute inset-x-0 bottom-2 items-center">
            <ControlPill
              accessibilityLabel={gt("Scroll to end")}
              icon={{ ios: "chevron.down", android: "keyboard_arrow_down" }}
              label={running ? gt("Working…") : undefined}
              variant={running ? "pill" : "circle"}
              className="border border-border bg-grouped-card shadow-sm"
              onPress={() => scroll.scrollToEnd(true)}
            />
          </View>
        ) : null}
      </View>

      <View
        className="gap-2 px-3 pt-1.5"
        style={{ paddingBottom: bottom + COMPOSER_BOTTOM_GUTTER }}
      >
        <Notice text={replyStatus} />
        {cmd.online ? (
          <Notice text={cmd.error || media.error} />
        ) : (
          <ConnectionStatusBanner
            connection={cmd.connection}
            onRetry={() => void retryEnvironment(env)}
          />
        )}

        {liveChat?.progressCard ? (
          <MobileProgressCardBanner
            env={env}
            target={target}
            card={liveChat.progressCard}
            disabled={!writable}
          />
        ) : null}

        {c && sessionId && (
          <OpenClawQueue
            chat={c}
            disabled={!chat || cmd.busy}
            change={(change, queuedSessionId) =>
              void cmd.run({
                ...target,
                sessionId: queuedSessionId ?? sessionId,
                kind: "outbox",
                change,
              })
            }
            pending={(inputId, action) =>
              void cmd.run({
                ...target,
                sessionId,
                kind: "pendingInput",
                inputId,
                action,
              })
            }
          />
        )}

        {delivery?.kind === "review" && draft && c && (
          <View className="gap-2 rounded-2xl border border-warning/30 bg-grouped-card px-3.5 py-2.5">
            <AppText className="text-xs text-foreground">
              {draft.sessionId === null
                ? gt("Confirm the session for your offline draft.")
                : gt("OpenClaw started a new session. Review your draft before sending.")}
            </AppText>
            <Button
              size="compact"
              label={gt("Use this session")}
              onPress={() =>
                changeDraft({ draft: { ...draft, sessionId: c.sessionId, requestId: uuidv4() } })
              }
            />
          </View>
        )}

        <View className="relative">
          {commandItems.length > 0 && !cmd.busy && (
            <ComposerPopoverAnchor>
              <ComposerCommandPopover
                items={commandItems}
                triggerKind="slash-command"
                isLoading={false}
                onSelect={(item) => {
                  if (item.type === "slash-command") {
                    runCommand(item.command as OpenClawComposerCommand);
                  }
                }}
              />
            </ComposerPopoverAnchor>
          )}

          <ComposerSurface
            animateLayout={false}
            style={{
              borderRadius: chrome.borderRadius,
              borderCurve: "circular",
              overflow: "hidden",
              paddingVertical: chrome.paddingVertical,
            }}
          >
            <ComposerDictationError
              error={voice.state.phase === "error" ? voice.state.error : null}
              onDismiss={voice.cancel}
            />
            {draft?.reply ? (
              <BotComposerReplyBar
                author={draft.reply.author}
                preview={draft.reply.preview}
                onReveal={() =>
                  void revealReply(draft.reply!.id).catch(() =>
                    setReplyStatus(gt("Original message is unavailable.")),
                  )
                }
                onCancel={() => {
                  const cleared = {
                    text: draft.text,
                    sessionId: draft.sessionId,
                    requestId: uuidv4(),
                  };
                  changeDraft({
                    draft:
                      editOpenClawDraft(draft, cleared) ??
                      (media.busy || media.attachments.length ? cleared : null),
                  });
                }}
              />
            ) : null}
            {media.strip}
            <View className="px-4 pt-1">
              <AppTextInput
                ref={inputRef}
                appearance="plain"
                className="min-h-10 max-h-32 py-1.5"
                multiline
                maxLength={32_000}
                value={draft?.text ?? ""}
                accessibilityLabel={gt("Message")}
                placeholder={gt("Message")}
                onChangeText={editText}
                onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
                editable={!voice.freezesEditor}
              />
            </View>

            <ComposerDictationToolbar
              showsDictation={isVoicePresented}
              onShown={focusFinish}
              onHidden={focusStart}
            >
              {isVoicePresented ? (
                <ComposerToolbarRow
                  paddingBottom={0}
                  paddingHorizontal={4}
                  paddingTop={0}
                  style={{ gap: 0 }}
                >
                  <ComposerDictationCancelAction
                    size={controlSize}
                    presentation={voicePresentation}
                    onCancel={voice.cancel}
                  />
                  <ComposerDictationStatus
                    audioLevels={voice.audioLevels}
                    elapsedSeconds={voice.elapsedSeconds}
                    phase={voice.state.phase}
                    presentation={voicePresentation}
                  />
                  <ComposerDictationPrimaryAction
                    ref={dictationFinishRef}
                    size={controlSize}
                    state={voice.state}
                    presentation={voicePresentation}
                    isAvailable={voice.isAvailable}
                    onStart={voice.start}
                    onConfirm={voice.stop}
                    onCancel={voice.cancel}
                  />
                </ComposerToolbarRow>
              ) : (
                <ComposerToolbarRow
                  paddingBottom={0}
                  paddingHorizontal={4}
                  paddingTop={0}
                  style={{ gap: 2 }}
                >
                  <View className="min-w-0 flex-1 flex-row items-center">
                    {c?.inputCapabilities?.attachments ? media.attachButton : null}
                    <OpenClawSessionControls
                      size={controlSize}
                      openPicker={picker}
                      onPickerChange={setPicker}
                      env={env}
                      agent={target}
                      sessionKey={target.sessionKey}
                      sessionId={c?.sessionId ?? null}
                      scopes={scopes}
                    />
                    <Menu
                      accessible
                      accessibilityRole="button"
                      accessibilityLabel={gt("View")}
                      actions={[
                        {
                          id: "compact",
                          title: gt("Fold tool activity"),
                          state: view.activityMode === "compact" ? "on" : "off",
                        },
                        {
                          id: "expanded",
                          title: gt("Expand tool activity"),
                          state: view.activityMode === "expanded" ? "on" : "off",
                        },
                        {
                          id: "hidden",
                          title: gt("Hide tool activity"),
                          state: view.activityMode === "hidden" ? "on" : "off",
                        },
                        {
                          id: "find",
                          title: gt("Find in conversation"),
                          image: "magnifyingglass",
                        },
                      ]}
                      onPressAction={(e) => {
                        const id = e.nativeEvent.event;
                        if (id === "find") {
                          setFindOpen(true);
                          return;
                        }
                        if (id === "compact" || id === "expanded" || id === "hidden")
                          setView({ ...view, activityMode: id });
                      }}
                    >
                      <ComposerInlineControl
                        size={controlSize}
                        icon="slider.horizontal.3"
                        label={gt("View")}
                        showChevron={false}
                      />
                    </Menu>
                  </View>

                  <View className="shrink-0 flex-row items-center">
                    <ComposerDictationStartAction
                      ref={dictationStartRef}
                      size={controlSize}
                      state={voice.state}
                      isAvailable={voice.isAvailable}
                      disabled={!chat}
                      onStart={voice.start}
                      onCancel={voice.cancel}
                    />
                    {showStop ? (
                      <ComposerActionButton
                        accessibilityLabel={gt("Stop agent")}
                        size={controlSize}
                        icon="stop.fill"
                        variant="danger"
                        disabled={!writable || cmd.busy}
                        onPress={requestStop}
                      />
                    ) : showResume ? (
                      <ComposerActionButton
                        accessibilityLabel={gt("Resume thread")}
                        size={controlSize}
                        icon="play"
                        disabled={!writable || cmd.busy}
                        onPress={resume}
                      />
                    ) : (
                      <ComposerSendAction
                        accessibilityLabel={sendPresentation.label}
                        size={controlSize}
                        presentation={sendPresentation}
                        disabled={
                          !writable ||
                          media.busy ||
                          voice.blocksSubmission ||
                          delivery?.kind !== "send"
                        }
                        onSend={send}
                      />
                    )}
                  </View>
                </ComposerToolbarRow>
              )}
            </ComposerDictationToolbar>
          </ComposerSurface>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

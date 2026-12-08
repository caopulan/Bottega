import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  editOpenClawDraft,
  openClawChatDraft,
  openClawChatViewOptions,
  openClawComposerCommandMatches,
  openClawComposerSubmission,
  openClawTurnControls,
  prepareOpenClawDraft,
  type OpenClawComposerCommand,
} from "@renaissancemind/client-runtime/openClawChat";
import { createBotReplyLookup } from "@renaissancemind/client-runtime/openClawTranscript";
import { type ActiveTurnComposerAction } from "@renaissancemind/client-runtime/state/composer-dispatch";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentAvatar,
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
import { OpenClawApprovalCard } from "./OpenClawApprovalCard";
import { useOpenClawAttachments } from "./OpenClawComposerAttachments";
import { OpenClawQueue } from "./OpenClawQueue";
import { OpenClawSessionControls } from "./OpenClawSessionControls";
import { OpenClawTranscript } from "./OpenClawTranscript";
import { Field, Loading, Notice, useOpenClawCommand, useOpenClawNavigation } from "./controls";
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
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const atEnd = useRef(true);
  const viewport = useBotTranscriptViewport(scroll);
  const [before, setBefore] = useState<string | undefined>();
  const [atLatest, setAtLatest] = useState(true);
  const q = useEnvironmentQuery(
    available
      ? serverEnvironment.openClawChat({
          environmentId: env,
          input: { ...target, limit: 60, ...(before ? { before } : {}) },
        })
      : null,
  );
  const c = q.data;
  const cmd = useOpenClawCommand(env, serverEnvironment.openClawOperate);

  const [replyLookup] = useState(createBotReplyLookup);
  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const readReplyPage = useAtomQueryRunner(serverEnvironment.openClawChat, {
    reportFailure: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release the active history lookup when its conversation unmounts
  useEffect(() => replyLookup.cancel, [replyLookup]);
  const revealReply = async (id: string) => {
    if (c?.messages.some((message) => message.sourceMessageId === id)) {
      atEnd.current = false;
      replyLookup.cancel();
      setReplyStatus(null);
      viewport.reveal(id);
      setReplyFocus(id);
      return;
    }
    setReplyStatus(gt("Finding original message…"));
    setReplyFocus(null);
    const found = await replyLookup.find(c?.earlier, async (cursor, signal) => {
      const result = await readReplyPage(
        { environmentId: env, input: { ...target, before: cursor, limit: 60 } },
        { signal },
      );
      if (result._tag !== "Success" || result.value.sessionId !== c?.sessionId) return null;
      return {
        found: result.value.messages.some((message) => message.sourceMessageId === id),
        earlier: result.value.earlier,
      };
    });
    if (found === "cancelled") return;
    if (!found?.length) {
      setReplyStatus(gt("Original message is unavailable."));
      return;
    }
    setReplyStatus(null);
    setBefore(found[found.length - 1]);
    atEnd.current = false;
    setReplyFocus(id);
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
    !before &&
    atLatest &&
    !q.error &&
    openClawAllows(scopes, "readReceipt")
      ? c?.readMarker
      : undefined;
  const markedUnreadAt = marker?.markedUnreadAt;
  const activityAt = marker?.activityAt;
  const sessionId = c?.sessionId;
  const { agentId, bindingId, sessionKey } = target;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- acknowledge the visible chat only while this screen is in the foreground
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
    !!c?.inputCapabilities?.attachments && chat && !cmd.busy && !before,
    () => {
      const current = appAtomRegistry.get(draftAtom);
      changeDraft({
        draft: { text: "", sessionId: c?.sessionId ?? null, ...current, requestId: uuidv4() },
      });
    },
    c?.inputCapabilities,
  );
  const editText = (value: string) => {
    const current = appAtomRegistry.get(draftAtom);
    const next = {
      ...current,
      text: value,
      sessionId: current ? current.sessionId : (c?.sessionId ?? null),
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
    disabled: !chat || cmd.busy || !!before,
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
  const delivery = prepareOpenClawDraft(draft, c, media.attachments);
  const { runId, running, canSteer, canResume } = openClawTurnControls(c);
  const hasContent = Boolean(draft?.text.trim() || media.attachments.length);
  const showStop = runId !== null && !hasContent;
  const showResume = canResume && !hasContent;
  const writable = chat && !q.error && !before;
  const destination = { ...target, ...(sessionId && { sessionId }) };
  const stopTarget = runId && JSON.stringify([scopeKey, sessionId, runId]);
  const confirmedStopTarget = useRef<string | null>(null);
  const stop = useStableCallback((expected: string) => {
    if (!writable || cmd.busy || !runId || stopTarget !== expected) return;
    confirmedStopTarget.current = expected;
    void cmd.run({ ...destination, kind: "stop", runId });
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
  const send = (followUp?: ActiveTurnComposerAction) => {
    if (voice.blocksSubmission) return;
    const shortcut = commands.find((command) => draft?.text.trim() === "/" + command);
    if (shortcut) {
      runCommand(shortcut);
      return;
    }
    if (!writable || media.busy || delivery?.kind !== "send") return;
    const mode = running
      ? canSteer
        ? (followUp ?? sendPresentation.action ?? "queue")
        : "queue"
      : "auto";
    const command = openClawComposerSubmission(
      target,
      delivery,
      mode,
      c?.inputCapabilities?.queue === true,
    );
    void cmd.run(command, () => {
      media.clear();
      changeDraft({ draft: null, expectedRequest: delivery.requestId });
      atEnd.current = true;
    });
  };

  const followLatest = () => {
    viewport.refresh();
    if (atEnd.current && !before) scroll.current?.scrollToEnd({ animated: false });
  };

  const controlSize = chrome.usesLargeControls ? "large" : "regular";

  return (
    <KeyboardAvoidingView
      className="flex-1"
      automaticOffset
      enabled={Platform.OS === "ios"}
      behavior="padding"
    >
      <ScreenScrollView
        ref={scroll}
        className="flex-1"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="never"
        contentContainerClassName="gap-3 px-4 pb-3"
        contentContainerStyle={{ paddingTop: headerOverlap + 12 }}
        scrollIndicatorInsets={{ top: headerOverlap }}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent: e }) => {
          const latest = viewport.onScroll(e);
          if (latest !== null) {
            atEnd.current = latest;
            setAtLatest(latest);
          }
        }}
        onLayout={followLatest}
        onContentSizeChange={followLatest}
      >
        <Notice text={connectionNotice} />
        {available && !c && <Loading error={q.error} retry={q.refresh} />}
        {c && (
          <>
            {c.earlier && (
              <Button
                label={gt("Earlier messages")}
                onPress={() => {
                  setBefore(c.earlier ?? undefined);
                  scroll.current?.scrollTo({ y: 0, animated: false });
                }}
              />
            )}
            {before && (
              <Button
                label={gt("Latest messages")}
                onPress={() => {
                  atEnd.current = true;
                  setBefore(undefined);
                }}
              />
            )}
            {!c.messages.length && !c.active && <Notice text={gt("No messages yet.")} />}
            <OpenClawTranscript
              focusMessageId={replyFocus}
              onRevealMessage={(id) =>
                void revealReply(id).catch(() =>
                  setReplyStatus(gt("Original message is unavailable.")),
                )
              }
              onInspect={() => {
                atEnd.current = false;
              }}
              environmentId={env}
              messages={c.messages}
              attachmentTarget={{ ...target, environmentId: env }}
              botLabel={botLabel}
              botAvatar={botAvatar}
              viewport={viewport}
              activeRunIds={!before && runId ? [runId] : undefined}
              activityMode={view.activityMode}
              layout={view.layout}
              onReply={(message) => {
                if (!message.sourceMessageId) return;
                if (before !== undefined) setBefore(undefined);
                changeDraft({
                  draft: {
                    text: "",
                    sessionId: c?.sessionId ?? null,
                    ...draft,
                    requestId: uuidv4(),
                    reply: { id: message.sourceMessageId, preview: message.text.slice(0, 120) },
                  },
                });
              }}
              liveReplies={before ? undefined : c.liveReplies}
            />
            {!before && (
              <>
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
          </>
        )}
      </ScreenScrollView>

      <View
        className="gap-2 px-3 pt-1.5"
        style={{ paddingBottom: bottom + COMPOSER_BOTTOM_GUTTER }}
      >
        <Notice text={replyStatus} />
        <Notice text={cmd.online ? cmd.error || media.error : gt("Environment offline")} />

        {c && sessionId && !before && (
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

        {draft?.reply && (
          <View className="flex-row items-center gap-2 rounded-2xl border border-border-subtle bg-grouped-card px-3.5 py-2">
            <SymbolView
              name="arrow.uturn.backward"
              size={13}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
            <AppText numberOfLines={1} className="min-w-0 flex-1 text-xs text-foreground-muted">
              {gt("Replying to {message}", { message: draft.reply.preview })}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Cancel reply")}
              hitSlop={8}
              className="size-7 items-center justify-center active:opacity-70"
              onPress={() =>
                changeDraft({
                  draft: { text: draft.text, sessionId: draft.sessionId, requestId: uuidv4() },
                })
              }
            >
              <SymbolView
                name="xmark"
                size={12}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            </Pressable>
          </View>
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
            {media.strip}
            <View className="px-4 pt-1">
              <AppTextInput
                appearance="plain"
                className="min-h-10 max-h-32 py-1.5"
                multiline
                maxLength={32_000}
                value={draft?.text ?? ""}
                accessibilityLabel={gt("Message")}
                placeholder={gt("Message")}
                onChangeText={editText}
                onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
                editable={!cmd.busy && !voice.freezesEditor}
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
                          id: "bubbles",
                          title: gt("Chat bubbles"),
                          state: view.layout === "bubbles" ? "on" : "off",
                        },
                        {
                          id: "document",
                          title: gt("Document layout"),
                          state: view.layout === "document" ? "on" : "off",
                        },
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
                      ]}
                      onPressAction={(e) => {
                        const id = e.nativeEvent.event;
                        if (id === "bubbles" || id === "document") setView({ ...view, layout: id });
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
                      disabled={!chat || cmd.busy}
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
                    ) : cmd.busy ? (
                      <View className="size-[44px] items-center justify-center">
                        <AppActivityIndicator
                          accessibilityLabel={gt("Sending…")}
                          colorClassName="accent-foreground-muted"
                        />
                      </View>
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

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
import { resolveComposerDispatchMode } from "@renaissancemind/client-runtime/state/composer-dispatch";
import type {
  OpenClawAgentAvatar,
  OpenClawChat,
  OpenClawQuestion,
} from "@renaissancemind/contracts";
import { openClawAllows } from "@renaissancemind/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ChevronLeftIcon,
  CircleAlertIcon,
  CornerUpLeftIcon,
  MessageCircleQuestionIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { composerRequiresModifier, composerSubmissionIntentForKey } from "~/composer-logic";
import { useClientSettings } from "~/hooks/useSettings";
import { useSoftwareKeyboardOpen } from "~/hooks/useSoftwareKeyboardOpen";
import { useTheme } from "~/hooks/useTheme";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { getDocumentActivity, subscribeDocumentActivity } from "~/lib/documentActivity";
import { observeResize } from "~/lib/observeResize";
import { isMacPlatform, randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  TextFieldSpeechControls,
  TextFieldSpeechPreview,
  useTextFieldSpeech,
} from "~/speech/useTextFieldSpeech";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { ComposerBanner } from "../../chat/ComposerBanner";
import {
  ComposerCommandMenu,
  composerSuggestionOptionId,
  type ComposerCommandItem,
} from "../../chat/ComposerCommandMenu";
import { DeferredComposerCommandMenuLayer } from "../../chat/ComposerCommandMenuLayer";
import { ComposerControl } from "../../chat/ComposerControl";
import { ComposerPrimaryActions } from "../../chat/ComposerPrimaryActions";
import { ComposerSurface } from "../../chat/ComposerSurface";
import { useComposerMenuProps } from "../../chat/composerEventScope";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import { Textarea } from "../../ui/textarea";
import { OpenClawApprovalCard } from "./OpenClawApprovalCard";
import { useOpenClawAttachments } from "./OpenClawComposerAttachments";
import { OpenClawQueue } from "./OpenClawQueue";
import { OpenClawSessionControls } from "./OpenClawSessionControls";
import { OpenClawTranscript } from "./OpenClawTranscript";
import { agentSearch, ClawNotice, useClawMutation, type AgentTarget } from "./shared";

type Target = AgentTarget & { sessionKey: string; scopes: readonly string[] };
type Live = typeof OpenClawChat.Type;
type Question = typeof OpenClawQuestion.Type;

function ClawQuestionForm({
  target,
  question,
  sessionId,
  attached = false,
}: {
  target: Target;
  question: Question;
  sessionId: string | null;
  attached?: boolean;
}) {
  const gt = useGT();
  const action = useClawMutation(target.env, serverEnvironment.openClawOperate);
  const [expanded, setExpanded] = useState(true);
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [requestId, setRequestId] = useState(randomUUID);
  const answers = Object.fromEntries(
    question.prompts.map((p) => [
      p.id,
      [...(choices[p.id] ?? []), ...(texts[p.id]?.trim() ? [texts[p.id]!.trim()] : [])],
    ]),
  );
  const firstPrompt = question.prompts[0];
  const headerTitle = firstPrompt?.header || firstPrompt?.text || gt("Send answers");

  const body = (
    <form
      className="grid gap-3 pt-2 pb-1 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void action.submit({
          kind: "question",
          ...target.agent,
          sessionKey: target.sessionKey,
          ...(sessionId ? { sessionId } : {}),
          id: question.id,
          answers,
          requestId,
        });
      }}
    >
      {question.prompts.map((p) => (
        <fieldset key={p.id} className="grid gap-2" disabled={action.busy}>
          <legend className="mb-0.5 font-medium text-foreground text-xs">
            {p.header || p.text}
          </legend>
          {p.header && <p className="text-muted-foreground text-xs">{p.text}</p>}
          {p.options.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {p.options.map((option, optionIndex) => {
                const selected = choices[p.id] ?? [];
                const checked = selected.includes(option);
                return (
                  <Button
                    key={option}
                    size="xs"
                    type="button"
                    aria-pressed={checked}
                    variant={checked ? "secondary" : "outline"}
                    onClick={() => {
                      setChoices({
                        ...choices,
                        [p.id]: checked
                          ? selected.filter((v) => v !== option)
                          : p.multiple
                            ? [...selected, option]
                            : [option],
                      });
                      if (!p.multiple) setTexts({ ...texts, [p.id]: "" });
                      setRequestId(randomUUID());
                    }}
                  >
                    {optionIndex < 9 ? (
                      <span className="font-mono text-2xs text-muted-foreground">
                        {optionIndex + 1}
                      </span>
                    ) : null}
                    {option}
                  </Button>
                );
              })}
            </div>
          )}
          {(p.allowText || p.options.length === 0) && (
            <Input
              type={p.secret ? "password" : "text"}
              autoComplete="off"
              aria-label={p.text}
              size="sm"
              maxLength={8192}
              value={texts[p.id] ?? ""}
              onChange={(e) => {
                setTexts({ ...texts, [p.id]: e.target.value });
                if (!p.multiple) setChoices({ ...choices, [p.id]: [] });
                setRequestId(randomUUID());
              }}
            />
          )}
        </fieldset>
      ))}
      <ClawNotice message={action.error} />
      <div className="flex justify-end">
        <Button
          type="submit"
          size="xs"
          disabled={
            !action.allowed ||
            !openClawAllows(target.scopes, "question") ||
            action.busy ||
            question.prompts.some((p) => !p.allowEmpty && !answers[p.id]?.length)
          }
        >
          {gt("Send answers")}
        </Button>
      </div>
    </form>
  );

  if (!attached) {
    return (
      <ComposerBanner.Root detached density="spacious">
        {body}
      </ComposerBanner.Root>
    );
  }

  return (
    <ComposerBanner.Attachment>
      <ComposerBanner.Root density="comfortable">
        <ComposerBanner.Row
          render={<button type="button" aria-expanded={expanded} />}
          onClick={() => setExpanded(!expanded)}
        >
          <ComposerBanner.Icon>
            <MessageCircleQuestionIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            <span className="truncate font-medium text-foreground">{headerTitle}</span>
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <ComposerBanner.ToggleIcon expanded={expanded} />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
        {expanded ? <ComposerBanner.Body className="pe-3 pb-1">{body}</ComposerBanner.Body> : null}
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}

export function ClawAttention({
  target,
  chat,
  includeQuestions = true,
}: {
  target: Target;
  chat: Live;
  includeQuestions?: boolean;
}) {
  const action = useClawMutation(target.env, serverEnvironment.openClawOperate);
  const session = {
    ...target.agent,
    sessionKey: target.sessionKey,
    ...(chat.sessionId ? { sessionId: chat.sessionId } : {}),
  };
  return (
    <>
      {chat.approvals.map((approval) => (
        <OpenClawApprovalCard
          key={approval.kind + approval.id}
          approval={approval}
          disabled={
            action.busy ||
            !action.allowed ||
            !action.online ||
            !openClawAllows(target.scopes, "approval")
          }
          onDecide={(decision) =>
            void action.submit({
              ...session,
              kind: "approval",
              approvalKind: approval.kind,
              id: approval.id,
              decision,
              ...(approval.runId && { runId: approval.runId }),
            })
          }
        />
      ))}
      {includeQuestions &&
        chat.questions.map((q) => (
          <ClawQuestionForm key={q.id} target={target} question={q} sessionId={chat.sessionId} />
        ))}
    </>
  );
}

export function OpenClawChatView(
  target: Target & {
    viewing: boolean;
    botLabel: string;
    botAvatar?: OpenClawAgentAvatar | undefined;
  },
) {
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const composerFloatingLayerProps = useComposerMenuProps();
  const commandListId = useId();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const followUpBehavior = useClientSettings((settings) => settings.followUpBehavior);
  const softwareKeyboard = useSoftwareKeyboardOpen();
  const { env, agent, sessionKey } = target;
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const live = useEnvironmentQuery(
    serverEnvironment.openClawChat({
      environmentId: env,
      input: { ...agent, sessionKey, limit: 60 },
    }),
  );
  const history = useEnvironmentQuery(
    before
      ? serverEnvironment.openClawChat({
          environmentId: env,
          input: { ...agent, sessionKey, before, limit: 60 },
        })
      : null,
  );
  const current = before ? history : live;
  const chat = live.data;
  const shown = current.data;

  const scrolling = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [replyLookup] = useState(createBotReplyLookup);
  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const readReplyPage = useAtomQueryRunner(serverEnvironment.openClawChat, {
    reportFailure: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release the active history lookup when its conversation unmounts
  useEffect(() => replyLookup.cancel, [replyLookup]);
  const revealReply = async (id: string) => {
    if (shown?.messages.some((message) => message.sourceMessageId === id)) {
      following.current = false;
      replyLookup.cancel();
      setReplyStatus(null);
      scrolling.current
        ?.querySelector<HTMLElement>('[data-bot-source="' + CSS.escape(id) + '"]')
        ?.scrollIntoView({ block: "center", behavior: "instant" });
      setReplyFocus(id);
      return;
    }
    setReplyStatus(gt("Finding original message…"));
    setReplyFocus(null);
    const found = await replyLookup.find(shown?.earlier, async (cursor, signal) => {
      const result = await readReplyPage(
        { environmentId: env, input: { ...agent, sessionKey, before: cursor, limit: 60 } },
        { signal },
      );
      if (result._tag !== "Success" || result.value.sessionId !== shown?.sessionId) return null;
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
    setPages((previous) => [...previous, ...found]);
    following.current = false;
    setReplyFocus(id);
  };
  const draftAtom = openClawChatDraft(env, { ...agent, sessionKey });
  const [draft, changeDraft] = useAtom(draftAtom);
  const navigate = useNavigate();
  const controlsAvailable =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [picker, setPicker] = useState<"model" | "effort" | "context" | null>(null);
  const [composerAnchor, setComposerAnchor] = useState<HTMLDivElement | null>(null);
  const [highlightedCommandId, setHighlightedCommandId] = useState<string | null>(null);
  const [dismissedCommandQuery, setDismissedCommandQuery] = useState<string | null>(null);
  const textField = useRef<HTMLTextAreaElement>(null);
  const scopeKey = JSON.stringify([env, agent.bindingId, agent.agentId, sessionKey]);
  const [view, setView] = useAtom(openClawChatViewOptions(scopeKey));
  const action = useClawMutation(env, serverEnvironment.openClawOperate);
  const media = useOpenClawAttachments(
    env,
    scopeKey,
    !!chat?.inputCapabilities?.attachments &&
      action.allowed &&
      action.online &&
      !action.busy &&
      openClawAllows(target.scopes, "chat"),
    () => {
      const current = appAtomRegistry.get(draftAtom);
      changeDraft({
        draft: {
          text: "",
          sessionId: chat?.sessionId ?? null,
          ...current,
          requestId: randomUUID(),
        },
      });
    },
    chat?.inputCapabilities,
  );
  const text = draft?.text ?? "";
  const editText = (value: string) => {
    const current = appAtomRegistry.get(draftAtom);
    const next = {
      ...current,
      text: value,
      sessionId: current ? current.sessionId : (chat?.sessionId ?? null),
      requestId: randomUUID(),
    };
    changeDraft({
      draft:
        editOpenClawDraft(current, next) ?? (media.busy || media.attachments.length ? next : null),
    });
  };
  const speech = useTextFieldSpeech({
    offerSetup: true,
    environmentId: env,
    ownerKey: scopeKey,
    text,
    textareaRef: textField,
    onTextChange: editText,
    disabled:
      !action.allowed || !action.online || action.busy || !openClawAllows(target.scopes, "chat"),
  });
  const commands =
    media.attachments.length || media.busy
      ? []
      : openClawComposerCommandMatches(text, controlsAvailable);
  const commandItems: ComposerCommandItem[] = commands.map((command) => ({
    id: `openclaw-command:${command}`,
    type: "openclaw-command",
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
  const commandMenuOpen = commandItems.length > 0 && dismissedCommandQuery !== text;
  const activeCommandId =
    highlightedCommandId && commandItems.some((item) => item.id === highlightedCommandId)
      ? highlightedCommandId
      : (commandItems[0]?.id ?? null);

  const runCommand = (command: OpenClawComposerCommand) => {
    if (action.busy || !action.allowed || !action.online) return;
    setDismissedCommandQuery(null);
    setHighlightedCommandId(null);
    if (command === "new") {
      void action.submit(
        { kind: "create", ...agent, requestId: draft?.requestId ?? randomUUID() },
        (receipt) => {
          if (draft) changeDraft({ draft: null, expectedRequest: draft.requestId });
          void navigate({ to: "/bots", search: agentSearch(target, receipt.sessionKey) });
        },
      );
    } else {
      setPicker(command === "compact" ? "context" : command);
      if (draft) changeDraft({ draft: null, expectedRequest: draft.requestId });
    }
  };
  const delivery = prepareOpenClawDraft(draft, chat, media.attachments);
  const sessionChanged = delivery?.kind === "review";
  const [atLatest, setAtLatest] = useState(true);
  const windowActivity = useSyncExternalStore(subscribeDocumentActivity, getDocumentActivity);
  const markRead = useAtomCommand(serverEnvironment.openClawOperate, { reportFailure: false });
  const sessionId = chat?.sessionId;
  const marker =
    target.viewing &&
    !before &&
    atLatest &&
    windowActivity.visible &&
    windowActivity.focused &&
    action.allowed &&
    action.online &&
    !live.error &&
    openClawAllows(target.scopes, "readReceipt")
      ? chat?.readMarker
      : undefined;
  const markedUnreadAt = marker?.markedUnreadAt;
  const activityAt = marker?.activityAt;
  const { agentId, bindingId } = agent;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- acknowledge only the unread snapshot visible in this window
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
  const transcript = useRef<HTMLDivElement>(null);
  const streaming = before === undefined ? chat?.liveReplies : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the live transcript at its tail only while the reader follows it
  useLayoutEffect(() => {
    const scroll = scrolling.current;
    const body = transcript.current;
    if (before || !scroll || !body) return;
    const follow = () => {
      if (following.current) scroll.scrollTop = scroll.scrollHeight;
    };
    follow();
    return observeResize(body, follow);
  }, [before]);
  const canCompose = openClawAllows(target.scopes, "chat") && action.allowed && chat !== null;
  const writable = canCompose && action.online && !live.error;
  const { runId, running, canSteer, canResume } = openClawTurnControls(chat);
  const hasContent = text.trim().length > 0 || media.attachments.length > 0;
  const currentSession = { ...agent, sessionKey };
  const stop = () => {
    if (!writable || action.busy || !runId) return;
    void action.submit({
      ...currentSession,
      kind: "stop",
      ...(sessionId && { sessionId }),
      runId,
    });
  };
  const resume = () => {
    if (!writable || action.busy || !sessionId || !canResume) return;
    void action.submit({
      ...currentSession,
      kind: "outbox",
      sessionId,
      change: { action: "resume" },
    });
  };
  const send = (alternateModifier = false) => {
    if (speech.blocksSubmission) return;
    const shortcut = commands.find((command) => text.trim() === "/" + command);
    if (shortcut) {
      runCommand(shortcut);
      return;
    }
    if (!writable || media.busy || delivery?.kind !== "send") return;
    const mode = resolveComposerDispatchMode({
      running,
      canSteer,
      activeTurnDefault: followUpBehavior,
      alternateModifier,
    });
    const input = openClawComposerSubmission(
      currentSession,
      delivery,
      mode,
      chat?.inputCapabilities?.queue === true,
    );
    void action.submit(input, () => {
      media.clear();
      changeDraft({ draft: null, expectedRequest: delivery.requestId });
      setPages([]);
      following.current = true;
    });
  };
  const shortcutContext = {
    editableFocus: true,
    composerFocus: true,
    draftThreadRoute: false,
    turnRunning: running,
    composerEmpty: !hasContent,
    composerRequiresModifier: composerRequiresModifier(sendShortcut, text),
  };
  const composerError = action.error || media.error;

  return (
    <div className="flex min-h-0 flex-1 flex-col" onDragOver={media.dragOver} onDrop={media.drop}>
      <div
        ref={scrolling}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-both"
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80;
          setAtLatest(following.current);
        }}
      >
        <div
          ref={transcript}
          className="mx-auto grid w-full min-w-0 max-w-(--chat-content-max-width) gap-3 px-3 py-4 sm:px-5"
        >
          <div className="flex items-center justify-between gap-1">
            {shown?.earlier && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  if (shown.earlier) {
                    setPages([...pages, shown.earlier]);
                    scrolling.current?.scrollTo({ top: 0 });
                  }
                }}
              >
                <ChevronLeftIcon />
                {gt("Earlier messages")}
              </Button>
            )}
            {before && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  following.current = true;
                  setPages(pages.slice(0, -1));
                }}
              >
                <ArrowDownIcon />
                {gt("Newer messages")}
              </Button>
            )}
          </div>
          <ClawNotice message={replyStatus} />
          <ClawNotice
            message={current.error || (!shown && current.isPending ? gt("Loading…") : null)}
          />
          {shown && (
            <OpenClawTranscript
              focusMessageId={replyFocus}
              onRevealMessage={(id) =>
                void revealReply(id).catch(() =>
                  setReplyStatus(gt("Original message is unavailable.")),
                )
              }
              onInspect={() => {
                following.current = false;
              }}
              messages={shown.messages}
              attachmentTarget={{
                ...target.agent,
                sessionKey: target.sessionKey,
                environmentId: target.env,
              }}
              liveReplies={streaming}
              botLabel={target.botLabel}
              botAvatar={target.botAvatar}
              activeRunIds={!before && runId ? [runId] : undefined}
              layout={view.layout}
              activityMode={view.activityMode}
              onReply={(message) => {
                if (!message.sourceMessageId) return;
                if (before !== undefined) setPages([]);
                changeDraft({
                  draft: {
                    text,
                    sessionId: chat?.sessionId ?? null,
                    ...draft,
                    requestId: randomUUID(),
                    reply: { id: message.sourceMessageId, preview: message.text.slice(0, 120) },
                  },
                });
              }}
            />
          )}
          {!before && chat && (
            <ClawAttention target={target} chat={chat} includeQuestions={false} />
          )}
          {shown && !shown.messages.length && !streaming?.length && !before && !chat?.active && (
            <ClawNotice message={gt("No messages yet.")} />
          )}
        </div>
      </div>

      <form
        onPaste={media.paste}
        data-chat-composer-form="true"
        className="mx-auto grid w-full max-w-(--chat-content-max-width) gap-2 px-3 pb-3 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {chat && sessionId && (
          <OpenClawQueue
            chat={chat}
            disabled={!writable || action.busy}
            change={(change, queuedSessionId) =>
              void action.submit({
                ...agent,
                sessionKey,
                sessionId: queuedSessionId ?? sessionId,
                kind: "outbox",
                change,
              })
            }
            pending={(inputId, kind) =>
              void action.submit({
                ...agent,
                sessionKey,
                sessionId,
                kind: "pendingInput",
                inputId,
                action: kind,
              })
            }
          />
        )}

        <div className="flex min-w-0 flex-col">
          {composerError ? (
            <ComposerBanner.Attachment>
              <ComposerBanner.Root variant="error">
                <ComposerBanner.Row>
                  <ComposerBanner.Icon>
                    <CircleAlertIcon className="text-error" />
                  </ComposerBanner.Icon>
                  <ComposerBanner.Content>
                    <span role="alert" className="truncate text-error-foreground">
                      {composerError}
                    </span>
                  </ComposerBanner.Content>
                  {media.error && !action.error ? (
                    <ComposerBanner.Actions>
                      <ComposerBanner.Dismiss
                        type="button"
                        aria-label={gt("Dismiss")}
                        onClick={media.clearError}
                      />
                    </ComposerBanner.Actions>
                  ) : null}
                </ComposerBanner.Row>
              </ComposerBanner.Root>
            </ComposerBanner.Attachment>
          ) : null}

          {sessionChanged && draft && chat ? (
            <ComposerBanner.Attachment>
              <ComposerBanner.Root variant="warning">
                <ComposerBanner.Row layout="wrap-actions">
                  <ComposerBanner.Icon>
                    <CircleAlertIcon className="text-warning" />
                  </ComposerBanner.Icon>
                  <ComposerBanner.Content>
                    <span className="min-w-0 truncate text-foreground">
                      {draft.sessionId === null
                        ? gt("Confirm the session for your offline draft.")
                        : gt("OpenClaw started a new session. Review your draft before sending.")}
                    </span>
                  </ComposerBanner.Content>
                  <ComposerBanner.Actions>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        changeDraft({
                          draft: { ...draft, sessionId: chat.sessionId, requestId: randomUUID() },
                        })
                      }
                    >
                      {gt("Use this session")}
                    </Button>
                  </ComposerBanner.Actions>
                </ComposerBanner.Row>
              </ComposerBanner.Root>
            </ComposerBanner.Attachment>
          ) : null}

          {!before &&
            chat?.questions.map((q) => (
              <ClawQuestionForm
                key={q.id}
                target={target}
                question={q}
                sessionId={chat.sessionId}
                attached
              />
            ))}

          {draft?.reply ? (
            <ComposerBanner.Attachment>
              <ComposerBanner.Root>
                <ComposerBanner.Row>
                  <ComposerBanner.Icon>
                    <CornerUpLeftIcon />
                  </ComposerBanner.Icon>
                  <ComposerBanner.Content>
                    <span className="truncate text-muted-foreground">
                      {gt("Replying to {message}", { message: draft.reply.preview })}
                    </span>
                  </ComposerBanner.Content>
                  <ComposerBanner.Actions>
                    <ComposerBanner.Dismiss
                      type="button"
                      aria-label={gt("Cancel reply")}
                      onClick={() =>
                        changeDraft({
                          draft: { text, sessionId: draft.sessionId, requestId: randomUUID() },
                        })
                      }
                    />
                  </ComposerBanner.Actions>
                </ComposerBanner.Row>
              </ComposerBanner.Root>
            </ComposerBanner.Attachment>
          ) : null}

          <ComposerSurface.Shell>
            <ComposerSurface.Host>
              <ComposerSurface.Main>
                <div
                  ref={setComposerAnchor}
                  data-chat-composer-surface
                  className="px-2 py-2 text-sm"
                >
                  <DeferredComposerCommandMenuLayer open={commandMenuOpen} anchor={composerAnchor}>
                    <ComposerCommandMenu
                      listId={commandListId}
                      items={commandItems}
                      resolvedTheme={resolvedTheme}
                      isLoading={false}
                      triggerKind="slash-command"
                      listboxLabel={gt("Commands")}
                      activeItemId={activeCommandId}
                      onHighlightedItemChange={setHighlightedCommandId}
                      onSelect={(item) => {
                        if (item.type === "openclaw-command") {
                          runCommand(item.command as OpenClawComposerCommand);
                        }
                      }}
                    />
                  </DeferredComposerCommandMenuLayer>
                  {media.strip}
                  <div className="px-1 pb-1.5">
                    <Textarea
                      ref={textField}
                      unstyled
                      className="block w-full [&_textarea]:field-sizing-content [&_textarea]:max-h-36 [&_textarea]:resize-none"
                      aria-label={gt("Message")}
                      aria-controls={commandMenuOpen ? commandListId : undefined}
                      aria-activedescendant={
                        commandMenuOpen && activeCommandId
                          ? composerSuggestionOptionId(commandListId, activeCommandId)
                          : undefined
                      }
                      maxLength={32000}
                      rows={2}
                      placeholder={gt("Message this assistant…")}
                      value={text}
                      disabled={action.busy || !canCompose || speech.freezesEditor}
                      onChange={(e) => editText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (commandMenuOpen && commandItems.length > 0) {
                          const activeIndex = Math.max(
                            0,
                            commandItems.findIndex((item) => item.id === activeCommandId),
                          );
                          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                            e.preventDefault();
                            const step = e.key === "ArrowDown" ? 1 : -1;
                            const next =
                              commandItems[
                                (activeIndex + step + commandItems.length) % commandItems.length
                              ];
                            if (next) setHighlightedCommandId(next.id);
                            return;
                          }
                          if (
                            (e.key === "Tab" || e.key === "Enter") &&
                            !e.shiftKey &&
                            !e.altKey &&
                            !e.ctrlKey &&
                            !e.metaKey
                          ) {
                            const chosen = commandItems[activeIndex];
                            if (chosen?.type === "openclaw-command") {
                              e.preventDefault();
                              runCommand(chosen.command as OpenClawComposerCommand);
                              return;
                            }
                          }
                          if (e.key === "Escape") {
                            e.preventDefault();
                            setDismissedCommandQuery(text);
                            return;
                          }
                        }
                        if (
                          writable &&
                          runId &&
                          resolveShortcutCommand(e.nativeEvent, keybindings, {
                            context: shortcutContext,
                          }) === "thread.stop"
                        ) {
                          e.preventDefault();
                          if (!e.repeat) stop();
                          return;
                        }
                        const intent = composerSubmissionIntentForKey({
                          event: e.nativeEvent,
                          keybindings,
                          context: shortcutContext,
                          isSoftwareKeyboardOpen: softwareKeyboard,
                          isDraftThread: false,
                          isRunning: running,
                          sendShortcut,
                          prompt: text,
                        });
                        if (intent === "foreground" || intent === "alternate") {
                          e.preventDefault();
                          if (canResume && !hasContent) resume();
                          else send(intent === "alternate");
                        }
                      }}
                    />
                  </div>
                  <TextFieldSpeechPreview preview={speech.preview} />
                  <div className="flex min-w-0 items-center gap-1.5 px-0.5">
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      {chat?.inputCapabilities?.attachments ? media.attachButton : null}
                      <OpenClawSessionControls
                        openPicker={picker}
                        onPickerChange={setPicker}
                        env={env}
                        agent={agent}
                        sessionKey={sessionKey}
                        sessionId={chat?.sessionId ?? null}
                        scopes={target.scopes}
                      />
                      <Menu>
                        <MenuTrigger render={<ComposerControl size="xs" />} aria-label={gt("View")}>
                          <SlidersHorizontalIcon data-composer-control-icon className="size-3.5" />
                          <span
                            data-composer-control-label
                            className="@max-[460px]/composer-surface:hidden"
                          >
                            {gt("View")}
                          </span>
                        </MenuTrigger>
                        <MenuPopup align="start" side="top" {...composerFloatingLayerProps}>
                          <MenuGroup>
                            <MenuGroupLabel>{gt("Layout")}</MenuGroupLabel>
                            <MenuRadioGroup
                              value={view.layout}
                              onValueChange={(nextLayout) => {
                                if (nextLayout === "bubbles" || nextLayout === "document") {
                                  setView({ ...view, layout: nextLayout });
                                }
                              }}
                            >
                              <MenuRadioItem value="bubbles">
                                {gt("Chat bubbles")}
                                <MenuRadioItemIndicator />
                              </MenuRadioItem>
                              <MenuRadioItem value="document">
                                {gt("Document layout")}
                                <MenuRadioItemIndicator />
                              </MenuRadioItem>
                            </MenuRadioGroup>
                          </MenuGroup>
                          <MenuSeparator />
                          <MenuGroup>
                            <MenuGroupLabel>{gt("Tool activity")}</MenuGroupLabel>
                            <MenuRadioGroup
                              value={view.activityMode}
                              onValueChange={(nextMode) => {
                                if (
                                  nextMode === "compact" ||
                                  nextMode === "expanded" ||
                                  nextMode === "hidden"
                                ) {
                                  setView({ ...view, activityMode: nextMode });
                                }
                              }}
                            >
                              <MenuRadioItem value="compact">
                                {gt("Fold tool activity")}
                                <MenuRadioItemIndicator />
                              </MenuRadioItem>
                              <MenuRadioItem value="expanded">
                                {gt("Expand tool activity")}
                                <MenuRadioItemIndicator />
                              </MenuRadioItem>
                              <MenuRadioItem value="hidden">
                                {gt("Hide tool activity")}
                                <MenuRadioItemIndicator />
                              </MenuRadioItem>
                            </MenuRadioGroup>
                          </MenuGroup>
                        </MenuPopup>
                      </Menu>
                    </div>
                    <div className="flex max-w-[58%] min-w-0 shrink-0 items-center gap-1.5">
                      <TextFieldSpeechControls
                        speech={speech}
                        disabled={!writable || action.busy}
                        showPreview={false}
                      />
                      <ComposerPrimaryActions
                        key={sessionId ?? scopeKey}
                        compact={false}
                        canOperateThread={writable}
                        isRunning={running}
                        canInterrupt={runId !== null}
                        runId={runId}
                        followUpBehavior={followUpBehavior}
                        canSteer={canSteer}
                        alternateShortcutLabel={shortcutLabelForCommand(
                          keybindings,
                          "composer.sendAlternate",
                          { context: shortcutContext },
                        )}
                        isSendBusy={action.busy || media.busy || speech.blocksSubmission}
                        sendDisabledReason={null}
                        isEnvironmentUnavailable={!action.online}
                        isPreparingWorktree={false}
                        hasSendableContent={delivery?.kind === "send"}
                        canResume={canResume && !hasContent}
                        preserveComposerFocusOnPointerDown={softwareKeyboard}
                        onSubmitMessage={(event) => {
                          event.preventDefault();
                          send(isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey);
                        }}
                        onResume={resume}
                        onInterrupt={stop}
                      />
                    </div>
                  </div>
                </div>
              </ComposerSurface.Main>
            </ComposerSurface.Host>
          </ComposerSurface.Shell>
        </div>
      </form>
    </div>
  );
}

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
import { resolveComposerDispatchMode } from "@renaissancemind/client-runtime/state/composer-dispatch";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@renaissancemind/client-runtime/state/runtime";
import type {
  OpenClawAgentAvatar,
  OpenClawChat,
  OpenClawProgressCard,
  OpenClawQuestion,
} from "@renaissancemind/contracts";
import { openClawAllows } from "@renaissancemind/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleDotIcon,
  CircleIcon,
  ListChecksIcon,
  MessageCircleQuestionIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from "react";

import { composerRequiresModifier, composerSubmissionIntentForKey } from "~/composer-logic";
import { useClientSettings } from "~/hooks/useSettings";
import { useSoftwareKeyboardOpen } from "~/hooks/useSoftwareKeyboardOpen";
import { useTheme } from "~/hooks/useTheme";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { getDocumentActivity, subscribeDocumentActivity } from "~/lib/documentActivity";
import { cn, isMacPlatform, randomUUID } from "~/lib/utils";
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
import { AssistantMessageBody } from "../../chat/AssistantMessageBody";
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
import { ScrollToEndButton } from "../../chat/TimelineOverlays";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import { Spinner } from "../../ui/spinner";
import { Textarea } from "../../ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { BotComposerReplyBanner } from "./BotComposerReplyBanner";
import { OpenClawApprovalCard } from "./OpenClawApprovalCard";
import { useOpenClawAttachments } from "./OpenClawComposerAttachments";
import { OpenClawQueue } from "./OpenClawQueue";
import { OpenClawSessionControls } from "./OpenClawSessionControls";
import { OpenClawTranscript } from "./OpenClawTranscript";
import { agentSearch, ClawNotice, useClawMutation, type AgentTarget } from "./shared";
import { useBotTranscriptScroll } from "./useBotTranscriptScroll";

type Target = AgentTarget & { sessionKey: string; scopes: readonly string[] };
type Live = typeof OpenClawChat.Type;
type Question = typeof OpenClawQuestion.Type;

function ClawQuestionForm({
  target,
  question,
  sessionId,
}: {
  target: Target;
  question: Question;
  sessionId: string | null;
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
      {question.prompts.map((p, index) => (
        <fieldset key={p.id} className="grid gap-2" disabled={action.busy}>
          <legend
            className={index === 0 ? "sr-only" : "mb-0.5 font-medium text-foreground text-xs"}
          >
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

  return (
    <ComposerBanner.Root detached density="comfortable" className="w-full">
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
      {expanded ? (
        <ComposerBanner.Scroll>
          <ComposerBanner.Body className="pe-3 pb-1">{body}</ComposerBanner.Body>
        </ComposerBanner.Scroll>
      ) : null}
    </ComposerBanner.Root>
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

function OpenClawProgressCardBanner({
  target,
  card,
  disabled,
}: {
  target: Target;
  card: OpenClawProgressCard;
  disabled: boolean;
}) {
  const gt = useGT();
  const action = useClawMutation(target.env, serverEnvironment.openClawOperate);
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
      <div className="flex justify-end">
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => setDismissedRevision(null)}
        >
          <ListChecksIcon />
          {steps.length > 0
            ? gt("Progress ({completed}/{total})", {
                completed: completedCount,
                total: steps.length,
              })
            : gt("Show progress")}
        </Button>
      </div>
    );
  }

  return (
    <ComposerBanner.Root detached density="comfortable" className="w-full">
      <ComposerBanner.Row>
        <ComposerBanner.Icon>
          <ListChecksIcon />
        </ComposerBanner.Icon>
        <ComposerBanner.Content>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus:outline-none"
          >
            {steps.length > 0 ? (
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-2xs font-medium text-muted-foreground tabular-nums">
                {completedCount}/{steps.length}
              </span>
            ) : null}
            <span className="truncate font-medium text-foreground">{summaryText}</span>
          </button>
        </ComposerBanner.Content>
        <ComposerBanner.Actions>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            disabled={disabled || action.busy}
            aria-label={gt("Refresh progress")}
            title={gt("Refresh progress")}
            onClick={() =>
              void action.submit({
                kind: "refreshProgress",
                ...target.agent,
                sessionKey: target.sessionKey,
                requestId: randomUUID(),
              })
            }
          >
            <RefreshCwIcon />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={expanded ? gt("Collapse progress") : gt("Expand progress")}
            onClick={() => setExpanded(!expanded)}
          >
            <ComposerBanner.ToggleIcon expanded={expanded} />
          </Button>
          <ComposerBanner.Dismiss
            type="button"
            aria-label={gt("Dismiss")}
            onClick={() => setDismissedRevision(card.revision)}
          />
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      {expanded ? (
        <ComposerBanner.Scroll>
          <ComposerBanner.Body className="grid gap-2 pe-3 pb-1.5 text-xs">
            {keyedSteps.length > 0 ? (
              <ul className="grid gap-1">
                {keyedSteps.map((entry) => (
                  <li key={entry.key} className="flex min-w-0 items-start gap-2">
                    {entry.status === "completed" ? (
                      <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                    ) : entry.status === "in_progress" ? (
                      <CircleDotIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
                    ) : (
                      <CircleIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/60" />
                    )}
                    <span
                      className={cn(
                        "min-w-0 break-words",
                        entry.status === "completed"
                          ? "text-muted-foreground line-through"
                          : entry.status === "in_progress"
                            ? "font-medium text-foreground"
                            : "text-foreground/85",
                      )}
                    >
                      {entry.step}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {card.markdown ? (
              <div className="border-t border-border/50 pt-1.5 text-muted-foreground">
                <AssistantMessageBody
                  text={card.markdown}
                  cwd={undefined}
                  environmentId={target.env}
                  parseRawHtml={false}
                />
              </div>
            ) : null}
          </ComposerBanner.Body>
        </ComposerBanner.Scroll>
      ) : null}
    </ComposerBanner.Root>
  );
}

export function OpenClawChatView(
  target: Target & {
    viewing: boolean;
    botLabel: string;
    botAvatar?: OpenClawAgentAvatar | undefined;
    onOpenFilesPanel?: (() => void) | undefined;
  },
) {
  const gt = useGT();
  const resolve = useMessages();
  const toolVisibility = useClientSettings((settings) => settings.toolCallVisibility);
  const { resolvedTheme } = useTheme();
  const composerFloatingLayerProps = useComposerMenuProps();
  const commandListId = useId();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const followUpBehavior = useClientSettings((settings) => settings.followUpBehavior);
  const softwareKeyboard = useSoftwareKeyboardOpen();
  const { env, agent, sessionKey } = target;
  const scopeKey = JSON.stringify([env, agent.bindingId, agent.agentId, sessionKey]);
  const live = useEnvironmentQuery(
    serverEnvironment.openClawChat({
      environmentId: env,
      input: { ...agent, sessionKey, limit: 60 },
    }),
  );
  const [historyState, setHistoryState] = useState<OpenClawHistoryState | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRef = useRef<OpenClawHistoryState | null>(null);
  const loadingEarlierRef = useRef(false);
  const historyAbortRef = useRef<AbortController | null>(null);

  const [optimisticSends, setOptimisticSends] = useState<readonly OpenClawOptimisticSend[]>([]);
  const attachmentReleasesRef = useRef<Record<string, { sent: boolean; release: () => void }>>({});

  const presented = live.data
    ? presentOpenClawChat(live.data, historyState, optimisticSends, env)
    : null;
  const chat = presented?.chat ?? null;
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

  const readHistoryPage = useAtomQueryRunner(serverEnvironment.openClawChat, {
    reportFailure: false,
    suspendOnWaiting: false,
  });
  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [anchorFocus, setAnchorFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const replyFocusTimerRef = useRef<number | null>(null);
  const anchorFocusTimerRef = useRef<number | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);

  const openFindBar = useEffectEvent(() => {
    setFindOpen(true);
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- handle Cmd/Ctrl+F in-chat search shortcut while this OpenClaw chat is active
  useEffect(() => {
    if (!target.viewing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const cmd = resolveShortcutCommand(event, keybindings, {
        context: { chatFindOpen: findOpen },
      });
      const isFindKey =
        cmd === "chat.find" ||
        ((event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === "f");
      if (isFindKey) {
        event.preventDefault();
        openFindBar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target.viewing, keybindings, findOpen]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- clean up in-flight history requests, highlight timers, and delivered attachment holds on unmount
  useEffect(
    () => () => {
      historyAbortRef.current?.abort();
      if (replyFocusTimerRef.current !== null) window.clearTimeout(replyFocusTimerRef.current);
      if (anchorFocusTimerRef.current !== null) window.clearTimeout(anchorFocusTimerRef.current);
      for (const held of Object.values(attachmentReleasesRef.current)) {
        if (held.sent) held.release();
      }
      attachmentReleasesRef.current = {};
    },
    [],
  );

  const loadEarlier = async () => {
    const liveChat = live.data;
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
          { environmentId: env, input: { ...agent, sessionKey, before, limit: 60 } },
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
        scroll.capturePrependAnchor();
        historyRef.current = outcome.state;
        setHistoryState(outcome.state);
      }
    } else if (outcome.status === "failed") {
      setHistoryError(gt("Could not load earlier activity."));
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scroll = useBotTranscriptScroll({
    scrollRef,
    contentRef,
    scopeKey: JSON.stringify([scopeKey, live.data?.sessionId ?? null]),
    hasData: chat !== null,
    hasMore: Boolean(chat?.earlier),
    loadingEarlier,
    historyError,
    leadingItemId: chat ? `${chat.earlier ?? ""}:${chat.messages[0]?.id ?? ""}` : null,
    onLoadEarlier: () => {
      void loadEarlier();
    },
  });

  const flashReplyFocus = (id: string) => {
    if (replyFocusTimerRef.current !== null) window.clearTimeout(replyFocusTimerRef.current);
    setReplyFocus(id);
    replyFocusTimerRef.current = window.setTimeout(() => {
      setReplyFocus((current) => (current === id ? null : current));
    }, 2200);
  };

  const revealReply = async (id: string) => {
    if (chat?.messages.some((message) => message.sourceMessageId === id)) {
      scroll.stopFollowing();
      setReplyStatus(null);
      scrollRef.current
        ?.querySelector<HTMLElement>('[data-bot-source="' + CSS.escape(id) + '"]')
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
      flashReplyFocus(id);
      return;
    }
    const liveChat = live.data;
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
          { environmentId: env, input: { ...agent, sessionKey, before, limit: 60 } },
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
  const [view, setView] = useAtom(openClawChatViewOptions(scopeKey));
  const action = useClawMutation(env, serverEnvironment.openClawOperate);
  const executeOperate = useAtomCommand(serverEnvironment.openClawOperate, {
    reportFailure: false,
  });
  const media = useOpenClawAttachments(
    env,
    scopeKey,
    !!live.data?.inputCapabilities?.attachments &&
      action.allowed &&
      action.online &&
      openClawAllows(target.scopes, "chat"),
    () => {
      const current = appAtomRegistry.get(draftAtom);
      changeDraft({
        draft: {
          text: "",
          sessionId: live.data?.sessionId ?? null,
          ...current,
          requestId: randomUUID(),
        },
      });
    },
    live.data?.inputCapabilities,
  );
  const text = draft?.text ?? "";
  const editText = (value: string) => {
    const current = appAtomRegistry.get(draftAtom);
    const next = {
      ...current,
      text: value,
      sessionId: current ? current.sessionId : (live.data?.sessionId ?? null),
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
    disabled: !action.allowed || !action.online || !openClawAllows(target.scopes, "chat"),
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
  const delivery = prepareOpenClawDraft(draft, live.data, media.attachments);
  const sessionChanged = delivery?.kind === "review";
  const windowActivity = useSyncExternalStore(subscribeDocumentActivity, getDocumentActivity);
  const markRead = useAtomCommand(serverEnvironment.openClawOperate, { reportFailure: false });
  const sessionId = live.data?.sessionId;
  const marker =
    target.viewing &&
    scroll.atLatest &&
    windowActivity.visible &&
    windowActivity.focused &&
    action.allowed &&
    action.online &&
    !live.error &&
    openClawAllows(target.scopes, "readReceipt")
      ? live.data?.readMarker
      : undefined;
  const markedUnreadAt = marker?.markedUnreadAt;
  const activityAt = marker?.activityAt;
  const { agentId, bindingId } = agent;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- acknowledge only the unread snapshot visible in this window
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
  const streaming = chat?.liveReplies;
  const canCompose =
    openClawAllows(target.scopes, "chat") && action.allowed && live.data !== undefined;
  const writable = canCompose && action.online && !live.error;
  const liveControls = openClawTurnControls(live.data);
  const { runId, running, canSteer, canResume } = openClawTurnControls(chat);
  const hasContent = text.trim().length > 0 || media.attachments.length > 0;
  const currentSession = { ...agent, sessionKey };
  const stop = () => {
    const stopRunId = liveControls.runId;
    if (!writable || action.busy || !stopRunId) return;
    void action.submit({
      ...currentSession,
      kind: "stop",
      ...(sessionId && { sessionId }),
      runId: stopRunId,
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
  const send = (alternateModifier = false) => {
    if (speech.blocksSubmission) return;
    const shortcut = commands.find((command) => text.trim() === "/" + command);
    if (shortcut) {
      runCommand(shortcut);
      return;
    }
    const liveChat = live.data;
    if (!writable || !liveChat || media.busy || delivery?.kind !== "send") return;
    const mode = resolveComposerDispatchMode({
      running: liveControls.running,
      canSteer: liveControls.canSteer,
      activeTurnDefault: followUpBehavior,
      alternateModifier,
    });
    const submission = openClawComposerSubmission(
      currentSession,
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
    if (!action.online) {
      setOptimisticSends((previous) =>
        previous.map((item) =>
          item.requestId === requestId ? { ...item, error: gt("Environment offline") } : item,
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
  const shortcutContext = {
    editableFocus: true,
    composerFocus: true,
    draftThreadRoute: false,
    turnRunning: running,
    composerEmpty: !hasContent,
    composerRequiresModifier: composerRequiresModifier(sendShortcut, text),
  };
  const composerError = action.error || media.error;
  const userAuthorLabel = gt("You", { $context: "author of the user's own message" });
  const conversationItems = chat
    ? openClawConversationTurns(
        timelineWithLiveReplies(chat.messages, streaming, runId ? [runId] : undefined),
        toolVisibility,
        resolve,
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

  const flashAnchorFocus = (anchorId: string) => {
    scroll.stopFollowing();
    if (anchorFocusTimerRef.current !== null) window.clearTimeout(anchorFocusTimerRef.current);
    setAnchorFocus(anchorId);
    anchorFocusTimerRef.current = window.setTimeout(() => {
      setAnchorFocus((current) => (current === anchorId ? null : current));
    }, 2200);
  };

  const stepFindMatch = (delta: number) => {
    if (!findMatches.length) return;
    scroll.stopFollowing();
    setFindIndex((safeFindIndex + delta + findMatches.length) % findMatches.length);
  };

  const minimapEntries = conversationItems
    .flatMap((item) => {
      if (item.kind === "user") {
        return [
          {
            id: item.message.id,
            sourceId: item.message.sourceMessageId,
            isUser: true,
            author: botMessageAuthorName(item.message, userAuthorLabel, target.botLabel),
            preview: summarizeBotQuoteText(item.message, gt("Message")),
          },
        ];
      }
      if (item.kind === "bot-turn") {
        return [
          {
            id: item.turn.primaryMessage.id,
            sourceId: item.turn.primaryMessage.sourceMessageId ?? item.turn.sourceMessageIds[0],
            isUser: false,
            author: item.turn.senderLabel || target.botLabel || "OpenClaw",
            preview: summarizeBotQuoteText(item.turn.primaryMessage, target.botLabel),
          },
        ];
      }
      return [];
    })
    .slice(-36);
  const activeAnchorOrSource = activeFindMatch?.messageId ?? anchorFocus ?? replyFocus;

  return (
    <div className="flex min-h-0 flex-1 flex-col" onDragOver={media.dragOver} onDrop={media.drop}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {(loadingEarlier && chat) || historyError ? (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3">
            {loadingEarlier && chat ? (
              <div
                role="status"
                className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-popover/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur-sm"
              >
                <Spinner size="sm" aria-hidden="true" />
                <span>{gt("Loading…")}</span>
              </div>
            ) : historyError ? (
              <div
                role="alert"
                className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-border bg-popover/95 px-3 py-1 text-xs text-destructive shadow-sm backdrop-blur-sm"
              >
                <span>{historyError}</span>
                <Button type="button" size="xs" variant="ghost" onClick={() => void loadEarlier()}>
                  <RotateCcwIcon />
                  {gt("Retry")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-both"
          onScroll={scroll.onScroll}
          onWheel={scroll.onWheel}
        >
          <div
            ref={contentRef}
            className="mx-auto grid w-full min-w-0 max-w-(--chat-content-max-width) gap-3 px-3 py-4 sm:px-5"
          >
            <ClawNotice message={replyStatus} />
            <ClawNotice message={live.error || (!chat && live.isPending ? gt("Loading…") : null)} />
            {chat && (
              <OpenClawTranscript
                environmentId={target.env}
                focusMessageId={replyFocus}
                focusAnchorId={activeFindMatch?.messageId ?? anchorFocus}
                onOpenFilesPanel={target.onOpenFilesPanel}
                onQuoteSelection={(selectedText, sourceMessage) => {
                  const quotedBlock = formatOpenClawQuotedSelection(selectedText);
                  if (!quotedBlock) return;
                  const current = appAtomRegistry.get(draftAtom);
                  const existingText = current?.text ?? "";
                  const prefix =
                    existingText && !existingText.endsWith("\n")
                      ? `${existingText}\n\n`
                      : existingText;
                  const nextText = `${prefix}${quotedBlock}`;
                  const nextReply = sourceMessage?.sourceMessageId
                    ? {
                        id: sourceMessage.sourceMessageId,
                        author: botMessageAuthorName(
                          sourceMessage,
                          userAuthorLabel,
                          target.botLabel,
                        ),
                        preview: summarizeBotQuoteText(sourceMessage, gt("Earlier message")),
                      }
                    : current?.reply;
                  changeDraft({
                    draft: {
                      text: nextText,
                      sessionId: current ? current.sessionId : (live.data?.sessionId ?? null),
                      requestId: randomUUID(),
                      ...(nextReply ? { reply: nextReply } : {}),
                    },
                  });
                  window.requestAnimationFrame(() => textField.current?.focus());
                }}
                onRevealMessage={(id) =>
                  void revealReply(id).catch(() =>
                    setReplyStatus(gt("Original message is unavailable.")),
                  )
                }
                onInspect={scroll.stopFollowing}
                messages={chat.messages}
                attachmentTarget={{
                  ...target.agent,
                  sessionKey: target.sessionKey,
                  environmentId: target.env,
                }}
                liveReplies={streaming}
                botLabel={target.botLabel}
                botAvatar={target.botAvatar}
                activeRunIds={runId ? [runId] : undefined}
                activityMode={view.activityMode}
                onRetryMessage={retryOptimisticSend}
                onDismissMessage={dismissOptimisticSend}
                onReply={(message) => {
                  if (!message.sourceMessageId) return;
                  const userLabel = gt("You", { $context: "author of the user's own message" });
                  changeDraft({
                    draft: {
                      text,
                      sessionId: live.data?.sessionId ?? null,
                      ...draft,
                      requestId: randomUUID(),
                      reply: {
                        id: message.sourceMessageId,
                        author: botMessageAuthorName(message, userLabel, target.botLabel),
                        preview: summarizeBotQuoteText(message, gt("Earlier message")),
                      },
                    },
                  });
                  window.requestAnimationFrame(() => textField.current?.focus());
                }}
              />
            )}
            {live.data && (
              <ClawAttention target={target} chat={live.data} includeQuestions={false} />
            )}
            {chat && !chat.messages.length && !streaming?.length && !chat.active && (
              <ClawNotice message={gt("No messages yet.")} />
            )}
          </div>
        </div>
        {findOpen ? (
          <div
            role="search"
            aria-label={gt("Find in conversation")}
            className="absolute top-2.5 right-4 z-20 flex items-center gap-1.5 rounded-xl border border-border/80 bg-popover/95 px-2.5 py-1.5 shadow-md backdrop-blur-xs"
          >
            <SearchIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <Input
              ref={findInputRef}
              size="sm"
              type="search"
              value={findQuery}
              aria-label={gt("Find in conversation")}
              placeholder={gt("Find in conversation…")}
              onChange={(event) => {
                setFindQuery(event.target.value);
                setFindIndex(0);
                if (event.target.value.trim()) scroll.stopFollowing();
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setFindOpen(false);
                  textField.current?.focus();
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  stepFindMatch(event.shiftKey ? -1 : 1);
                }
              }}
            />
            <span className="min-w-10 text-center font-mono text-2xs text-muted-foreground tabular-nums">
              {findQuery.trim()
                ? `${findMatches.length ? safeFindIndex + 1 : 0}/${findMatches.length}`
                : ""}
            </span>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              disabled={findMatches.length === 0}
              aria-label={gt("Previous match")}
              onClick={() => stepFindMatch(-1)}
            >
              <ChevronUpIcon />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              disabled={findMatches.length === 0}
              aria-label={gt("Next match")}
              onClick={() => stepFindMatch(1)}
            >
              <ChevronDownIcon />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt("Close search")}
              onClick={() => setFindOpen(false)}
            >
              <XIcon />
            </Button>
          </div>
        ) : null}
        {minimapEntries.length >= 2 ? (
          <nav
            aria-label={gt("Message position")}
            className="pointer-events-auto absolute inset-y-10 right-2.5 z-10 hidden flex-col items-center justify-center gap-1 xl:flex"
          >
            {minimapEntries.map((entry) => {
              const isCurrent =
                activeAnchorOrSource !== null &&
                (entry.id === activeAnchorOrSource || entry.sourceId === activeAnchorOrSource);
              return (
                <Tooltip key={entry.id}>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={`${entry.author}: ${entry.preview}`}
                        onClick={() => flashAnchorFocus(entry.id)}
                        className="group flex h-3 w-5 cursor-pointer items-center justify-end focus:outline-none"
                      />
                    }
                  >
                    <span
                      className={cn(
                        "block h-1 rounded-full transition-all",
                        isCurrent
                          ? "w-4 bg-primary"
                          : entry.isUser
                            ? "w-2 bg-primary/45 group-hover:w-3.5 group-hover:bg-primary/80"
                            : "w-3 bg-muted-foreground/30 group-hover:w-4 group-hover:bg-foreground/65",
                      )}
                    />
                  </TooltipTrigger>
                  <TooltipPopup side="left">
                    <div className="max-w-56 text-xs">
                      <div className="font-medium">{entry.author}</div>
                      <div className="line-clamp-2 text-muted-foreground">{entry.preview}</div>
                    </div>
                  </TooltipPopup>
                </Tooltip>
              );
            })}
          </nav>
        ) : null}
        {scroll.showScrollToEnd ? (
          <ScrollToEndButton
            bottom={8}
            summary={running ? gt("Working…") : null}
            onScrollToEnd={() => scroll.scrollToEnd(true)}
          />
        ) : null}
      </div>

      <div className="mx-auto grid w-full min-w-0 max-w-(--chat-content-max-width) gap-2 px-3 pb-3 sm:px-5">
        {live.data?.progressCard ? (
          <OpenClawProgressCardBanner
            target={target}
            card={live.data.progressCard}
            disabled={!writable}
          />
        ) : null}
        {sessionId
          ? live.data?.questions.map((question) => (
              <ClawQuestionForm
                key={question.id}
                target={target}
                question={question}
                sessionId={sessionId}
              />
            ))
          : null}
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

        <form
          onPaste={media.paste}
          data-chat-composer-form="true"
          className="flex min-w-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <ComposerSurface.Shell>
            <ComposerSurface.Host>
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
                            : gt(
                                "OpenClaw started a new session. Review your draft before sending.",
                              )}
                        </span>
                      </ComposerBanner.Content>
                      <ComposerBanner.Actions>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            changeDraft({
                              draft: {
                                ...draft,
                                sessionId: chat.sessionId,
                                requestId: randomUUID(),
                              },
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

              {draft?.reply ? (
                <BotComposerReplyBanner
                  author={draft.reply.author}
                  preview={draft.reply.preview}
                  onReveal={() =>
                    void revealReply(draft.reply!.id).catch(() =>
                      setReplyStatus(gt("Original message is unavailable.")),
                    )
                  }
                  onCancel={() => {
                    const cleared = {
                      text,
                      sessionId: draft.sessionId,
                      requestId: randomUUID(),
                    };
                    changeDraft({
                      draft:
                        editOpenClawDraft(draft, cleared) ??
                        (media.busy || media.attachments.length ? cleared : null),
                    });
                  }}
                />
              ) : null}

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
                      disabled={!canCompose || speech.freezesEditor}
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
                          <MenuSeparator />
                          <MenuItem onClick={() => openFindBar()}>
                            <SearchIcon />
                            {gt("Find in conversation")}
                          </MenuItem>
                        </MenuPopup>
                      </Menu>
                    </div>
                    <div className="flex max-w-[58%] min-w-0 shrink-0 items-center gap-1.5">
                      <TextFieldSpeechControls
                        speech={speech}
                        disabled={!writable}
                        showPreview={false}
                      />
                      <ComposerPrimaryActions
                        key={sessionId ?? scopeKey}
                        compact={false}
                        canOperateThread={writable}
                        isRunning={running}
                        canInterrupt={liveControls.runId !== null}
                        runId={liveControls.runId}
                        followUpBehavior={followUpBehavior}
                        canSteer={canSteer}
                        alternateShortcutLabel={shortcutLabelForCommand(
                          keybindings,
                          "composer.sendAlternate",
                          { context: shortcutContext },
                        )}
                        isSendBusy={media.busy || speech.blocksSubmission}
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
        </form>
      </div>
    </div>
  );
}

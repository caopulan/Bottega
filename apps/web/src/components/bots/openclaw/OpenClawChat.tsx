import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { createBotReplyLookup } from "@renaissancemind/client-runtime/openClawTranscript";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { composerSubmissionIntentForKey } from "~/composer-logic";
import { useClientSettings } from "~/hooks/useSettings";
import { useSoftwareKeyboardOpen } from "~/hooks/useSoftwareKeyboardOpen";
import {
  editOpenClawDraft,
  openClawChatViewOptions,
  openClawComposerCommandMatches,
  type OpenClawComposerCommand,
  prepareOpenClawDraft,
  openClawChatDraft,
} from "@renaissancemind/client-runtime/openClawChat";
import type {
  OpenClawChat,
  OpenClawQuestion,
  OpenClawAgentAvatar,
  OpenClawOperate,
} from "@renaissancemind/contracts";
import { openClawAllows } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { ArrowDownIcon, ChevronLeftIcon, LoaderCircleIcon, SquareIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { observeResize } from "~/lib/observeResize";
import { getDocumentActivity, subscribeDocumentActivity } from "~/lib/documentActivity";
import { useAtomCommand } from "~/state/use-atom-command";
import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { OpenClawApprovalCard } from "./OpenClawApprovalCard";
import { OpenClawTranscript } from "./OpenClawTranscript";
import { ComposerSurface } from "../../chat/ComposerSurface";
import { ComposerSendButton } from "../../chat/ComposerSendButton";
import { Spinner } from "../../ui/spinner";
import { Button } from "../../ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../../ui/menu";
import { OpenClawSessionControls } from "./OpenClawSessionControls";
import { useOpenClawAttachments } from "./OpenClawComposerAttachments";
import { OpenClawQueue } from "./OpenClawQueue";
import { useNavigate } from "@tanstack/react-router";
import { TextFieldSpeechControls, useTextFieldSpeech } from "~/speech/useTextFieldSpeech";
import { agentSearch } from "./shared";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { Input } from "../../ui/input";
import { Textarea } from "../../ui/textarea";
import { ClawNotice, useClawMutation, type AgentTarget } from "./shared";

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
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [requestId, setRequestId] = useState(randomUUID);
  const answers = Object.fromEntries(
    question.prompts.map((p) => [
      p.id,
      [...(choices[p.id] ?? []), ...(texts[p.id]?.trim() ? [texts[p.id]!.trim()] : [])],
    ]),
  );
  return (
    <form
      className="grid gap-3 rounded-xl border border-border p-3"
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
          <legend className="mb-1 text-sm font-medium">{p.header || p.text}</legend>
          {p.header && <p className="text-sm">{p.text}</p>}
          {p.options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {p.options.map((option) => {
                const selected = choices[p.id] ?? [];
                const checked = selected.includes(option);
                return (
                  <Button
                    key={option}
                    size="sm"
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
      <div>
        <Button
          type="submit"
          size="sm"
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
}

export function ClawAttention({ target, chat }: { target: Target; chat: Live }) {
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
      {chat.questions.map((q) => (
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
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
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
  const runCommand = (command: OpenClawComposerCommand) => {
    if (action.busy || !action.allowed || !action.online) return;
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
  const queueOnSend = Boolean(chat?.active && chat.sessionId && chat.inputCapabilities?.queue);
  const send = (steer = false) => {
    if (speech.blocksSubmission) return;
    const shortcut = commands.find((command) => text.trim() === "/" + command);
    if (shortcut && !steer) {
      runCommand(shortcut);
      return;
    }
    if (!writable || media.busy || delivery?.kind !== "send") return;
    const input: typeof OpenClawOperate.Type =
      queueOnSend && !steer && chat?.sessionId
        ? {
            ...agent,
            sessionKey,
            sessionId: chat.sessionId,
            kind: "outbox",
            change: { ...delivery, action: "enqueue" },
          }
        : { ...agent, sessionKey, ...delivery, ...(steer ? { queueMode: "steer" as const } : {}) };
    void action.submit(input, () => {
      media.clear();
      changeDraft({ draft: null, expectedRequest: delivery.requestId });
      setPages([]);
      following.current = true;
    });
  };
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
              activeRunIds={before ? undefined : chat?.activeRunIds}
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
          {!before && chat && <ClawAttention target={target} chat={chat} />}
          {shown && !shown.messages.length && !streaming?.length && !before && !chat?.active && (
            <ClawNotice message={gt("No messages yet.")} />
          )}
        </div>
      </div>
      <form
        onPaste={media.paste}
        className="mx-auto grid w-full max-w-(--chat-content-max-width) gap-2 px-3 pb-3 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <ClawNotice message={action.error} />
        {commands.length > 0 && (
          <div className="flex flex-wrap gap-1" aria-label={gt("Commands")}>
            {commands.map((command) => (
              <Button
                key={command}
                type="button"
                size="xs"
                variant="outline"
                onClick={() => runCommand(command)}
              >
                /{command} ·{" "}
                {command === "new"
                  ? gt("New conversation")
                  : command === "model"
                    ? gt("Model")
                    : command === "effort"
                      ? gt("Thinking effort")
                      : gt("Compact context")}
              </Button>
            ))}
          </div>
        )}
        {chat?.sessionId && (
          <OpenClawQueue
            chat={chat}
            disabled={!writable || action.busy}
            change={(change, queuedSessionId) =>
              void action.submit({
                ...agent,
                sessionKey,
                sessionId: queuedSessionId ?? chat.sessionId!,
                kind: "outbox",
                change,
              })
            }
            pending={(inputId, kind) =>
              void action.submit({
                ...agent,
                sessionKey,
                sessionId: chat.sessionId!,
                kind: "pendingInput",
                inputId,
                action: kind,
              })
            }
          />
        )}
        {draft?.reply && (
          <div className="flex items-center gap-1 rounded-md bg-secondary px-2 text-xs">
            <span className="flex-1 truncate">
              {gt("Replying to {message}", { message: draft.reply.preview })}
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() =>
                changeDraft({
                  draft: { text, sessionId: draft.sessionId, requestId: randomUUID() },
                })
              }
            >
              {gt("Cancel reply")}
            </Button>
          </div>
        )}
        {sessionChanged && draft && chat && (
          <div className="flex flex-wrap items-center gap-2">
            <ClawNotice
              message={
                draft.sessionId === null
                  ? gt("Confirm the session for your offline draft.")
                  : gt("OpenClaw started a new session. Review your draft before sending.")
              }
            />
            <Button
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
          </div>
        )}
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            <ComposerSurface.Main>
              <div data-chat-composer-surface className="px-2 py-2 text-sm">
                <Textarea
                  ref={textField}
                  unstyled
                  className="block w-full [&_textarea]:field-sizing-content [&_textarea]:max-h-36 [&_textarea]:resize-none"
                  aria-label={gt("Message")}
                  maxLength={32000}
                  rows={2}
                  placeholder={gt("Message this assistant…")}
                  value={text}
                  disabled={action.busy || !canCompose || speech.freezesEditor}
                  onChange={(e) => editText(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      composerSubmissionIntentForKey({
                        event: e.nativeEvent,
                        keybindings,
                        context: { editableFocus: true },
                        isSoftwareKeyboardOpen: softwareKeyboard,
                        isDraftThread: false,
                        sendShortcut,
                        prompt: text,
                      }) === "foreground"
                    ) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <div className="flex flex-wrap items-center justify-end gap-2 px-1">
                  <div className="mr-auto flex min-w-0 flex-wrap items-center gap-1">
                    {chat?.inputCapabilities?.attachments && media.controls}
                    <TextFieldSpeechControls speech={speech} disabled={!writable || action.busy} />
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
                      <MenuTrigger render={<Button type="button" size="xs" variant="ghost" />}>
                        {gt("View")}
                      </MenuTrigger>
                      <MenuPopup>
                        <MenuItem
                          onClick={() =>
                            setView({
                              ...view,
                              layout: view.layout === "bubbles" ? "document" : "bubbles",
                            })
                          }
                        >
                          {view.layout === "bubbles" ? gt("Document layout") : gt("Chat bubbles")}
                        </MenuItem>
                        <MenuItem onClick={() => setView({ ...view, activityMode: "compact" })}>
                          {gt("Fold tool activity")}
                        </MenuItem>
                        <MenuItem onClick={() => setView({ ...view, activityMode: "expanded" })}>
                          {gt("Expand tool activity")}
                        </MenuItem>
                        <MenuItem onClick={() => setView({ ...view, activityMode: "hidden" })}>
                          {gt("Hide tool activity")}
                        </MenuItem>
                      </MenuPopup>
                    </Menu>
                  </div>
                  {queueOnSend && chat?.inputCapabilities?.steer && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={
                        !writable ||
                        action.busy ||
                        media.busy ||
                        speech.blocksSubmission ||
                        delivery?.kind !== "send"
                      }
                      onClick={() => send(true)}
                    >
                      {gt("Steer")}
                    </Button>
                  )}
                  {chat?.active && (
                    <span
                      role="status"
                      className="mr-auto inline-flex items-center gap-1 text-xs text-muted-foreground"
                    >
                      <LoaderCircleIcon className="size-3" />
                      {gt("Running")}
                    </span>
                  )}
                  {chat?.sessionId &&
                    chat.activeRunIds.length > 1 &&
                    chat.inputCapabilities?.queue && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!writable || action.busy}
                        onClick={() =>
                          void action.submit({
                            ...agent,
                            sessionKey,
                            sessionId: chat.sessionId!,
                            kind: "stopAll",
                          })
                        }
                      >
                        {gt("Stop all runs")}
                      </Button>
                    )}
                  {chat?.activeRunIds.map((runId, index) => (
                    <Button
                      key={runId}
                      size="sm"
                      type="button"
                      variant="outline"
                      disabled={!writable || action.busy}
                      onClick={() =>
                        void action.submit({
                          kind: "stop",
                          ...agent,
                          sessionKey,
                          ...(chat.sessionId ? { sessionId: chat.sessionId } : {}),
                          runId,
                        })
                      }
                    >
                      <SquareIcon />
                      {chat.activeRunIds.length === 1
                        ? gt("Stop")
                        : gt("Stop run {number}", { number: index + 1 })}
                    </Button>
                  ))}
                  <ComposerSendButton
                    type="submit"
                    aria-label={queueOnSend ? gt("Queue message") : gt("Send")}
                    title={queueOnSend ? gt("Queue message") : gt("Send")}
                    disabled={!writable || action.busy || media.busy || delivery?.kind !== "send"}
                    aria-busy={action.busy || undefined}
                  >
                    {action.busy ? <Spinner size="sm" aria-hidden="true" /> : null}
                  </ComposerSendButton>
                </div>
              </div>
            </ComposerSurface.Main>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </form>
    </div>
  );
}

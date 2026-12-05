import { useAtom, useAtomValue } from "@effect/atom-react";
import { composerSubmissionIntentForKey } from "~/composer-logic";
import { useClientSettings } from "~/hooks/useSettings";
import { useSoftwareKeyboardOpen } from "~/hooks/useSoftwareKeyboardOpen";
import {
  editOpenClawDraft,
  prepareOpenClawDraft,
  openClawChatDraft,
} from "@t3tools/client-runtime/openClawChat";
import type { OpenClawChat, OpenClawQuestion } from "@t3tools/contracts";
import { openClawAllows } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowDownIcon, ChevronLeftIcon, LoaderCircleIcon, SquareIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { observeResize } from "~/lib/observeResize";
import { getDocumentActivity, subscribeDocumentActivity } from "~/lib/documentActivity";
import { useAtomCommand } from "~/state/use-atom-command";
import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import ChatMarkdown from "../../ChatMarkdown";
import { ComposerSurface } from "../../chat/ComposerSurface";
import { ComposerSendButton } from "../../chat/ComposerSendButton";
import { Spinner } from "../../ui/spinner";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Textarea } from "../../ui/textarea";
import { ClawNotice, ClawTime, useClawMutation, type AgentTarget } from "./shared";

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

function ClawAttention({ target, chat }: { target: Target; chat: Live }) {
  const gt = useGT();
  const action = useClawMutation(target.env, serverEnvironment.openClawOperate);
  const session = {
    ...target.agent,
    sessionKey: target.sessionKey,
    ...(chat.sessionId ? { sessionId: chat.sessionId } : {}),
  };
  return (
    <>
      {chat.approvals.map((a) => (
        <section key={a.id} className="grid gap-2 rounded-xl border border-border p-3">
          <h3 className="text-sm font-semibold">{a.title || gt("Approval required")}</h3>
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 text-xs">
            {a.detail}
          </pre>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={
                action.busy || !action.allowed || !openClawAllows(target.scopes, "approval")
              }
              onClick={() =>
                void action.submit({
                  kind: "approval",
                  ...session,
                  id: a.id,
                  approvalKind: a.kind,
                  decision: "allow-once",
                })
              }
            >
              {gt("Allow once")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={
                action.busy || !action.allowed || !openClawAllows(target.scopes, "approval")
              }
              onClick={() =>
                void action.submit({
                  kind: "approval",
                  ...session,
                  id: a.id,
                  approvalKind: a.kind,
                  decision: "deny",
                })
              }
            >
              {gt("Deny")}
            </Button>
          </div>
        </section>
      ))}
      <ClawNotice message={action.error} />
      {chat.questions.map((q) => (
        <ClawQuestionForm key={q.id} target={target} question={q} sessionId={chat.sessionId} />
      ))}
    </>
  );
}

export function OpenClawChatView(target: Target & { viewing: boolean }) {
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
  const [draft, changeDraft] = useAtom(openClawChatDraft(env, { ...agent, sessionKey }));
  const text = draft?.text ?? "";
  const delivery = prepareOpenClawDraft(draft, chat);
  const sessionChanged = delivery?.kind === "review";
  const action = useClawMutation(env, serverEnvironment.openClawOperate);
  const scrolling = useRef<HTMLDivElement>(null);
  const following = useRef(true);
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
    !chat?.active &&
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
  const send = () => {
    if (!writable || delivery?.kind !== "send") return;
    void action.submit({ ...agent, sessionKey, ...delivery }, () => {
      changeDraft({ draft: null, expectedRequest: delivery.requestId });
      setPages([]);
      following.current = true;
    });
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scrolling}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-both"
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80;
          setAtLatest(following.current);
        }}
      >
        <div ref={transcript} className="mx-auto grid w-full max-w-3xl gap-5 px-4 py-5 sm:px-6">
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
          <ClawNotice
            message={current.error || (!shown && current.isPending ? gt("Loading…") : null)}
          />
          {shown?.messages.map((message) =>
            message.role === "assistant" ? (
              <article key={message.id} className="min-w-0">
                <ChatMarkdown text={message.text} cwd={undefined} parseRawHtml={false} />
              </article>
            ) : message.role === "user" ? (
              <article
                key={message.id}
                className="max-w-[88%] justify-self-end whitespace-pre-wrap break-words rounded-2xl bg-muted px-4 py-2 text-sm"
              >
                {message.text}
              </article>
            ) : (
              <details key={message.id} className="min-w-0 text-xs text-muted-foreground">
                <summary className="cursor-pointer">
                  {message.role === "tool" ? gt("Tool output") : gt("System message")}
                  {message.at > 0 && (
                    <>
                      {" "}
                      · <ClawTime at={message.at} />
                    </>
                  )}
                </summary>
                <pre className="mt-2 overflow-auto whitespace-pre-wrap break-words">
                  {message.text}
                </pre>
              </details>
            ),
          )}
          {streaming?.map((reply) => (
            <ChatMarkdown
              key={reply.runId}
              text={reply.text}
              cwd={undefined}
              isStreaming
              parseRawHtml={false}
            />
          ))}
          {!before && chat && <ClawAttention target={target} chat={chat} />}
          {shown && !shown.messages.length && !streaming?.length && !before && !chat?.active && (
            <ClawNotice message={gt("No messages yet.")} />
          )}
        </div>
      </div>
      <form
        className="mx-auto grid w-full max-w-(--chat-content-max-width) gap-2 px-3 pb-3 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <ClawNotice message={action.error} />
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
                  unstyled
                  className="block w-full [&_textarea]:resize-none"
                  aria-label={gt("Message")}
                  maxLength={32000}
                  rows={2}
                  placeholder={gt("Message this assistant…")}
                  value={text}
                  disabled={action.busy || !canCompose}
                  onChange={(e) => {
                    const value = e.target.value;
                    changeDraft({
                      draft: editOpenClawDraft(draft, {
                        text: value,
                        sessionId: chat?.sessionId ?? null,
                        requestId: randomUUID(),
                      }),
                    });
                  }}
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
                  {chat?.active && (
                    <span
                      role="status"
                      className="mr-auto inline-flex items-center gap-1 text-xs text-muted-foreground"
                    >
                      <LoaderCircleIcon className="size-3" />
                      {gt("Running")}
                    </span>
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
                    aria-label={gt("Send")}
                    title={gt("Send")}
                    disabled={!writable || action.busy || delivery?.kind !== "send"}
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

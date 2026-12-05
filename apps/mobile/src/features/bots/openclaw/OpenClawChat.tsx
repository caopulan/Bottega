import {
  editOpenClawDraft,
  prepareOpenClawDraft,
  openClawChatDraft,
} from "@t3tools/client-runtime/openClawChat";
import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawQuestion,
  type OpenClawSessionRef,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, type ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  ComposerSurface,
  useComposerChrome,
  useComposerBottomInset,
  COMPOSER_BOTTOM_GUTTER,
} from "../../../components/ComposerSurface";
import { ComposerActionButton } from "../../../components/ComposerToolbar";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { uuidv4 } from "../../../lib/uuid";
import { SelectableMarkdownText } from "../../../native/SelectableMarkdownText";
import { useEnvironmentQuery } from "../../../state/query";
import { useAppActive } from "../../../lib/appState";
import { useAtomCommand } from "../../../state/use-atom-command";
import { serverEnvironment } from "../../../state/server";
import { useMarkdownPreviewStyles } from "../../files/FileMarkdownPreview";
import { Field, Loading, Notice, useOpenClawCommand } from "./controls";

type Session = typeof OpenClawSessionRef.Type;
type Question = typeof OpenClawQuestion.Type;

function QuestionForm({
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
    <View className="gap-2 rounded-xl border border-border p-3">
      {question.prompts.map((p) => (
        <View key={p.id} className="gap-2">
          {p.header && <AppText className="font-t3-semibold">{p.header}</AppText>}
          <AppText>{p.text}</AppText>
          <View className="flex-row flex-wrap gap-2">
            {p.options.map((option) => {
              const selected = choices[p.id] ?? [];
              return (
                <Button
                  key={option}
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
}: {
  env: EnvironmentId;
  target: Session;
  scopes: readonly string[];
  available: boolean;
  viewing: boolean;
  connectionNotice: string | null;
}) {
  const gt = useGT();
  const [draft, changeDraft] = useAtom(openClawChatDraft(env, target));
  const bottom = useComposerBottomInset();
  const chrome = useComposerChrome();
  const headerOverlap = useBarOverlap();
  const markdown = useMarkdownPreviewStyles();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null),
    atEnd = useRef(true);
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
  const c = q.data,
    cmd = useOpenClawCommand(env, serverEnvironment.openClawOperate);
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
    !c?.active &&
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
  const delivery = prepareOpenClawDraft(draft, c);

  const destination = { ...target, ...(c?.sessionId ? { sessionId: c.sessionId } : {}) };
  const role = {
    user: gt("You"),
    assistant: gt("Assistant"),
    system: gt("System"),
    tool: gt("Tool"),
  };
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
          atEnd.current =
            e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y < 80;
          setAtLatest(atEnd.current);
        }}
        onContentSizeChange={() => {
          if (atEnd.current && !before) scroll.current?.scrollToEnd({ animated: false });
        }}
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
            {c.messages.map((m) => (
              <View
                key={m.id}
                className={
                  m.role === "user"
                    ? "self-end max-w-[92%] gap-1 rounded-2xl bg-secondary px-3.5 py-2.5"
                    : "gap-1"
                }
              >
                <AppText className="font-t3-medium text-xs text-foreground-muted">
                  {role[m.role]}
                </AppText>
                {m.role === "assistant" ? (
                  <SelectableMarkdownText markdown={m.text} textStyle={markdown.nativeTextStyle} />
                ) : (
                  <AppText selectable>{m.text}</AppText>
                )}
              </View>
            ))}
            {!before && (
              <>
                {c.liveReplies.map((reply) => (
                  <View key={reply.runId} className="gap-1">
                    <AppText className="font-t3-medium text-xs text-foreground-muted">
                      {role.assistant}
                    </AppText>
                    <AppText selectable>{reply.text}</AppText>
                  </View>
                ))}
                {!c.liveReplies.length && c.active ? <Notice text={gt("Running…")} /> : null}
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
                {c.approvals.map((a) => (
                  <View key={a.id} className="gap-2 rounded-xl border border-border p-3">
                    <AppText className="font-t3-semibold">
                      {a.title || gt("Approval needed")}
                    </AppText>
                    <AppText selectable>{a.detail}</AppText>
                    <View className="flex-row flex-wrap gap-2">
                      {(["allow-once", "deny"] as const).map((decision) => (
                        <Button
                          key={decision}
                          label={decision === "allow-once" ? gt("Allow once") : gt("Deny")}
                          tone={decision === "allow-once" ? "primary" : "secondary"}
                          disabled={!canApprove || cmd.busy}
                          onPress={() =>
                            void cmd.run({
                              ...destination,
                              kind: "approval",
                              approvalKind: a.kind,
                              id: a.id,
                              decision,
                            })
                          }
                        />
                      ))}
                    </View>
                  </View>
                ))}
                {chat &&
                  c.activeRunIds.map((runId) => (
                    <Button
                      key={runId}
                      icon="stop.fill"
                      label={
                        c.activeRunIds.length > 1
                          ? gt("Stop run {id}", { id: runId })
                          : gt("Stop run")
                      }
                      disabled={cmd.busy}
                      onPress={() => void cmd.run({ ...destination, kind: "stop", runId })}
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
        <Notice text={cmd.online ? cmd.error : gt("Environment offline")} />
        {delivery?.kind === "review" && draft && c && (
          <View className="gap-1">
            <Notice
              text={
                draft.sessionId === null
                  ? gt("Confirm the session for your offline draft.")
                  : gt("OpenClaw started a new session. Review your draft before sending.")
              }
            />
            <Button
              label={gt("Use this session")}
              onPress={() =>
                changeDraft({ draft: { ...draft, sessionId: c.sessionId, requestId: uuidv4() } })
              }
            />
          </View>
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
          <View className="flex-row items-center gap-1 pl-4 pr-1">
            <AppTextInput
              appearance="plain"
              className="min-h-11 max-h-28 min-w-0 flex-1 py-2"
              multiline
              maxLength={32_000}
              value={draft?.text ?? ""}
              accessibilityLabel={gt("Message")}
              placeholder={gt("Message")}
              onChangeText={(value) => {
                const next = { text: value, sessionId: c?.sessionId ?? null, requestId: uuidv4() };
                changeDraft({ draft: editOpenClawDraft(draft, next) });
              }}
              editable={!cmd.busy}
            />
            {cmd.busy ? (
              <View className="size-11 items-center justify-center">
                <AppActivityIndicator
                  accessibilityLabel={gt("Sending…")}
                  colorClassName="accent-foreground-muted"
                />
              </View>
            ) : (
              <ComposerActionButton
                accessibilityLabel={gt("Send")}
                size={chrome.usesLargeControls ? "large" : "regular"}
                icon="arrow.up"
                variant="primary"
                disabled={!chat || !!q.error || !!before || delivery?.kind !== "send"}
                onPress={() => {
                  if (delivery?.kind !== "send") return;
                  void cmd.run({ ...target, ...delivery }, () => {
                    changeDraft({ draft: null, expectedRequest: delivery.requestId });
                    atEnd.current = true;
                  });
                }}
              />
            )}
          </View>
        </ComposerSurface>
      </View>
    </KeyboardAvoidingView>
  );
}

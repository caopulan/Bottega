import { useAtomValue } from "@effect/atom-react";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawQuestion,
  type OpenClawSessionRef,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { uuidv4 } from "../../../lib/uuid";
import { SelectableMarkdownText } from "../../../native/SelectableMarkdownText";
import { useEnvironmentQuery } from "../../../state/query";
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
                  size="compact"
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
  connectionNotice,
}: {
  env: EnvironmentId;
  target: Session;
  scopes: readonly string[];
  available: boolean;
  connectionNotice: string | null;
}) {
  const gt = useGT();
  const inset = useSafeAreaInsets();
  const markdown = useMarkdownPreviewStyles();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null),
    atEnd = useRef(true);
  const [before, setBefore] = useState<string | undefined>();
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
  const allowed = useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env)) && available;
  const chat = allowed && openClawAllows(scopes, "chat");
  const canAnswer = allowed && openClawAllows(scopes, "question");
  const canApprove = allowed && openClawAllows(scopes, "approval");
  const emptyDraft = (): { text: string; requestId: string; sessionId: string | null } => ({
    text: "",
    requestId: uuidv4(),
    sessionId: null,
  });
  const [draft, setDraft] = useState(emptyDraft);
  const changedSession = !!(draft.text && c && draft.sessionId && c.sessionId !== draft.sessionId);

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
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        ref={scroll}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-3 px-4 py-3"
        scrollEventThrottle={64}
        onScroll={({ nativeEvent: e }) => {
          atEnd.current =
            e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y < 80;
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
                size="compact"
                onPress={() => {
                  setBefore(c.earlier ?? undefined);
                  scroll.current?.scrollTo({ y: 0, animated: false });
                }}
              />
            )}
            {before && (
              <Button
                label={gt("Latest messages")}
                size="compact"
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
                          size="compact"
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
                      size="compact"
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
      </ScrollView>
      <View
        className="gap-2 border-t border-border bg-screen px-3 pt-2"
        style={{ paddingBottom: Math.max(8, inset.bottom) }}
      >
        <Notice text={cmd.error} />
        {changedSession && (
          <View className="gap-1">
            <Notice
              text={gt("OpenClaw started a new session. Review your draft before sending.")}
            />
            <Button
              size="compact"
              label={gt("Use this session")}
              onPress={() =>
                setDraft({ ...draft, sessionId: c?.sessionId ?? null, requestId: uuidv4() })
              }
            />
          </View>
        )}
        <View className="flex-row items-end gap-2">
          <AppTextInput
            className="max-h-28 min-w-0 flex-1"
            multiline
            maxLength={32_000}
            value={draft.text}
            accessibilityLabel={gt("Message")}
            placeholder={gt("Message")}
            onChangeText={(value) => {
              setDraft({
                text: value,
                requestId: uuidv4(),
                sessionId: value ? (draft.sessionId ?? c?.sessionId ?? null) : null,
              });
            }}
            editable={!cmd.busy}
          />
          <Button
            label={gt("Send")}
            icon="arrow.up"
            size="compact"
            tone="primary"
            disabled={!chat || !draft.text.trim() || !c || !!before || changedSession}
            loading={cmd.busy}
            onPress={() =>
              void cmd.run(
                {
                  ...destination,
                  kind: "send",
                  requestId: draft.requestId,
                  text: draft.text.trim(),
                },
                () => {
                  setDraft(emptyDraft());
                  atEnd.current = true;
                },
              )
            }
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

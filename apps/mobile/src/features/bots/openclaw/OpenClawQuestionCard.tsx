import {
  editOpenClawAnswer,
  initialOpenClawAnswers,
  openClawPromptInput,
  openClawPromptLink,
  openClawQuestionAnswers,
  openClawQuestionIdentity,
  requiresOpenClawPicker,
  type OpenClawAnswerChange,
  type OpenClawDisclosure,
  type OpenClawQuestionResponse,
} from "@renaissancemind/client-runtime/openClawAttention";
import type { EnvironmentId, OpenClawQuestion } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { SecretTextInput } from "../../../components/ui/SecretTextInput";
import { cn } from "../../../lib/cn";
import { useDeadlinePassed } from "../../../lib/clock";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { PendingInputOption } from "../../threads/PendingInputOption";
import { OpenClawAttentionCard } from "./OpenClawAttentionCard";
import { OpenClawConsole } from "./OpenClawConsole";

type Question = typeof OpenClawQuestion.Type;
type Prompt = Question["prompts"][number];

function ResourceHelp({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const { data } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  return (
    <View className="gap-2">
      <AppText className="text-xs text-foreground-muted">
        {gt("Use the OpenClaw console for resource previews and uploads.")}
      </AppText>
      {data && <OpenClawConsole env={env} directory={data} />}
    </View>
  );
}

function AllowedHosts({
  hosts,
  onChange,
  disabled,
}: {
  hosts: string;
  onChange: (hosts: string) => void;
  disabled: boolean;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <View className="gap-1">
        <AppText className="text-xs text-foreground-muted">{gt("Allowed hosts")}</AppText>
        <View className="flex-row items-center gap-2">
          <AppTextInput
            className="min-w-0 flex-1"
            accessibilityLabel={gt("Allowed hosts")}
            editable={!disabled}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            placeholder={gt("None listed")}
            value={hosts}
            onChangeText={onChange}
            returnKeyType="done"
            onSubmitEditing={() => setEditing(false)}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Done")}
            className="size-11 items-center justify-center"
            onPress={() => setEditing(false)}
          >
            <SymbolView name="checkmark" size={18} tintColorClassName="accent-primary" />
          </Pressable>
        </View>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={gt("Edit")}
      disabled={disabled}
      onPress={() => setEditing(true)}
      className="min-h-10 flex-row items-center gap-2 active:opacity-70"
    >
      <SymbolView name="globe" size={15} tintColorClassName="accent-icon-muted" />
      <View className="min-w-0 shrink flex-row flex-wrap items-baseline gap-x-1.5 gap-y-1">
        <AppText className="text-xs text-foreground-muted">{gt("Allowed hosts")}</AppText>
        <AppText className="shrink text-xs">{hosts.trim() || gt("None listed")}</AppText>
      </View>
      <SymbolView name="pencil" size={13} tintColorClassName="accent-icon-muted" />
    </Pressable>
  );
}

export function OpenClawQuestionCard({
  env,
  question,
  disabled,
  respond,
  disclosure,
}: {
  disclosure: OpenClawDisclosure;
  env: EnvironmentId;
  question: Question;
  disabled: boolean;
  respond: (result: OpenClawQuestionResponse) => void;
}) {
  const gt = useGT();
  const expired = useDeadlinePassed(question.expiresAtMs ?? null);
  const [fields, setFields] = useState(() => initialOpenClawAnswers(question));
  const [requestId, setRequestId] = useState(uuidv4);
  const { valid, ...response } = openClawQuestionAnswers(question, fields);
  const first = question.prompts[0];
  const secret = question.prompts.some((p) => p.secret);
  const store = first?.secretStore;
  const identity = openClawQuestionIdentity(question);
  const edit = (prompt: Prompt, change: OpenClawAnswerChange) => {
    disclosure.setExpanded(true);
    setFields(editOpenClawAnswer(fields, prompt, change));
    setRequestId(uuidv4());
  };
  const blocked = disabled || expired;
  return (
    <OpenClawAttentionCard
      disclosure={disclosure}
      title={first?.header || first?.text || gt("Send answers")}
      icon={secret ? { ios: "lock", android: "lock" } : "questionmark.bubble"}
      expiresAtMs={question.expiresAtMs}
      expired={expired}
    >
      {question.prompts.map((p, index) => {
        const field = fields[p.id]!;
        const link = openClawPromptLink(p.url);
        const input = openClawPromptInput(p);
        const onChangeText = (text: string) => edit(p, { text });
        return (
          <View key={p.id} className="gap-2">
            {index > 0 && (
              <AppText className="font-t3-semibold text-sm">{p.header || p.text}</AppText>
            )}
            {p.header && p.header !== p.text ? (
              <AppText
                selectable
                className={cn(
                  "text-sm leading-relaxed text-foreground-secondary",
                  index === 0 && "ps-7 -mt-1",
                )}
              >
                {p.text}
              </AppText>
            ) : null}
            {link && (
              <Pressable
                accessibilityRole="link"
                onPress={() => void tryOpenExternalUrl(link.href)}
                hitSlop={6}
              >
                <AppText className="text-sm text-primary underline">{link.origin}</AppText>
              </Pressable>
            )}
            {p.secretStore && (
              <View className="flex-row flex-wrap items-baseline gap-x-2 gap-y-1">
                <AppText selectable className="shrink font-mono text-xs">
                  {p.secretStore.name}
                </AppText>
                {p.secretStore.reason && p.secretStore.reason !== p.text ? (
                  <AppText className="shrink text-xs text-foreground-muted">
                    {p.secretStore.reason}
                  </AppText>
                ) : null}
              </View>
            )}
            {p.options.length > 0 && (
              <View className="gap-0.5">
                {p.options.map((option, i) => (
                  <PendingInputOption
                    key={option}
                    compact
                    label={option}
                    description={p.optionDescriptions?.[i]}
                    multiple={p.multiple}
                    selected={field.choices.includes(option)}
                    disabled={blocked}
                    onSelect={() => edit(p, { option })}
                  />
                ))}
              </View>
            )}
            {input === "secret" && (
              <SecretTextInput
                key={blocked ? "disabled" : "editable"}
                accessibilityLabel={p.text}
                placeholder=""
                value={blocked ? "" : field.text}
                editable={!blocked}
                onChangeText={onChangeText}
                onSubmitEditing={(text) => {
                  if (text !== field.text) onChangeText(text);
                }}
              />
            )}
            {input && input !== "secret" && (
              <View
                className={
                  input === "other" ? "min-h-11 flex-row items-center gap-2.5 px-2.5" : undefined
                }
              >
                {input === "other" && (
                  <SymbolView name="pencil" size={17} tintColorClassName="accent-icon-muted" />
                )}
                <AppTextInput
                  accessibilityLabel={p.text}
                  appearance={input === "other" ? "plain" : "field"}
                  className={input === "other" ? "min-h-11 min-w-0 flex-1 text-sm" : undefined}
                  placeholder={
                    input === "lines"
                      ? gt("One answer per line")
                      : input === "other"
                        ? gt("Other")
                        : undefined
                  }
                  value={field.text}
                  editable={!blocked}
                  maxLength={8192}
                  multiline
                  autoComplete="off"
                  autoCorrect={false}
                  autoCapitalize="none"
                  spellCheck={false}
                  onChangeText={onChangeText}
                />
              </View>
            )}
            {p.secretStore?.kind === "secret" && (
              <AllowedHosts
                disabled={blocked}
                hosts={field.hosts ?? p.secretStore.allowedHosts?.join(", ") ?? ""}
                onChange={(hosts) => edit(p, { hosts })}
              />
            )}
          </View>
        );
      })}
      {question.prompts.some((p) => p.resource?.preview || p.resource?.upload) && (
        <ResourceHelp env={env} />
      )}
      <View className="flex-row flex-wrap justify-end gap-2 pt-0.5">
        <Button
          size="compact"
          label={gt("Cancel")}
          tone="text"
          disabled={blocked}
          onPress={() => respond({ ...identity, kind: "cancelQuestion" })}
        />
        {!question.prompts.some(requiresOpenClawPicker) && (
          <Button
            size="compact"
            label={
              store
                ? store.existing
                  ? gt("Replace secret")
                  : gt("Save secret")
                : gt("Send answers")
            }
            tone="primary"
            disabled={blocked || !valid}
            onPress={() => respond({ ...identity, kind: "question", requestId, ...response })}
          />
        )}
      </View>
    </OpenClawAttentionCard>
  );
}

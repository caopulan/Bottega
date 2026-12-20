import {
  editOpenClawAnswer,
  initialOpenClawAnswers,
  openClawPromptLink,
  openClawQuestionAnswers,
  openClawQuestionIdentity,
  requiresOpenClawPicker,
  type OpenClawAnswerChange,
  type OpenClawQuestionResponse,
} from "@renaissancemind/client-runtime/openClawAttention";
import type { EnvironmentId, OpenClawQuestion } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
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

function SecretDestination({
  store,
  hosts,
  onChange,
  disabled,
}: {
  store: NonNullable<Prompt["secretStore"]>;
  hosts: string | undefined;
  onChange: (hosts: string) => void;
  disabled: boolean;
}) {
  const gt = useGT();
  return (
    <View className="gap-1 rounded-xl border border-border-subtle bg-subtle px-3 py-2.5">
      <AppText className="font-t3-semibold text-xs">
        {store.existing ? gt("Replace secret") : gt("Save secret")}
      </AppText>
      <AppText selectable className="font-mono text-xs">
        {store.name}
      </AppText>
      {store.reason ? (
        <AppText className="text-xs text-foreground-muted">{store.reason}</AppText>
      ) : null}
      {store.kind === "secret" && (
        <View className="mt-1 gap-1">
          <AppText className="text-xs text-foreground-muted">{gt("Allowed hosts")}</AppText>
          <AppTextInput
            accessibilityLabel={gt("Allowed hosts")}
            editable={!disabled}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            placeholder={gt("None listed")}
            value={hosts ?? store.allowedHosts?.join(", ") ?? ""}
            onChangeText={onChange}
          />
        </View>
      )}
    </View>
  );
}

export function OpenClawQuestionCard({
  env,
  question,
  disabled,
  respond,
}: {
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
    setFields(editOpenClawAnswer(fields, prompt, change));
    setRequestId(uuidv4());
  };
  const blocked = disabled || expired;
  return (
    <OpenClawAttentionCard
      title={first?.header || first?.text || gt("Send answers")}
      icon={secret ? { ios: "lock", android: "lock" } : "questionmark.bubble"}
      variant={secret ? "warning" : "default"}
      expiresAtMs={question.expiresAtMs}
      expired={expired}
    >
      {question.prompts.map((p, index) => {
        const field = fields[p.id]!;
        const link = openClawPromptLink(p.url);
        return (
          <View key={p.id} className="gap-2">
            {index > 0 && (
              <AppText className="font-t3-semibold text-sm">{p.header || p.text}</AppText>
            )}
            {p.header && p.header !== p.text ? (
              <AppText selectable className="text-sm text-foreground-muted">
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
              <SecretDestination
                store={p.secretStore}
                disabled={blocked}
                hosts={field.hosts}
                onChange={(hosts) => edit(p, { hosts })}
              />
            )}
            {p.options.map((option, i) => (
              <PendingInputOption
                key={option}
                label={option}
                description={p.optionDescriptions?.[i]}
                multiple={p.multiple}
                selected={field.choices.includes(option)}
                disabled={blocked}
                onSelect={() => edit(p, { option })}
              />
            ))}
            {(p.allowText || !p.options.length) && !p.resource?.upload && (
              <AppTextInput
                accessibilityLabel={p.text}
                placeholder={
                  p.secretStore
                    ? p.header || p.text
                    : p.answerFormat === "lines"
                      ? gt("One answer per line")
                      : p.options.length
                        ? gt("Other")
                        : undefined
                }
                value={expired && p.secret ? "" : field.text}
                editable={!blocked}
                maxLength={8192}
                multiline={!p.secret}
                secureTextEntry={p.secret}
                autoComplete="off"
                autoCorrect={false}
                autoCapitalize="none"
                spellCheck={false}
                onChangeText={(text) => edit(p, { text })}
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
          tone="secondary"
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

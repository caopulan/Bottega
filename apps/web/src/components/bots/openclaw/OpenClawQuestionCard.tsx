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
import { useGT } from "gt-react";
import { ExternalLinkIcon, KeyRoundIcon, MessageCircleQuestionIcon } from "lucide-react";
import { useState } from "react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { randomUUID } from "~/lib/utils";
import { PendingInputOption } from "../../chat/PendingInputOption";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Textarea } from "../../ui/textarea";
import { OpenClawAttentionCard } from "./OpenClawAttentionCard";
import { OpenClawConsole } from "./OpenClawConnection";
import { useClawDirectory } from "./shared";

type Question = typeof OpenClawQuestion.Type;
type Prompt = Question["prompts"][number];

function ResourceHelp({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const { data } = useClawDirectory(env);
  return (
    <div className="grid gap-1.5 text-xs text-muted-foreground">
      {gt("Use the OpenClaw console for resource previews and uploads.")}
      {data && <OpenClawConsole env={env} directory={data} />}
    </div>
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
    <div className="grid gap-1 rounded-lg border border-border/70 bg-background/60 px-2.5 py-2 text-xs wrap-anywhere">
      <div className="flex flex-wrap items-baseline gap-x-1.5 font-medium">
        <span>{store.existing ? gt("Replace secret") : gt("Save secret")}</span>
        <code>{store.name}</code>
      </div>
      {store.reason && <p className="text-muted-foreground">{store.reason}</p>}
      {store.kind === "secret" && (
        <label className="mt-1 grid gap-1 text-muted-foreground">
          {gt("Allowed hosts")}
          <Input
            size="sm"
            disabled={disabled}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder={gt("None listed")}
            value={hosts ?? store.allowedHosts?.join(", ") ?? ""}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
      )}
    </div>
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
  const [requestId, setRequestId] = useState(randomUUID);
  const { valid, ...response } = openClawQuestionAnswers(question, fields);
  const first = question.prompts[0];
  const secret = question.prompts.some((p) => p.secret);
  const store = first?.secretStore;
  const identity = openClawQuestionIdentity(question);
  const edit = (prompt: Prompt, change: OpenClawAnswerChange) => {
    setFields(editOpenClawAnswer(fields, prompt, change));
    setRequestId(randomUUID());
  };
  const blocked = disabled || expired;
  return (
    <OpenClawAttentionCard
      title={first?.header || first?.text || gt("Send answers")}
      icon={secret ? <KeyRoundIcon /> : <MessageCircleQuestionIcon />}
      variant={secret ? "warning" : "default"}
      expiresAtMs={question.expiresAtMs}
      expired={expired}
    >
      <form
        className="grid min-w-0 gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked && valid) respond({ ...identity, kind: "question", requestId, ...response });
        }}
      >
        {question.prompts.map((p, index) => {
          const field = fields[p.id]!;
          const label = p.header || p.text;
          const link = openClawPromptLink(p.url);
          const textInput = {
            "aria-label": p.text,
            size: "sm" as const,
            autoComplete: "off",
            maxLength: 8192,
            value: expired && p.secret ? "" : field.text,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
              edit(p, { text: e.target.value }),
          };
          return (
            <fieldset key={p.id} className="grid min-w-0 gap-1.5" disabled={blocked}>
              <legend className={index === 0 ? "sr-only" : "mb-1 font-medium wrap-anywhere"}>
                {label}
              </legend>
              {p.header && p.header !== p.text && (
                <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground leading-relaxed">
                  {p.text}
                </p>
              )}
              {link && (
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-fit max-w-full items-center gap-1.5 text-primary underline-offset-2 hover:underline"
                >
                  <ExternalLinkIcon className="size-3 shrink-0" aria-hidden />
                  <span className="wrap-anywhere">{link.origin}</span>
                </a>
              )}
              {p.secretStore && (
                <SecretDestination
                  store={p.secretStore}
                  disabled={blocked}
                  hosts={field.hosts}
                  onChange={(hosts) => edit(p, { hosts })}
                />
              )}
              {p.options.length > 0 && (
                <div className="-ms-2 sm:-ms-1.5">
                  {p.options.map((option, i) => (
                    <PendingInputOption
                      key={option}
                      label={option}
                      description={p.optionDescriptions?.[i]}
                      multiple={p.multiple}
                      isSelected={field.choices.includes(option)}
                      disabled={blocked}
                      onSelect={() => edit(p, { option })}
                    />
                  ))}
                </div>
              )}
              {(p.allowText || !p.options.length) &&
                !p.resource?.upload &&
                (p.answerFormat === "lines" && !p.secret ? (
                  <Textarea {...textInput} rows={3} placeholder={gt("One answer per line")} />
                ) : (
                  <Input
                    {...textInput}
                    type={p.secret ? "password" : "text"}
                    spellCheck={!p.secret}
                    autoCapitalize={p.secret ? "none" : undefined}
                    placeholder={
                      p.secretStore
                        ? p.header || p.text
                        : p.options.length
                          ? gt("Other")
                          : undefined
                    }
                  />
                ))}
            </fieldset>
          );
        })}
        {question.prompts.some((p) => p.resource?.preview || p.resource?.upload) && (
          <ResourceHelp env={env} />
        )}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={blocked}
            onClick={() => respond({ ...identity, kind: "cancelQuestion" })}
          >
            {gt("Cancel")}
          </Button>
          {!question.prompts.some(requiresOpenClawPicker) && (
            <Button type="submit" size="xs" disabled={blocked || !valid}>
              {store
                ? store.existing
                  ? gt("Replace secret")
                  : gt("Save secret")
                : gt("Send answers")}
            </Button>
          )}
        </div>
      </form>
    </OpenClawAttentionCard>
  );
}

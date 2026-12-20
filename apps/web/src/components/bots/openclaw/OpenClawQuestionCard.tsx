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
import { useGT } from "gt-react";
import {
  CheckIcon,
  ExternalLinkIcon,
  GlobeIcon,
  KeyRoundIcon,
  MessageCircleQuestionIcon,
  PencilIcon,
} from "lucide-react";
import { useState } from "react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { cn, randomUUID } from "~/lib/utils";
import { PendingInputOption } from "../../chat/PendingInputOption";
import { SecretRequestField } from "../../chat/SecretRequestField";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../ui/input-group";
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
      <div className="grid min-w-0 grow basis-full gap-2">
        <span className="text-xs text-muted-foreground">{gt("Allowed hosts")}</span>
        <InputGroup>
          <InputGroupInput
            aria-label={gt("Allowed hosts")}
            disabled={disabled}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            placeholder={gt("None listed")}
            value={hosts}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              setEditing(false);
            }}
          />
          <InputGroupAddon align="inline-end">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={gt("Done")}
              onClick={() => setEditing(false)}
            >
              <CheckIcon aria-hidden />
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setEditing(true)}
      className="group flex min-w-0 cursor-pointer items-center gap-2 rounded-md py-1 text-start text-xs text-muted-foreground focus-visible:outline-ring disabled:cursor-default"
    >
      <GlobeIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-1 wrap-anywhere">
        <span>{gt("Allowed hosts")}</span>
        <span className="text-foreground group-hover:underline">
          {hosts.trim() || gt("None listed")}
        </span>
      </span>
      <PencilIcon
        aria-label={gt("Edit")}
        className="size-3 shrink-0 text-icon-muted group-hover:text-foreground"
      />
    </button>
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
  const [requestId, setRequestId] = useState(randomUUID);
  const { valid, ...response } = openClawQuestionAnswers(question, fields);
  const first = question.prompts[0];
  const secret = question.prompts.some((p) => p.secret);
  const store = first?.secretStore;
  const identity = openClawQuestionIdentity(question);
  const edit = (prompt: Prompt, change: OpenClawAnswerChange) => {
    disclosure.setExpanded(true);
    setFields(editOpenClawAnswer(fields, prompt, change));
    setRequestId(randomUUID());
  };
  const blocked = disabled || expired;
  const resources = question.prompts.some((p) => p.resource?.preview || p.resource?.upload);
  const actions = (
    <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
      <Button
        type="button"
        size="sm-pill"
        variant="ghost-muted"
        disabled={blocked}
        onClick={() => respond({ ...identity, kind: "cancelQuestion" })}
      >
        {gt("Cancel")}
      </Button>
      {!question.prompts.some(requiresOpenClawPicker) && (
        <Button type="submit" size="sm-pill" disabled={blocked || !valid}>
          {store ? (store.existing ? gt("Replace secret") : gt("Save secret")) : gt("Send answers")}
        </Button>
      )}
    </div>
  );
  return (
    <OpenClawAttentionCard
      disclosure={disclosure}
      title={first?.header || first?.text || gt("Send answers")}
      icon={secret ? <KeyRoundIcon /> : <MessageCircleQuestionIcon />}
      expiresAtMs={question.expiresAtMs}
      expired={expired}
    >
      <form
        className="grid min-w-0 gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked && valid) respond({ ...identity, kind: "question", requestId, ...response });
        }}
      >
        {question.prompts.map((p, index) => {
          const field = fields[p.id]!;
          const last = index === question.prompts.length - 1;
          const input = openClawPromptInput(p);
          const label = p.header || p.text;
          const link = openClawPromptLink(p.url);
          const textInput = {
            "aria-label": p.text,
            autoComplete: "off",
            maxLength: 8192,
            value: blocked && p.secret ? "" : field.text,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
              edit(p, { text: e.target.value }),
          };
          return (
            <fieldset key={p.id} className="grid min-w-0 gap-2" disabled={blocked}>
              <legend className={index === 0 ? "sr-only" : "mb-1 font-medium wrap-anywhere"}>
                {label}
              </legend>
              {p.header && p.header !== p.text && (
                <p
                  className={cn(
                    "whitespace-pre-wrap wrap-anywhere text-secondary-label leading-relaxed",
                    index === 0 && "ps-6.5 -mt-1",
                  )}
                >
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
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs wrap-anywhere">
                  <code className="font-medium">{p.secretStore.name}</code>
                  {p.secretStore.reason && p.secretStore.reason !== p.text && (
                    <span className="text-muted-foreground">{p.secretStore.reason}</span>
                  )}
                </div>
              )}
              {p.options.length > 0 && (
                <div className="grid min-w-0 gap-0.5">
                  {p.options.map((option, i) => (
                    <PendingInputOption
                      key={option}
                      compact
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
              {input === "lines" && (
                <Textarea {...textInput} rows={3} placeholder={gt("One answer per line")} />
              )}
              {input === "secret" && (
                <SecretRequestField
                  key={blocked ? "disabled" : "editable"}
                  ariaLabel={p.text}
                  input={{ label, placeholder: "", secret: true }}
                  maxLength={textInput.maxLength}
                  value={textInput.value}
                  disabled={blocked}
                  onChange={(text) => edit(p, { text })}
                />
              )}
              {input === "text" && <Input {...textInput} />}
              {last && resources && <ResourceHelp env={env} />}
              {(last || input === "other" || p.secretStore?.kind === "secret") && (
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
                  {input === "other" && (
                    <div className="min-w-0 grow basis-24">
                      <InputGroup variant="ghost">
                        <InputGroupAddon>
                          <PencilIcon aria-hidden className="size-4 text-icon-muted" />
                        </InputGroupAddon>
                        <InputGroupInput {...textInput} placeholder={gt("Other")} />
                      </InputGroup>
                    </div>
                  )}
                  {p.secretStore?.kind === "secret" && (
                    <AllowedHosts
                      disabled={blocked}
                      hosts={field.hosts ?? p.secretStore.allowedHosts?.join(", ") ?? ""}
                      onChange={(hosts) => edit(p, { hosts })}
                    />
                  )}
                  {last && actions}
                </div>
              )}
            </fieldset>
          );
        })}
        {!first && actions}
      </form>
    </OpenClawAttentionCard>
  );
}

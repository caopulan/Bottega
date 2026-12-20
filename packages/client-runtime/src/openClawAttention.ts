import type { OpenClawApproval, OpenClawQuestion } from "@renaissancemind/contracts";

type Question = typeof OpenClawQuestion.Type;
type Prompt = Question["prompts"][number];
type Field = {
  readonly choices: readonly string[];
  readonly text: string;
  readonly hosts?: string;
};
type Fields = Readonly<Record<string, Field>>;

export function openClawQuestionIdentity(question: Question) {
  return {
    id: question.id,
    ...(question.runId && { runId: question.runId }),
    ...(question.expiresAtMs !== undefined && { expiresAtMs: question.expiresAtMs }),
  };
}

export function openClawQuestionKey(
  question: Question,
  sessionId: string | null,
  ...scope: string[]
) {
  return JSON.stringify([...scope, sessionId, question.id, question.runId, question.expiresAtMs]);
}

export function openClawPromptLink(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return { href: url.href, origin: url.origin };
    }
  } catch {
    return null;
  }
  return null;
}

export function initialOpenClawAnswers(question: Question): Fields {
  return Object.fromEntries(
    question.prompts.map((p) => {
      const defaults = p.secret ? [] : (p.defaultAnswers ?? []);
      const values = p.multiple ? defaults : defaults.slice(0, 1);
      const choices = values.filter((value) => p.options.includes(value));
      const other = p.resource?.upload ? [] : values.filter((value) => !p.options.includes(value));
      return [p.id, { choices, text: other.join("\n") }];
    }),
  );
}

export type OpenClawAnswerChange = { text: string } | { option: string } | { hosts: string };

export function editOpenClawAnswer(
  fields: Fields,
  prompt: Prompt,
  change: OpenClawAnswerChange,
): Fields {
  const current = fields[prompt.id]!;
  if ("hosts" in change) return { ...fields, [prompt.id]: { ...current, hosts: change.hosts } };
  if ("text" in change)
    return {
      ...fields,
      [prompt.id]: {
        ...current,
        choices: prompt.multiple ? current.choices : [],
        text: change.text,
      },
    };
  const selected = current.choices;
  const option = change.option;
  const choices = selected.includes(option)
    ? selected.filter((value) => value !== option)
    : prompt.multiple
      ? [...selected, option]
      : [option];
  return { ...fields, [prompt.id]: { choices, text: prompt.multiple ? current.text : "" } };
}

export function requiresOpenClawPicker(prompt: Prompt) {
  return Boolean(prompt.resource?.upload && !prompt.options.length);
}

export function openClawQuestionAnswers(question: Question, fields: Fields) {
  const answers = Object.fromEntries(
    question.prompts.map((p) => {
      const field = fields[p.id]!;
      const custom =
        p.answerFormat === "lines" && !p.secret ? field.text.split(/\r?\n/u) : [field.text];
      const values = custom
        .map((value) => (p.secret || p.presentation === "form" ? value : value.trim()))
        .filter(Boolean);
      return [p.id, [...field.choices, ...values]];
    }),
  );
  const valid = question.prompts.every((p) => {
    const values = answers[p.id]!;
    return (
      !requiresOpenClawPicker(p) &&
      ((p.allowEmpty && !p.secretStore) || values.length > 0) &&
      (p.multiple || values.length <= 1) &&
      values.every((value) => value.length <= 8192)
    );
  });
  const first = question.prompts[0];
  const hosts = first?.secretStore?.kind === "secret" ? fields[first.id]?.hosts : undefined;
  if (hosts === undefined) return { answers, valid };
  const secretStoreAllowedHosts = [...new Set(hosts.split(/[,，\s]+/u).filter(Boolean))];
  return {
    answers,
    secretStoreAllowedHosts,
    valid:
      valid &&
      secretStoreAllowedHosts.length <= 128 &&
      secretStoreAllowedHosts.every((host) => host.length <= 253),
  };
}

export function openClawApprovalDetails(approval: typeof OpenClawApproval.Type) {
  const context = [
    ...new Set(
      [approval.pluginId, approval.toolName, approval.host, approval.nodeId].filter(
        (value) => value && value !== approval.title,
      ),
    ),
  ].join(" · ");
  const description = approval.description ?? approval.detail;
  const command =
    approval.kind === "system-agent" && approval.command === description
      ? undefined
      : approval.command;
  const allowed = approval.allowedDecisions ?? (["allow-once", "deny"] as const);
  const decisions = (["deny", "allow-always", "allow-once"] as const).filter((decision) =>
    allowed.some((value) => value === decision),
  );
  return { command, description, context, decisions };
}

export type OpenClawQuestionResponse = ReturnType<typeof openClawQuestionIdentity> &
  (
    | { kind: "cancelQuestion" }
    | {
        kind: "question";
        requestId: string;
        answers: Record<string, string[]>;
        secretStoreAllowedHosts?: string[];
      }
  );

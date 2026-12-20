import { useAtomValue } from "@effect/atom-react";
import {
  consentRequestDisplay,
  consentRequestFailureMessage,
  type ConsentRequestItem,
} from "@renaissancemind/client-runtime/consent-request";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@renaissancemind/client-runtime/state/runtime";
import type {
  ConsentRequestAnswerInput,
  EnvironmentId,
  OrchestrationV2ProjectedTurnItem,
} from "@renaissancemind/contracts";
import { pipe } from "effect/Function";
import { T, useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  LockIcon,
  MinusIcon,
  ShieldCheckIcon,
  ZapIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { WorkLogRow } from "./WorkLog";

export function ConsentRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: ConsentRequestItem;
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
}) {
  const m = useMessages();
  const { item } = props;
  const display = consentRequestDisplay(item, props.visibility, m);
  if (display.kind !== "pending") {
    const Icon =
      display.kind === "pending-elsewhere"
        ? LockIcon
        : display.outcome === "auto-approved"
          ? ZapIcon
          : display.outcome === "approved"
            ? CheckIcon
            : MinusIcon;
    return (
      <Collapsible data-v2-item-type={item.type}>
        <CollapsibleTrigger
          nativeButton={false}
          render={
            <WorkLogRow
              icon={<Icon className="size-3.5 text-icon-muted" aria-hidden />}
              label={
                <>
                  {item.label} · {display.label}
                </>
              }
              trailing={<ChevronDownIcon className="size-3.5 text-icon-muted" aria-hidden />}
            />
          }
        />
        <CollapsiblePanel>
          <div className="flex min-w-0 flex-col gap-1.5 pt-2 pb-1 pl-5 text-xs">
            <p className="wrap-anywhere text-muted-foreground">{item.reason}</p>
            {item.details !== undefined ? (
              <pre className="overflow-x-auto rounded-lg bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-foreground">
                {item.details}
              </pre>
            ) : null}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    );
  }
  return <PendingConsentRequest environmentId={props.environmentId} item={item} />;
}

function PendingConsentRequest(props: {
  readonly environmentId: EnvironmentId;
  readonly item: ConsentRequestItem;
}) {
  const gt = useGT();
  const m = useMessages();
  const answer = useAtomCommand(serverEnvironment.answerConsentRequest, {
    label: "answer consent request",
    reportFailure: false,
  });
  const canAnswer = useAtomValue(
    serverEnvironment.answerConsentRequest.permissionAtom(props.environmentId),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two clicks can land before a render.
  const inFlight = useRef(false);

  const send = async (reply: ConsentRequestAnswerInput["answer"]) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await answer({
      environmentId: props.environmentId,
      input: {
        threadId: props.item.threadId,
        turnItemId: props.item.id,
        answer: reply,
      },
    }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
    pipe(
      squashAtomCommandFailure(result),
      (failure) => consentRequestFailureMessage(failure, m),
      setError,
    );
  };
  const disabled = submitting || !canAnswer;

  return (
    <section
      data-v2-item-type={props.item.type}
      aria-label={gt("Authorization request: {label}", { label: props.item.label })}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/60 bg-card p-4"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <ShieldCheckIcon className="size-3.5 shrink-0 text-icon-muted" aria-hidden />
          <span className="min-w-0 wrap-anywhere">{props.item.label}</span>
        </h3>
        <p className="wrap-anywhere text-xs text-muted-foreground">{props.item.reason}</p>
      </div>
      {props.item.details !== undefined ? (
        <pre className="max-h-48 overflow-auto rounded-lg bg-muted/40 p-2.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-foreground">
          {props.item.details}
        </pre>
      ) : null}
      {error !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : !canAnswer ? (
        <p className="text-xs text-muted-foreground">
          <T>Only someone who can run agents on this machine can approve or decline it.</T>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost-muted"
          disabled={disabled}
          onClick={() => void send("decline")}
        >
          <T>Decline</T>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => void send("approve_thread")}
        >
          <T>Always in this thread</T>
        </Button>
        <Button type="button" size="sm" disabled={disabled} onClick={() => void send("approve")}>
          <T>Approve</T>
        </Button>
      </div>
    </section>
  );
}

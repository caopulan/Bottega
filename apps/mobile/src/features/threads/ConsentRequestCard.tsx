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
import { T, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, View, type ColorValue } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

const LOCK_SYMBOL: AppSymbolName = { ios: "lock", android: "lock" };
const BOLT_SYMBOL: AppSymbolName = { ios: "bolt", android: "bolt" };

export function ConsentRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly iconColor: ColorValue;
}) {
  const m = useMessages();
  const { item, visibility } = props.projectedItem;
  const [open, setOpen] = useState(false);
  if (item.type !== "consent_request") return null;
  const display = consentRequestDisplay(item, visibility, m);
  if (display.kind === "pending") {
    return <PendingConsentRequest environmentId={props.environmentId} item={item} />;
  }
  const icon: AppSymbolName =
    display.kind === "pending-elsewhere"
      ? LOCK_SYMBOL
      : display.outcome === "auto-approved"
        ? BOLT_SYMBOL
        : display.outcome === "approved"
          ? "checkmark"
          : "minus";
  return (
    <View className="mb-3 gap-2 px-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        className="min-h-9 flex-row items-center gap-2"
      >
        <SymbolView name={icon} size={13} tintColor={props.iconColor} type="monochrome" />
        <Text className="flex-1 font-sans text-sm text-foreground-muted" numberOfLines={2}>
          {item.label} · {display.label}
        </Text>
      </Pressable>
      {open ? (
        <View className="gap-1.5 pl-5">
          <Text selectable className="font-sans text-xs text-foreground-muted">
            {item.reason}
          </Text>
          {item.details !== undefined ? (
            <View className="rounded-xl bg-surface-subtle p-2.5">
              <Text selectable className="font-mono text-xs text-foreground">
                {item.details}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function PendingConsentRequest(props: {
  readonly environmentId: EnvironmentId;
  readonly item: ConsentRequestItem;
}) {
  const m = useMessages();
  const gt = useGT();
  const answer = useAtomCommand(serverEnvironment.answerConsentRequest, {
    label: "answer consent request",
    reportFailure: false,
  });
  const canAnswer = useAtomValue(
    serverEnvironment.answerConsentRequest.permissionAtom(props.environmentId),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two taps can land before a re-render; this guard is synchronous.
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

  return (
    <View className="mb-3 gap-3 rounded-[20px] border border-border bg-card-alt p-4">
      <View className="gap-1">
        <Text className="font-t3-bold text-base text-foreground">{props.item.label}</Text>
        <Text className="font-sans text-xs text-foreground-muted">{props.item.reason}</Text>
      </View>
      {props.item.details !== undefined ? (
        <View className="rounded-xl bg-surface-subtle p-2.5">
          <Text selectable className="font-mono text-xs text-foreground">
            {props.item.details}
          </Text>
        </View>
      ) : null}
      {error !== null ? (
        <Text accessibilityRole="alert" className="font-sans text-sm text-danger-foreground">
          {error}
        </Text>
      ) : !canAnswer ? (
        <Text className="font-sans text-xs text-foreground-muted">
          <T>Only someone who can run agents on this machine can approve or decline it.</T>
        </Text>
      ) : null}
      <Button
        label={gt("Approve")}
        tone="primary"
        fullWidth
        disabled={submitting || !canAnswer}
        onPress={() => void send("approve")}
      />
      <Button
        label={gt("Always in this thread")}
        tone="secondary"
        fullWidth
        disabled={submitting || !canAnswer}
        onPress={() => void send("approve_thread")}
      />
      <Button
        label={gt("Decline")}
        tone="text"
        disabled={submitting || !canAnswer}
        onPress={() => void send("decline")}
      />
    </View>
  );
}

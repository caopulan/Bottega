import {
  openClawAttentionItems,
  type OpenClawAttentionSelection,
} from "@renaissancemind/client-runtime/openClawAttention";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawSessionRef,
  type OpenClawChat,
  type OpenClawOperate,
} from "@renaissancemind/contracts";
import { useState } from "react";
import { View } from "react-native";
import { OpenClawApprovalCard } from "./OpenClawApprovalCard";
import { OpenClawQuestionCard } from "./OpenClawQuestionCard";

export function OpenClawAttention({
  env,
  target,
  chat,
  scopes,
  disabled,
  submit,
}: {
  env: EnvironmentId;
  target: typeof OpenClawSessionRef.Type;
  chat: Pick<typeof OpenClawChat.Type, "approvals" | "questions" | "sessionId">;
  scopes: readonly string[];
  disabled: boolean;
  submit: (action: typeof OpenClawOperate.Type) => void;
}) {
  const session = { ...target, ...(chat.sessionId && { sessionId: chat.sessionId }) };
  const [selection, setSelection] = useState<OpenClawAttentionSelection>();
  const items = openClawAttentionItems(
    chat,
    [env, target.bindingId, target.agentId, target.sessionKey],
    selection,
    setSelection,
  );
  if (!items.length) return null;
  return (
    <View className="min-w-0 rounded-2xl border border-border-subtle bg-grouped-card px-4">
      {items.map((item) => {
        const { key, disclosure } = item;
        if (item.kind === "approval") {
          const { approval } = item;
          return (
            <OpenClawApprovalCard
              key={key}
              disclosure={disclosure}
              approval={approval}
              disabled={disabled || !openClawAllows(scopes, "approval")}
              onDecide={(decision) =>
                submit({
                  ...session,
                  kind: "approval",
                  approvalKind: approval.kind,
                  id: approval.id,
                  decision,
                  ...(approval.runId && { runId: approval.runId }),
                })
              }
            />
          );
        }
        return (
          <OpenClawQuestionCard
            key={key}
            disclosure={disclosure}
            env={env}
            question={item.question}
            disabled={disabled || !openClawAllows(scopes, "question")}
            respond={(reply) => submit({ ...session, ...reply })}
          />
        );
      })}
    </View>
  );
}

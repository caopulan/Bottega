import { openClawQuestionKey } from "@renaissancemind/client-runtime/openClawAttention";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawSessionRef,
  type OpenClawChat,
  type OpenClawOperate,
} from "@renaissancemind/contracts";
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
  chat: typeof OpenClawChat.Type;
  scopes: readonly string[];
  disabled: boolean;
  submit: (action: typeof OpenClawOperate.Type) => void;
}) {
  const session = { ...target, ...(chat.sessionId && { sessionId: chat.sessionId }) };
  return (
    <>
      {chat.approvals.map((approval) => (
        <OpenClawApprovalCard
          key={approval.kind + approval.id}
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
      ))}
      {chat.questions.map((question) => (
        <OpenClawQuestionCard
          key={openClawQuestionKey(
            question,
            chat.sessionId,
            env,
            target.bindingId,
            target.sessionKey,
          )}
          env={env}
          question={question}
          disabled={disabled || !openClawAllows(scopes, "question")}
          respond={(reply) => submit({ ...session, ...reply })}
        />
      ))}
    </>
  );
}

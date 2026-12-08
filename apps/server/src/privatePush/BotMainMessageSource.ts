import {
  BotAppearance,
  isListedThreadLineage,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@renaissancemind/contracts";
import { looksLikeInterimNarration } from "@renaissancemind/shared/orchestrationV2Timeline";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as BotStore from "../bots/BotStore.ts";
import * as OpenClawBots from "../bots/openclaw/service.ts";
import * as OrchestratorV2 from "../orchestration-v2/Orchestrator.ts";
import type { BotMainMessage } from "./BotMainMessage.ts";

const decodeAppearance = Schema.decodeUnknownOption(Schema.fromJsonString(BotAppearance));

export function finalHomeReply(
  run: Pick<OrchestrationV2Run, "id" | "rootNodeId" | "status">,
  items: ReadonlyArray<OrchestrationV2TurnItem>,
  messages: ReadonlyArray<OrchestrationV2ConversationMessage>,
  nodes: ReadonlyArray<
    Pick<OrchestrationV2ExecutionNode, "id" | "kind" | "runId" | "rootNodeId" | "parentNodeId">
  >,
): Pick<BotMainMessage, "messageId" | "text" | "createdAt"> | null {
  if (run.status !== "completed" || !run.rootNodeId) return null;
  const answerNodes = new Set([run.rootNodeId]);
  for (const node of nodes) {
    if (
      node.kind === "assistant_message" &&
      node.runId === run.id &&
      node.parentNodeId === run.rootNodeId &&
      node.rootNodeId === run.rootNodeId
    )
      answerNodes.add(node.id);
  }
  let last: Extract<OrchestrationV2TurnItem, { type: "assistant_message" }> | undefined;
  for (const item of items) {
    if (
      item.type !== "assistant_message" ||
      item.runId !== run.id ||
      !item.nodeId ||
      !answerNodes.has(item.nodeId) ||
      item.parentItemId !== null ||
      item.status !== "completed" ||
      item.streaming ||
      item.delivery === "async" ||
      item.phase === "commentary" ||
      item.phase === "partial_answer"
    )
      continue;
    if (last?.phase === "final_answer" && item.phase !== "final_answer") continue;
    if (
      !last ||
      (item.phase === "final_answer" && last.phase !== "final_answer") ||
      item.ordinal > last.ordinal
    ) {
      last = item;
    }
  }
  if (!last) return null;
  const message = messages.find(
    (m) => m.id === last.messageId && m.role === "assistant" && !m.streaming,
  );
  const body = (message?.text || last.text).trim();
  const attachments = message?.attachments.length ? message.attachments : last.attachments;
  const text = body || attachments?.map((attachment) => attachment.name).join(", ") || "";
  if (!text || (last.phase === undefined && looksLikeInterimNarration(text))) return null;
  return {
    messageId: last.messageId,
    text,
    createdAt: DateTime.toEpochMillis(last.completedAt ?? last.updatedAt),
  };
}

export class BotMainMessageSource extends Context.Service<
  BotMainMessageSource,
  {
    readonly messages: Stream.Stream<BotMainMessage>;
  }
>()("bottega/privatePush/BotMainMessageSource") {}

export const layer = Layer.effect(
  BotMainMessageSource,
  Effect.gen(function* () {
    const bots = yield* BotStore.BotStore;
    const orchestrator = yield* OrchestratorV2.OrchestratorV2;
    const openClaw = yield* OpenClawBots.OpenClawBots;

    const readNative = Effect.fn("BotMainMessageSource.readNative")(function* (
      run: OrchestrationV2Run,
    ) {
      if (!(yield* bots.enabled) || !run.rootNodeId) return null;
      const [owner] = yield* bots.sql<{ id: string; name: string; appearance: string | null }>`
      SELECT id, name, appearance_json AS appearance FROM bots
      WHERE home_thread_id = ${run.threadId} AND lifecycle = 'active'
    `;
      if (!owner) return null;
      const records = yield* orchestrator.getThreadRecords(
        run.threadId,
        ["messages", "turnItems", "nodes"],
        {
          messageRunIds: [run.id],
          messageRoles: ["assistant"],
          turnItemRunId: run.id,
          nodeRunId: run.id,
          turnItemTypes: ["assistant_message"],
          turnItemStatuses: ["completed"],
        },
      );
      if (
        records.thread.archivedAt ||
        records.thread.deletedAt ||
        !isListedThreadLineage(records.thread.lineage)
      )
        return null;
      const reply = finalHomeReply(run, records.turnItems, records.messages, records.nodes);
      if (!reply) return null;
      const appearance = Option.getOrUndefined(decodeAppearance(owner.appearance));
      return {
        ...reply,
        target: { kind: "bot", botId: owner.id, threadId: run.threadId },
        title: owner.name,
        ...(appearance && { avatar: { kind: "mascot", ...appearance } }),
      } satisfies BotMainMessage;
    });

    const nativeMessages = orchestrator.streamDomainEvents.pipe(
      Stream.retry(Schedule.spaced("1 second")),
      Stream.orDie,
      Stream.filter((event) => event.type === "run.updated"),
      Stream.map((event) => event.payload),
      Stream.filter((run) => run.status === "completed" && run.rootNodeId !== null),
      Stream.mapEffect((run) =>
        readNative(run).pipe(
          Effect.catch((error) =>
            Effect.logWarning("Could not read a Bot home reply", {
              threadId: run.threadId,
              error: error._tag,
            }).pipe(Effect.as(null)),
          ),
        ),
      ),
      Stream.filter((message) => message !== null),
    );
    return BotMainMessageSource.of({
      messages: Stream.merge(nativeMessages, openClaw.mainMessages),
    });
  }),
);

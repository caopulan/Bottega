import { expect, it } from "@effect/vitest";
import {
  ChatAttachmentId,
  MessageId,
  NodeId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2TurnItem,
} from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import { finalHomeReply } from "./BotMainMessageSource.ts";

const nodeId = NodeId.make("root");
const runId = RunId.make("run");
const run = { id: runId, rootNodeId: nodeId, status: "completed" } as const;
const stamp = DateTime.makeUnsafe(1000);
type Answer = Extract<OrchestrationV2TurnItem, { type: "assistant_message" }>;
const item = (ordinal: number, overrides: Partial<Answer> = {}): Answer => ({
  type: "assistant_message",
  id: TurnItemId.make("item-" + ordinal),
  threadId: ThreadId.make("bot-home:example"),
  runId,
  nodeId,
  providerThreadId: null,
  providerTurnId: null,
  parentItemId: null,
  nativeItemRef: null,
  messageId: MessageId.make("message-" + ordinal),
  ordinal,
  status: "completed",
  completedAt: stamp,
  startedAt: stamp,
  updatedAt: stamp,
  title: null,
  streaming: false,
  text: "Answer " + ordinal,
  ...overrides,
});

it("selects the root's final Bot reply, without sending progress, child, or secondary answers", () => {
  const progress = [
    item(1, { phase: "commentary" }),
    item(2, { phase: "partial_answer" }),
    item(3, { nodeId: NodeId.make("child") }),
    item(4, { streaming: true }),
    item(5, { delivery: "async" }),
    item(6, { parentItemId: TurnItemId.make("tool") }),
  ];
  expect(finalHomeReply(run, progress, [], [])).toBeNull();
  const result = finalHomeReply(
    run,
    [...progress, item(7, { phase: "final_answer" }), item(8, { phase: "commentary" })],
    [],
    [],
  );
  expect(result).toEqual({ messageId: "message-7", text: "Answer 7", createdAt: 1000 });
  expect(finalHomeReply({ ...run, status: "cancelled" }, [item(7)], [], [])).toBeNull();
});

it("delivers unphased providers' last answer and attachment-only replies", () => {
  expect(finalHomeReply(run, [item(2), item(1)], [], [])?.text).toBe("Answer 2");
  expect(finalHomeReply(run, [item(2, { text: "Let me check that." })], [], [])).toBeNull();
  const reply = item(3, {
    phase: "final_answer",
    text: "",
    attachments: [
      {
        id: ChatAttachmentId.make("render"),
        type: "image",
        name: "Result.png",
        sizeBytes: 1024,
        mimeType: "image/png",
      },
    ],
  });
  expect(finalHomeReply(run, [reply], [], [])?.text).toBe("Result.png");
});

it("reads the provider's message node under the main run and excludes replies attached to a subagent", () => {
  const answer = NodeId.make("answer"),
    child = NodeId.make("child");
  const nodes = [
    { id: answer, kind: "assistant_message", runId, parentNodeId: nodeId, rootNodeId: nodeId },
    {
      id: child,
      kind: "assistant_message",
      runId,
      parentNodeId: NodeId.make("delegation"),
      rootNodeId: nodeId,
    },
  ] as const;
  expect(
    finalHomeReply(run, [item(2, { nodeId: answer }), item(3, { nodeId: child })], [], nodes)
      ?.messageId,
  ).toBe("message-2");
});

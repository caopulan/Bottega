import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";
import {
  discussionAttachments,
  discussionPreview,
  discussionTurnError,
  parseRoomReply,
} from "./replyProjection.js";

NodeTest.test(
  "the linked discussion never publishes a partial proposal or transport envelope",
  () => {
    const reply = '一行\n第二行 "引用" 😀';
    const raw = "```json\n" + JSON.stringify({ proposal: "private instruction", reply }) + "\n```";
    for (let index = 0; index <= raw.length; index++) {
      const preview = discussionPreview(raw.slice(0, index), true);
      NodeAssert.equal(reply.startsWith(preview), true);
    }
    NodeAssert.equal(discussionPreview(raw, true), reply);
    NodeAssert.equal(
      discussionPreview('{"reply":"first\\nsecond", "proposal":"never visible', true),
      "first\nsecond",
    );
    NodeAssert.equal(discussionPreview('{"reply":"hello \\u4f', true), "hello ");
    NodeAssert.equal(discussionPreview("normal reply", false), "normal reply");

    const tagged = `${reply}\n\n<worker_proposal>\nRun vitest on auth.test.ts\n</worker_proposal>`;
    for (let index = 0; index <= tagged.length; index++) {
      const preview = discussionPreview(tagged.slice(0, index), true);
      NodeAssert.equal(reply.startsWith(preview), true);
    }
    NodeAssert.deepEqual(parseRoomReply(tagged, true), {
      text: reply,
      proposal: "Run vitest on auth.test.ts",
    });
    NodeAssert.deepEqual(parseRoomReply(raw, true), {
      text: reply,
      proposal: "private instruction",
    });
    NodeAssert.equal(parseRoomReply(tagged, false).proposal, null);

    for (let index = 0; index <= "NO_REPLY".length; index++) {
      NodeAssert.equal(discussionPreview("NO_REPLY".slice(0, index), false), "");
    }
    NodeAssert.equal(discussionPreview("NO_REPLY needed", false), "NO_REPLY needed");
    NodeAssert.deepEqual(parseRoomReply("  NO_REPLY  ", false), {
      text: "",
      proposal: null,
      silent: true,
    });
  },
);

NodeTest.test("only explicit non-sensitive web attachments become external references", () => {
  const payload = {
    attachments: [
      {
        url: "https://example.com/report.pdf",
        name: "report.pdf",
        mimeType: "application/pdf",
        sizeBytes: 123,
      },
      { url: "file:///private/example.txt" },
      { url: "/private/example.txt" },
      { url: "https://user:password@example.com/" },
      { url: "javascript:alert(1)" },
    ],
    mediaUrls: ["https://example.com/report.pdf"],
  };
  NodeAssert.deepEqual(discussionAttachments(payload), [
    {
      type: "file",
      name: "report.pdf",
      mimeType: "application/pdf",
      sizeBytes: 123,
      reference: { kind: "external", url: "https://example.com/report.pdf" },
    },
  ]);
  NodeAssert.deepEqual(discussionAttachments({ ...payload, sensitiveMedia: true }), []);
});

NodeTest.test(
  "surfaces the current run's OpenClaw error before falling back to error payloads or generic guidance",
  () => {
    const deliveryId = "a".repeat(64);
    const authError =
      'Auth profile "openai:account-123" uses oauth auth, but openai/openai-responses requires an OpenAI API key profile.';
    NodeAssert.equal(
      discussionTurnError({ lastRunId: deliveryId, lastRunError: authError }, deliveryId, [
        "Your request couldn't be completed.",
      ]),
      authError,
    );
    NodeAssert.equal(
      discussionTurnError({ lastRunId: "b".repeat(64), lastRunError: "stale error" }, deliveryId),
      "The Agent could not complete the Bottega turn. Check model authentication and session state in OpenClaw.",
    );
    NodeAssert.equal(
      discussionTurnError({ lastRunId: deliveryId }, deliveryId, [
        "Your request couldn't be completed.",
        "⚠️ Context overflow — prompt too large for this model.",
      ]),
      "Context overflow — prompt too large for this model.",
    );
    const oversized = "x".repeat(999) + "😀";
    const clipped = discussionTurnError(
      { activeWriterRunId: deliveryId, lastRunError: oversized },
      deliveryId,
    );
    NodeAssert.equal(clipped.length <= 1000, true);
    NodeAssert.equal(clipped, "x".repeat(999));
  },
);

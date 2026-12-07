import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";
import { discussionAttachments, discussionPreview } from "./replyProjection.js";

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

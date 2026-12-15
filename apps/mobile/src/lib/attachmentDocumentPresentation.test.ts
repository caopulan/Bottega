import { filePreviewKind } from "@renaissancemind/shared/filePreview";
import { expect, it } from "vite-plus/test";

import { resolveAttachmentDocumentKind } from "./attachmentDocumentPresentation";

it.each([
  [
    "report.docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "unsupported",
  ],
  [
    "budget.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "unsupported",
  ],
  [
    "deck.pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "unsupported",
  ],
  ["report.docx", "text/plain", "text"],
  ["report.docx", "application/octet-stream", "unsupported"],
  ["chart.mmd", "text/vnd.mermaid", "text"],
  ["chart.mermaid", "text/plain", "text"],
  ["chart.mmd", "application/octet-stream", "unsupported"],
  ["font.ttf", "font/ttf", "unsupported"],
] as const)("preserves mobile's existing path for %s (%s)", (name, mimeType, expected) => {
  expect(filePreviewKind({ name, mimeType }, { richDocuments: false })).toBe(expected);
});

it.each([
  ["notes.rtf", "text/rtf", true, false, "unsupported"],
  ["notes.rtf", "application/rtf", true, true, "unsupported"],
  ["analysis.ipynb", "application/json", true, false, "ipynb"],
  ["analysis.ipynb", "application/x-ipynb+json", true, true, "text"],
  ["book.epub", "application/epub+zip", true, false, "epub"],
  ["book.epub", "application/epub+zip", true, true, "unsupported"],
] as const)(
  "routes %s (%s, local=%s) to %s in attachment documents",
  (name, mimeType, hasEnvironment, hasLocalAttachment, expected) => {
    expect(
      resolveAttachmentDocumentKind({
        name,
        mimeType,
        hasEnvironment,
        hasLocalAttachment,
      }),
    ).toBe(expected);
  },
);

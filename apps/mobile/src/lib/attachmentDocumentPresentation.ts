import { filePreviewKind, type FilePreviewKind } from "@renaissancemind/shared/filePreview";

export function resolveAttachmentDocumentKind(input: {
  readonly name: string;
  readonly mimeType: string;
  readonly hasEnvironment: boolean;
  readonly hasLocalAttachment: boolean;
}): FilePreviewKind {
  const richKind = filePreviewKind(input);
  if (
    (richKind === "epub" || richKind === "ipynb") &&
    !input.hasLocalAttachment &&
    input.hasEnvironment
  ) {
    return richKind;
  }
  if (richKind === "rtf") return "unsupported";
  return filePreviewKind(input, { richDocuments: false });
}

export function attachmentDocumentPresentation(input: {
  kind: FilePreviewKind;
  hasTable: boolean;
  hasEnvironment: boolean;
  rendered: boolean;
}) {
  const renderedMode = input.hasTable
    ? "table"
    : input.kind === "markdown" && input.hasEnvironment
      ? "markdown"
      : input.kind === "html"
        ? "html"
        : null;
  return {
    renderedMode,
    activeMode: input.rendered && renderedMode !== null ? renderedMode : "source",
  } as const;
}

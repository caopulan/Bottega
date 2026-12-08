// @effect-diagnostics nodeBuiltinImport:off -- Gateway chat.send accepts base64 bytes from the host's attachment store.
import * as NodeFSP from "node:fs/promises";
import {
  type ChatAttachment,
  getProviderAttachmentLimitError,
  OpenClawError,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import {
  parseThreadSegmentFromAttachmentId,
  PENDING_ATTACHMENT_THREAD_SEGMENT,
  resolveAttachmentPath,
  resolveAttachmentPathById,
  toSafeThreadAttachmentSegment,
} from "../../attachmentStore.ts";
import { claimPendingAttachments } from "../../orchestration-v2/AttachmentClaims.ts";
import { invalid } from "./wire.ts";

export interface OpenClawGatewayAttachment {
  type: "image" | "file";
  mimeType: string;
  fileName: string;
  content: string;
}
function invalidBudget(files: readonly ChatAttachment[]) {
  return (
    !!getProviderAttachmentLimitError(files) ||
    new Set(files.map((file) => file.id)).size !== files.length ||
    files.some((file) => file.type !== "file" && file.type !== "image") ||
    files.reduce((bytes, file) => bytes + file.sizeBytes, 0) > PROVIDER_SEND_TURN_MAX_FILE_BYTES
  );
}

export const claimOpenClawAttachments = Effect.fn("OpenClawAttachments.claim")(function* (
  owner: string,
  requestId: string,
  files: readonly ChatAttachment[],
) {
  if (
    invalidBudget(files) ||
    files.some(
      (file) => parseThreadSegmentFromAttachmentId(file.id) !== PENDING_ATTACHMENT_THREAD_SEGMENT,
    )
  )
    return yield* new OpenClawError({ reason: "invalid" });
  const claim = yield* claimPendingAttachments({
    threadId: owner,
    stableKey: requestId,
    attachments: files,
  }).pipe(Effect.mapError(() => new OpenClawError({ reason: "invalid" })));
  return claim.attachments;
});

export async function resolveOpenClawAttachments(
  attachmentsDir: string,
  files: readonly ChatAttachment[],
  owner?: string,
  limits?: { maxBytes: number; maxImageBytes: number; maxPayload: number },
): Promise<OpenClawGatewayAttachment[]> {
  if (
    invalidBudget(files) ||
    (limits &&
      (files.some(
        (file) => file.sizeBytes > (file.type === "image" ? limits.maxImageBytes : limits.maxBytes),
      ) ||
        files.reduce((bytes, file) => bytes + 4 * Math.ceil(file.sizeBytes / 3), 0) >
          limits.maxPayload))
  )
    throw invalid("invalid");
  const result: OpenClawGatewayAttachment[] = [];
  for (const file of files) {
    const segment = parseThreadSegmentFromAttachmentId(file.id);
    if (
      segment !== PENDING_ATTACHMENT_THREAD_SEGMENT &&
      (!owner || !segment || segment !== toSafeThreadAttachmentSegment(owner))
    )
      throw invalid("forbidden");
    if (file.type !== "image" && file.type !== "file") throw invalid("unsupported");
    const path = resolveAttachmentPathById({ attachmentsDir, attachmentId: file.id });
    if (!path) throw invalid("missing");
    if (path !== resolveAttachmentPath({ attachmentsDir, attachment: file }))
      throw invalid("invalid");
    const handle = await NodeFSP.open(path, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || !stat.size || stat.size !== file.sizeBytes) throw invalid("invalid");
      const data = await handle.readFile();
      if (data.length !== file.sizeBytes) throw invalid("invalid");
      result.push({
        type: file.type === "image" ? "image" : "file",
        mimeType: file.mimeType,
        fileName: file.name,
        content: data.toString("base64"),
      });
    } finally {
      await handle.close();
    }
  }
  return result;
}

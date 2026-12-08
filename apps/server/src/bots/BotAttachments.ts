import { BotRequestError, ChatAttachment, type ThreadId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import type { ServerConfig } from "../config.ts";
import type { DocumentText } from "../provider/DocumentText.ts";
import * as Claims from "../orchestration-v2/AttachmentClaims.ts";

const serialized = Schema.fromJsonString(ChatAttachment);
const decode = Schema.decodeEffect(serialized);
const encode = Schema.encodeEffect(serialized);

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const deps = yield* Effect.context<ServerConfig | FileSystem.FileSystem | DocumentText>();
  const lock = yield* Semaphore.make(1);
  const prepare = Effect.fn("BotAttachments.prepare")(function* (
    itemId: string,
    files: readonly ChatAttachment[],
  ) {
    yield* Claims.validateAttachmentLimits(files);
    if (new Set(files.map((f) => f.id)).size !== files.length)
      return yield* new Claims.AttachmentClaimError({
        message: "Duplicate attachment ids are not allowed.",
      });
    if (!files.some(Claims.attachmentIsPendingUpload)) return files;
    const [item] = yield* sql<{
      current_thread: ThreadId;
    }>`SELECT current_thread FROM bot_items WHERE id=${itemId}`;
    if (!item) return yield* new BotRequestError({ reason: "not_found" });
    return yield* Effect.forEach(files, (file) =>
      Effect.gen(function* () {
        if (!Claims.attachmentIsPendingUpload(file)) return file;
        const original = yield* encode(file);
        const [receipt] = yield* sql<{
          original: string;
          claimed: string;
        }>`SELECT original,claimed FROM bot_attachment_claims WHERE item_id=${itemId} AND upload_id=${file.id}`;
        if (receipt) {
          if (receipt.original !== original)
            return yield* new BotRequestError({ reason: "conflict" });
          return yield* decode(receipt.claimed);
        }
        const copy = yield* Claims.claimPendingAttachments({
          threadId: item.current_thread,
          stableKey: itemId,
          attachments: [file],
        }).pipe(Effect.provideContext(deps));
        const claimed = copy.attachments[0]!;
        yield* sql`INSERT INTO bot_attachment_claims(item_id,upload_id,original,claimed) VALUES(${itemId},${file.id},${original},${yield* encode(claimed)}) ON CONFLICT(item_id,upload_id) DO NOTHING`;
        return claimed;
      }),
    );
  }, lock.withPermit);
  return prepare;
});

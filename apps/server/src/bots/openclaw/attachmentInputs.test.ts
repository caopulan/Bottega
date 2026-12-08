import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChatAttachmentId, type ChatAttachment } from "@renaissancemind/contracts";
import { createAttachmentId, createPendingAttachmentId } from "../../attachmentStore.ts";
import { resolveOpenClawAttachments } from "./attachmentInputs.ts";

it.live(
  "resolves the actual uploaded bytes and confines previously claimed files to their owner",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped();
      const content = "真实附件";
      const make = (id: string): ChatAttachment => ({
        type: "file",
        id: ChatAttachmentId.make(id),
        name: "note.txt",
        mimeType: "text/plain",
        sizeBytes: new TextEncoder().encode(content).byteLength,
      });
      const pending = make(createPendingAttachmentId("txt"));
      const claimed = make(createAttachmentId("thread-a", "txt")!);
      for (const file of [pending, claimed])
        yield* fs.writeFileString(path.join(dir, file.id + ".txt"), content);
      const wire = yield* Effect.promise(() => resolveOpenClawAttachments(dir, [pending]));
      expect(wire).toEqual([
        {
          type: "file",
          fileName: "note.txt",
          mimeType: "text/plain",
          content: Buffer.from(content).toString("base64"),
        },
      ]);
      yield* Effect.promise(() =>
        expect(resolveOpenClawAttachments(dir, [claimed], "thread-a")).resolves.toEqual(wire),
      );
      yield* Effect.promise(() =>
        expect(resolveOpenClawAttachments(dir, [claimed], "thread-b")).rejects.toMatchObject({
          reason: "forbidden",
        }),
      );
      yield* Effect.promise(() =>
        expect(
          resolveOpenClawAttachments(dir, [{ ...pending, sizeBytes: 1 }]),
        ).rejects.toMatchObject({ reason: "invalid" }),
      );
      yield* Effect.promise(() =>
        expect(resolveOpenClawAttachments(dir, [pending, pending])).rejects.toMatchObject({
          reason: "invalid",
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ChatAttachmentId, ProjectId, type ChatAttachment } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as DocumentText from "../provider/DocumentText.ts";
import * as ServerConfig from "../config.ts";
import * as Settings from "../serverSettings.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import { createPendingAttachmentId, resolveAttachmentPath } from "../attachmentStore.ts";
import * as BotStore from "./BotStore.ts";
import * as BotAttachments from "./BotAttachments.ts";

const services = BotStore.layer.pipe(
  Layer.provideMerge(Layer.merge(Sqlite.layerMemory, Settings.layerTest())),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-bot-files-" })),
  Layer.provideMerge(DocumentText.layer.pipe(Layer.provideMerge(NodeServices.layer))),
);

it.effect(
  "keeps queued uploads after draft cleanup and reuses the same file after restarting intake",
  () =>
    Effect.gen(function* () {
      const bots = yield* BotStore.BotStore,
        config = yield* ServerConfig.ServerConfig,
        fs = yield* FileSystem.FileSystem,
        path = yield* Path.Path;
      const projectId = ProjectId.make("show");
      const bot = yield* bots.save({
        botId: "docs",
        name: "Docs",
        purpose: "",
        projectIds: [projectId],
        modelSelection: null,
        runtimeMode: "approval-required",
        lifecycle: "active",
        pinned: false,
        expectedRevision: 0,
      });
      const id = ChatAttachmentId.make(createPendingAttachmentId("txt"));
      const source = path.join(config.attachmentsDir, id + ".txt");
      const content = "Install notes";
      yield* fs.writeFileString(source, content);
      const file: ChatAttachment = {
        type: "file",
        id,
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: content.length,
      };
      const input = {
        botId: bot.id,
        projectId,
        instruction: "Check setup",
        requestId: "send",
        attachments: [file],
      };
      const item = yield* bots.submit(input),
        prepare = yield* BotAttachments.make;
      const [one, two] = yield* Effect.all([prepare(item.id, [file]), prepare(item.id, [file])], {
        concurrency: "unbounded",
      });
      assert.deepEqual(one, two);
      assert.notEqual(one[0]!.id, id);
      yield* fs.remove(source);
      const restored = yield* BotAttachments.make;
      assert.deepEqual(yield* restored((yield* bots.submit(input)).id, [file]), one);
      assert.equal(
        yield* fs.readFileString(
          resolveAttachmentPath({ attachmentsDir: config.attachmentsDir, attachment: one[0]! })!,
        ),
        content,
      );
      assert.equal(
        (yield* Effect.flip(restored(item.id, [{ ...file, name: "different.txt" }])))._tag,
        "BotRequestError",
      );
    }).pipe(Effect.provide(services)),
);
